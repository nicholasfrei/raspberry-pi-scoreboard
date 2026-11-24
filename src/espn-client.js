import { retryDelay } from "../public/retry-timing.js";
import { COUNTDOWN_WINDOW_MS, PREGAME_WINDOW_MS, LIVE_CACHE_MS } from "../public/game-timing.js";

// Internal freshness metadata survives object spreads but is never serialized to JSON.
export const SOURCE_EXPIRES_AT = Symbol("sourceExpiresAt");
const clients = new WeakMap();

function timingBoundary(data, startedAt) {
  let deadline = Infinity;
  for (const event of Array.isArray(data.events) ? data.events : data.header ? [data.header] : []) {
    const competition = event.competitions?.[0];
    if ((competition?.status ?? event.status)?.type?.state !== "pre") continue;
    const kickoff = Date.parse(event.date ?? competition?.date);
    for (const window of [COUNTDOWN_WINDOW_MS, PREGAME_WINDOW_MS]) {
      if (kickoff - window > startedAt) deadline = Math.min(deadline, kickoff - window);
    }
  }
  return deadline;
}

/** Raw JSON is shared by URL, not by a selected team's perspective. */
export function createEspnClient({ fetchImpl = fetch, now = Date.now, random = Math.random, maxEntries = 128 } = {}) {
  const cache = new Map();
  return {
    async request(url, { ttlMs = LIVE_CACHE_MS, timeoutMs = 10_000, validate = () => {} } = {}) {
      const parsed = new URL(url);
      parsed.searchParams.sort();
      const key = parsed.href;
      let entry = cache.get(key);
      if (!entry) {
        if (cache.size >= maxEntries) {
          const oldest = [...cache].find(([, value]) => !value.pending);
          if (!oldest) throw new Error("Upstream request cache is busy");
          cache.delete(oldest[0]);
        }
        cache.set(key, entry = { failures: 0 });
      } else {
        cache.delete(key);
        cache.set(key, entry);
      }
      const result = () => {
        // Each consumer gets an isolated copy, including metadata nested in plays.
        const data = structuredClone(entry.data);
        validate(data);
        return { data, refreshedAt: new Date(entry.startedAt).toISOString(),
          expiresAt: Math.min(entry.expiresAt, entry.startedAt + ttlMs) };
      };
      if (entry.pending) { await entry.pending; return result(); }
      if (entry.retryAt > now()) throw Object.assign(new Error(entry.error.message), { retryAt: entry.retryAt });
      if (entry.data && now() < Math.min(entry.expiresAt, entry.startedAt + ttlMs)) return result();
      const startedAt = now();
      entry.pending = Promise.resolve().then(async () => {
        const response = await fetchImpl(url, {
          headers: { "user-agent": "FootballScoreboard/0.3 (personal display)" },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) throw new Error(`ESPN request HTTP ${response.status}`);
        const data = await response.json();
        if (!data || typeof data !== "object") throw new Error("Invalid ESPN JSON response");
        validate(data);
        entry.data = structuredClone(data);
        entry.startedAt = startedAt;
        entry.expiresAt = Math.min(startedAt + ttlMs, timingBoundary(data, startedAt));
        entry.failures = 0;
        entry.retryAt = 0;
      }).catch((error) => {
        entry.failures++;
        entry.retryAt = now() + retryDelay(entry.failures, random);
        entry.error = error;
        // Do not return expired raw data as fresh; the normalized view owns stale fallback.
        throw Object.assign(new Error(error.message), { retryAt: entry.retryAt });
      }).finally(() => { entry.pending = null; });
      await entry.pending;
      return result();
    },
  };
}

// Injectable clocks and transports are isolated; all production callers share one client.
export function getEspnClient(fetchImpl = fetch, now = Date.now) {
  let clocks = clients.get(fetchImpl);
  if (!clocks) clients.set(fetchImpl, clocks = new WeakMap());
  if (!clocks.has(now)) clocks.set(now, createEspnClient({ fetchImpl, now }));
  return clocks.get(now);
}

export function validateSummary(data, id) {
  if (String(data.header?.id) !== String(id)) throw new Error("Mismatched game summary");
  const competitors = data.header.competitions?.[0]?.competitors;
  if (!Array.isArray(competitors) || competitors.length < 2) throw new Error("Summary is missing the matchup");
}
