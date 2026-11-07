import { normalizeGame } from "./scoreboard.js";
import { enrichGame } from "./gamecast.js";
import { enrichScoreboardTeams } from "./espn.js";

const SITE_URL = "https://site.api.espn.com/apis/site/v2/sports";
const sportForLeague = (league) => ["nfl", "college-football"].includes(league) ? "football" : "basketball";
const leagueUrl = (league) => `${SITE_URL}/${sportForLeague(league)}/${league}`;
export const isFootballLeague = (league) => ["nfl", "college-football"].includes(league);
export const isSupportedLeague = (league) => ["nfl", "college-football", "nba", "mens-college-basketball"].includes(league);
export const maxRegularSeasonWeek = (league) => league === "nfl" ? 18 : league === "college-football" ? 16 : 0;
export const isValidGameWeek = (league, week) => Number.isInteger(week) && week >= 1 && week <= maxRegularSeasonWeek(league);
export const isValidGameDate = (date) => typeof date === "string" && /^\d{8}$/.test(date)
  && !Number.isNaN(Date.parse(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T00:00:00Z`))
  && new Date(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T00:00:00Z`)
    .toISOString().slice(0, 10).replaceAll("-", "") === date;

export function gameDate(now, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date(now));
  const value = (type) => parts.find((part) => part.type === type).value;
  return `${value("year")}${value("month")}${value("day")}`;
}

export function browseGames(payload, league, { includeUnranked = false } = {}) {
  return (payload.events ?? []).map((event) => {
    const competition = event.competitions?.[0];
    const home = competition?.competitors?.find((team) => team.homeAway === "home");
    return home ? normalizeGame(event, { league, teamId: String(home.team.id) }) : null;
  }).filter((game) => game && (!["college-football", "mens-college-basketball"].includes(league)
    || (league === "college-football" && includeUnranked) || game.selectedTeam.rank || game.opponent.rank))
    .sort((a, b) => (Date.parse(a.kickoffAt) || Infinity) - (Date.parse(b.kickoffAt) || Infinity)
      || a.id.localeCompare(b.id));
}

