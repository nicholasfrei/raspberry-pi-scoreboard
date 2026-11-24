import { normalizeGame } from "./scoreboard.js";
import { getEspnClient } from "./espn-client.js";
import { retryDelay } from "../public/retry-timing.js";

const BASE = "https://site.api.espn.com/apis/site/v2/sports";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A deadline, not an assertion that a game has started or finished. */
export function favoriteRefreshAt(games, now) {
  let deadline = now + 6 * HOUR;
  for (const game of games) {
    if (game.state === "live" || (game.state === "unknown" && /delay|suspend/i.test(game.status))) {
      deadline = Math.min(deadline, now + MINUTE);
    }
    if (game.state !== "scheduled") continue;
    const kickoff = game.timeTbd ? NaN : Date.parse(game.kickoffAt);
    if (!Number.isFinite(kickoff)) {
      deadline = Math.min(deadline, now + HOUR);
    } else if (kickoff <= now + 5 * MINUTE) {
      deadline = Math.min(deadline, now + MINUTE);
    } else if (kickoff <= now + 24 * HOUR) {
      deadline = Math.min(deadline, now + 15 * MINUTE, kickoff - 5 * MINUTE);
    } else {
      deadline = Math.min(deadline, kickoff - 24 * HOUR);
    }
  }
  return deadline;
}

/** Shared, status-only schedules; no summary, metadata, or play-by-play requests. */
export function createFavoriteSchedules({ fetchImpl = fetch, now = Date.now, random = Math.random } = {}) {
  const client = getEspnClient(fetchImpl, now);
  const cache = new Map();
  let running = 0;
  const queue = [];
  async function limited(task) {
    if (running >= 4) await new Promise((resolve) => queue.push(resolve));
    else running++;
    try { return await task(); }
    finally {
      const next = queue.shift();
      if (next) next();
      else running--;
    }
  }
  return async function schedule(key) {
    const match = /^(nfl|college-football|nba|mens-college-basketball|womens-college-basketball):(\d{1,15}|[a-z]{2,4})$/.exec(key ?? "");
    if (!match || (!["nfl", "nba"].includes(match[1]) && !/^\d+$/.test(match[2]))) throw new Error("Invalid favorite");
    const [, league, team] = match;
    let entry = cache.get(key);
    if (!entry) {
      // Avoid evicting in-flight requests and bound arbitrary client input.
      if (cache.size >= 200) {
        const old = [...cache].find(([, value]) => !value.pending);
        if (old) cache.delete(old[0]);
      }
      entry = {};
      cache.set(key, entry);
    }
    if (entry.pending) return entry.pending;
    if (entry.nextRefreshAt > now()) return { ...entry.value, stale: entry.stale, nextRefreshAt: entry.nextRefreshAt };
    entry.pending = limited(async () => {
      try {
        // Basketball season IDs use the ending year, unlike football.
        const date = new Date(now());
        const basketball = ["nba", "mens-college-basketball", "womens-college-basketball"].includes(league);
        const season = basketball
          ? date.getUTCFullYear() + (date.getUTCMonth() >= (league === "nba" ? 9 : 10) ? 1 : 0)
          : date.getUTCFullYear() - (date.getUTCMonth() < 7 ? 1 : 0);
        const resource = await client.request(`${BASE}/${basketball ? "basketball" : "football"}/${league}/teams/${team}/schedule?season=${season}`, {
          validate(payload) {
            const id = String(payload.team?.id ?? "");
            if (!/^\d+$/.test(id) || (/^\d+$/.test(team) && id !== team) || !Array.isArray(payload.events)) throw new Error("Invalid team schedule");
            if (payload.events.some((event) => !normalizeGame(event, { teamId: id, league }))) throw new Error("Incomplete team schedule");
          },
        });
        const payload = resource.data;
        const id = String(payload.team?.id ?? "");
        if (!/^\d+$/.test(id) || (/^\d+$/.test(team) && id !== team) || !Array.isArray(payload.events)) {
          throw new Error("Invalid team schedule");
        }
        const games = payload.events.map((event) => normalizeGame(event, { teamId: id, league })).filter(Boolean);
        // Do not silently turn malformed or incomplete events into an empty schedule.
        if (games.length !== payload.events.length) throw new Error("Incomplete team schedule");
        const refreshedAt = Date.parse(resource.refreshedAt);
        entry.value = { key, league, teamId: id, season: payload.season?.year ?? season, games,
          refreshedAt: new Date(refreshedAt).toISOString() };
        entry.stale = false;
        entry.failures = 0;
        entry.nextRefreshAt = favoriteRefreshAt(games, refreshedAt);
      } catch (error) {
        entry.failures = Math.min((entry.failures ?? 0) + 1, 6);
        entry.nextRefreshAt = Math.max(Number(error.retryAt) || 0, now() + retryDelay(entry.failures, random));
        entry.stale = true;
        if (!entry.value) entry.value = { key, league, games: null, refreshedAt: null };
      }
      return { ...entry.value, stale: entry.stale, nextRefreshAt: entry.nextRefreshAt };
    }).finally(() => { entry.pending = null; });
    return entry.pending;
  };
}
