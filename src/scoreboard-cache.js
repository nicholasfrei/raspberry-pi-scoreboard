import { nextRefreshDelay, needsRapidRefresh, LIVE_CACHE_MS } from "../public/game-timing.js";
import { retryDelay } from "../public/retry-timing.js";
import { SOURCE_EXPIRES_AT } from "./espn-client.js";

export function createScoreboardCache(load, { now = Date.now, random = Math.random, ttlMs = 20_000 } = {}) {
  let cache = null;
  let expiresAt = 0;
  let pending = null;
  let failures = 0;
  let retryAt = 0;
  let lastError = null;
  const stale = () => ({ ...cache, stale: true, warning: lastError.message, retryAt });
  return async function loadScoreboard() {
    if (pending) return pending;
    if (now() < retryAt) {
      if (cache) return stale();
      throw Object.assign(new Error(lastError.message), { retryAt });
    }
    if (cache && now() < expiresAt) return { ...cache, stale: false };
    const startedAt = now();
    pending = Promise.resolve().then(load).then((scoreboard) => {
      cache = { ...scoreboard, refreshedAt: scoreboard.refreshedAt ?? new Date(startedAt).toISOString() };
      expiresAt = Math.min(startedAt + Math.min(ttlMs, nextRefreshDelay(cache, startedAt),
        needsRapidRefresh(cache, startedAt) ? LIVE_CACHE_MS : Infinity),
        scoreboard[SOURCE_EXPIRES_AT] ?? Infinity);
      failures = 0;
      retryAt = 0;
      return { ...cache, stale: false };
    }).catch((error) => {
      lastError = error;
      retryAt = Math.max(Number(error.retryAt) || 0, now() + retryDelay(++failures, random));
      if (cache) return stale();
      throw Object.assign(new Error(error.message), { retryAt });
    }).finally(() => { pending = null; });
    return pending;
  };
}
