import { gameDate } from "./game-browser.js";

export const isFavoriteScoreKey = (key) => /^(?:(?:nfl|nba):(?:\d{1,15}|[a-z]{2,4})|(?:college-football|mens-college-basketball|womens-college-basketball):\d{1,15})$/.test(key ?? "");

/** Calendar dates, not elapsed milliseconds: DST must not move a week boundary. */
export function favoriteScoresWeek(now, timeZone) {
  const today = gameDate(now, timeZone);
  const date = new Date(`${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6)}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 3) % 7);
  const start = date.toISOString().slice(0, 10).replaceAll("-", "");
  date.setUTCDate(date.getUTCDate() + 6);
  const end = date.toISOString().slice(0, 10).replaceAll("-", "");
  return { start, end };
}

/** Reuse status-only schedule caches; never fetch a summary for each favorite. */
export function createFavoriteScores({ schedule, timeZone, now = Date.now }) {
  return async function favoriteScores(keys) {
    if (keys.length > 200 || keys.some((key) => !isFavoriteScoreKey(key))) throw new Error("Invalid favorites");
    const teams = [...new Set(keys)];
    const results = await Promise.allSettled(teams.map((key) => schedule(key)));
    // Compute after loading so a request spanning Thursday midnight uses the new week.
    const week = favoriteScoresWeek(now(), timeZone);
    const games = new Map();
    const staleTeams = [];
    const unavailableTeams = [];
    const refreshed = [];
    for (const [index, result] of results.entries()) {
      const slate = result.status === "fulfilled" ? result.value : null;
      if (!Array.isArray(slate?.games)) { unavailableTeams.push(teams[index]); continue; }
      if (slate.stale) staleTeams.push(teams[index]);
      const observed = Date.parse(slate.refreshedAt);
      if (Number.isFinite(observed)) refreshed.push(observed);
      for (const game of slate.games) {
        const kickoff = Date.parse(game.kickoffAt);
        if (!Number.isFinite(kickoff)) continue;
        // TBD times are date placeholders, not actual instants to shift between zones.
        const day = game.timeTbd ? game.kickoffAt.slice(0, 10).replaceAll("-", "") : gameDate(kickoff, timeZone);
        if (day < week.start || day > week.end) continue;
        const key = `${game.league}:${game.id}`;
        const previous = games.get(key);
        if (!previous || (previous.stale && !slate.stale)
          || (previous.stale === Boolean(slate.stale) && observed > previous.observed)) {
          games.set(key, { game, day, stale: Boolean(slate.stale), observed });
        }
      }
    }
    return {
      games: [...games.values()].sort((a, b) => a.day.localeCompare(b.day)
        || Date.parse(a.game.kickoffAt) - Date.parse(b.game.kickoffAt)
        || a.game.league.localeCompare(b.game.league) || a.game.id.localeCompare(b.game.id))
        .map(({ game }) => game),
      timeZone, week, favoriteCount: teams.length, staleTeams, unavailableTeams,
      stale: staleTeams.length > 0 || unavailableTeams.length > 0,
      refreshedAt: new Date(refreshed.length ? Math.min(...refreshed) : now()).toISOString(),
    };
  };
}
