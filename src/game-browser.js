import { normalizeGame } from "./scoreboard.js";
import { enrichGame } from "./gamecast.js";
import { enrichScoreboardTeams } from "./espn.js";
import { getEspnClient, SOURCE_EXPIRES_AT, validateSummary } from "./espn-client.js";
import { createScoreboardCache } from "./scoreboard-cache.js";

const SITE_URL = "https://site.api.espn.com/apis/site/v2/sports";
const sportForLeague = (league) => ["nfl", "college-football"].includes(league) ? "football" : "basketball";
const leagueUrl = (league) => `${SITE_URL}/${sportForLeague(league)}/${league}`;
export const isFootballLeague = (league) => ["nfl", "college-football"].includes(league);
export const isSupportedLeague = (league) => ["nfl", "college-football", "nba", "mens-college-basketball", "womens-college-basketball"].includes(league);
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
  }).filter((game) => game && (!["college-football", "mens-college-basketball", "womens-college-basketball"].includes(league)
    || (league === "college-football" && includeUnranked) || game.selectedTeam.rank || game.opponent.rank))
    .sort((a, b) => (Date.parse(a.kickoffAt) || Infinity) - (Date.parse(b.kickoffAt) || Infinity)
      || a.id.localeCompare(b.id));
}

/** Separate, short-lived feeds: browsing never touches favorite/team selection. */
export function createGameBrowser({ timeZone = "America/Chicago", fetchImpl = fetch, now = Date.now } = {}) {
  const cache = new Map();
  const client = getEspnClient(fetchImpl, now);
  async function cached(key, load, ttlMs = 15_000) {
    if (!cache.has(key)) {
      if (cache.size >= 100) cache.delete(cache.keys().next().value);
      cache.set(key, createScoreboardCache(load, { now, ttlMs }));
    }
    return cache.get(key)();
  }
  async function request(path, options = {}) {
    const [league, ...segments] = path.split("/");
    return client.request(`${leagueUrl(league)}/${segments.join("/")}`, options);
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
        const resource = await request(path, { ttlMs, validate(data) {
          if (!Array.isArray(data.events)) throw new Error("Missing game list");
        } });
        const payload = resource.data;
        return { league, games: browseGames(payload, league, { includeUnranked }), timeZone,
          week: currentDate ? null : week ?? payload.week?.number ?? null, date: selectedDate, currentDate,
          season: payload.season?.year ?? null,
          refreshedAt: resource.refreshedAt, [SOURCE_EXPIRES_AT]: resource.expiresAt };
      }, ttlMs).then((result) => currentDate ? { ...result, currentDate: gameDate(now(), timeZone) } : result);
    },
    watch(league, id, { teamKey = null } = {}) {
      if (!isSupportedLeague(league) || !/^\d{1,15}$/.test(id ?? "")) throw new Error("Invalid game");
      return cached(`watch:${league}:${id}:${teamKey ?? ""}`, async () => {
        const resource = await request(`${league}/summary?event=${id}`, { validate: (data) => validateSummary(data, id) });
        const summary = resource.data;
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
            const scheduleResource = await request(`${league}/teams/${spotlight.selectedTeam.id}/schedule?season=${season}`, { validate(data) {
              if (!Array.isArray(data.events)) throw new Error("Missing team schedule");
            } });
            const schedule = scheduleResource.data;
            nextGame = schedule.events.map((event) => normalizeGame(event,
              { league, teamId: spotlight.selectedTeam.id }))
              .filter((candidate) => candidate?.state === "scheduled" && candidate.id !== id
                && Date.parse(candidate.kickoffAt) > Date.parse(spotlight.kickoffAt))
              .sort((a, b) => Date.parse(a.kickoffAt) - Date.parse(b.kickoffAt))[0] ?? null;
            if (nextGame) {
              try {
                const next = await request(`${league}/summary?event=${nextGame.id}`, { validate: (data) => validateSummary(data, nextGame.id) });
                nextGame = enrichGame(nextGame, next.data);
              } catch { nextGameDetailsUnavailable = true; }
            }
          } catch { nextGameDetailsUnavailable = true; }
        }
        await enrichScoreboardTeams({ league, spotlight, nextGame, season }, { fetchImpl });
        return { team: spotlight.selectedTeam, league, spotlight, nextGame, timeZone,
          ...(nextGameDetailsUnavailable ? { nextGameDetailsUnavailable: true } : {}),
          season,
          refreshedAt: resource.refreshedAt, [SOURCE_EXPIRES_AT]: resource.expiresAt, source: "ESPN game summary" };
      }, 20_000);
    },
  };
}