/** Separate, short-lived feeds: browsing never touches favorite/team selection. */
export function createGameBrowser({ timeZone = "America/Chicago", fetchImpl = fetch, now = Date.now } = {}) {
  const cache = new Map();
  async function cached(key, load, ttlMs = 15_000) {
    const previous = cache.get(key);
    if (previous?.pending) return previous.pending;
    if (previous?.value && now() < previous.expiresAt) return { ...previous.value, stale: false };
    const entry = previous ?? {};
    // Bound memory when many different games are opened over a season.
    if (!previous && cache.size >= 100) cache.delete(cache.keys().next().value);
    cache.set(key, entry);
    entry.pending = Promise.resolve().then(load).then((value) => {
      entry.value = value;
      entry.expiresAt = now() + ttlMs;
      return { ...value, stale: false };
    }).catch((error) => {
      if (entry.value) return { ...entry.value, stale: true };
      cache.delete(key);
      throw error;
    }).finally(() => { entry.pending = null; });
    return entry.pending;
  }
  async function request(path) {
    const [league, ...segments] = path.split("/");
    const response = await fetchImpl(`${leagueUrl(league)}/${segments.join("/")}`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Game feed HTTP ${response.status}`);
    return response.json();
  }
  return {
    list(league, week = null, { includeUnranked = false, ttlMs = 15_000, date = null } = {}) {
      if (!isSupportedLeague(league)) throw new Error("Invalid league");
      if (week !== null && !isValidGameWeek(league, week)) throw new Error("Invalid game week");
      if (date !== null && (!isValidGameDate(date) || isFootballLeague(league))) throw new Error("Invalid game date");
      if (includeUnranked && (league !== "college-football" || week !== null)) {
        throw new Error("Unranked games are available only on the current college football slate");
      }
      const currentDate = isFootballLeague(league) ? null : gameDate(now(), timeZone);
      const selectedDate = date ?? currentDate;
      const cacheKey = currentDate ? `list:${league}:date:${selectedDate}` : week === null
        ? `list:${league}:${includeUnranked ? "all" : "ranked"}:current` : `list:${league}:week:${week}`;
      return cached(cacheKey, async () => {
        // ESPN's default college group is Top 25. The broader FBS group can
        // truncate before the evening slate even with a large limit.
        const path = currentDate ? `${league}/scoreboard?${new URLSearchParams({ limit: "1000", dates: selectedDate })}`
          : week === null ? `${league}/scoreboard?limit=1000`
          : `${league}/scoreboard?${new URLSearchParams({ limit: "1000", seasontype: "2", week: String(week) })}`;
        const payload = await request(path);
        if (!Array.isArray(payload.events)) throw new Error("Missing game list");
        return { league, games: browseGames(payload, league, { includeUnranked }), timeZone,
          week: currentDate ? null : week ?? payload.week?.number ?? null, date: selectedDate, currentDate,
          season: payload.season?.year ?? null,
          refreshedAt: new Date(now()).toISOString() };
      }, ttlMs).then((result) => currentDate ? { ...result, currentDate: gameDate(now(), timeZone) } : result);
    },
    watch(league, id, { teamKey = null } = {}) {
      if (!isSupportedLeague(league) || !/^\d{1,15}$/.test(id ?? "")) throw new Error("Invalid game");
      return cached(`watch:${league}:${id}:${teamKey ?? ""}`, async () => {
        const summary = await request(`${league}/summary?event=${id}`);
        const header = summary.header;
        if (String(header?.id) !== id) throw new Error("Mismatched game");
        const competitors = header.competitions?.[0]?.competitors ?? [];
        const [preferredLeague, preferredTeam] = String(teamKey ?? "").toLowerCase().split(":");
        const selected = (preferredLeague === league && competitors.find(({ team }) =>
          String(team?.id) === preferredTeam || team?.abbreviation?.toLowerCase() === preferredTeam))
          || competitors.find((team) => team.homeAway === "home");
        const game = selected && normalizeGame({ ...header, date: header.competitions[0].date },
          { league, teamId: String(selected.team.id) });
        if (!game) throw new Error("Game unavailable");
        const spotlight = enrichGame(game, summary);
        const season = header.season?.year ?? new Date(now()).getUTCFullYear();
        let nextGame = null;
        let nextGameDetailsUnavailable = false;
        if (spotlight.state === "final") {
          try {
            // Historical views still point forward to the team's next unplayed
            // game, not to another completed game from the historical week.
            const schedule = await request(`${league}/teams/${spotlight.selectedTeam.id}/schedule?season=${season}`);
            if (!Array.isArray(schedule.events)) throw new Error("Missing team schedule");
            nextGame = schedule.events.map((event) => normalizeGame(event,
              { league, teamId: spotlight.selectedTeam.id }))
              .filter((candidate) => candidate?.state === "scheduled" && candidate.id !== id
                && Date.parse(candidate.kickoffAt) > Date.parse(spotlight.kickoffAt))
              .sort((a, b) => Date.parse(a.kickoffAt) - Date.parse(b.kickoffAt))[0] ?? null;
            if (nextGame) {
              try {
                nextGame = enrichGame(nextGame, await request(`${league}/summary?event=${nextGame.id}`));
              } catch { nextGameDetailsUnavailable = true; }
            }
          } catch { nextGameDetailsUnavailable = true; }
        }
        await enrichScoreboardTeams({ league, spotlight, nextGame, season }, { fetchImpl });
        return { team: spotlight.selectedTeam, league, spotlight, nextGame, timeZone,
          ...(nextGameDetailsUnavailable ? { nextGameDetailsUnavailable: true } : {}),
          season,
          refreshedAt: new Date(now()).toISOString(), source: "ESPN game summary" };
      });
    },
  };
}
