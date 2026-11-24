import { teamBrand } from "./branding.js";

const SITE_URL = "https://site.api.espn.com/apis/site/v2/sports";
const CORE_URL = "https://sports.core.api.espn.com/v2/sports/football/leagues/college-football";
// Preserve the unfiltered directory's football-only behavior for existing clients.
export const TEAM_LEAGUES = ["nfl", "college-football"];
export const SUPPORTED_TEAM_LEAGUES = [...TEAM_LEAGUES, "nba", "mens-college-basketball", "womens-college-basketball"];
const COLLEGE_GROUPS = { fbs: 80, fcs: 81 };

/** Cache the ESPN directory, including in-flight requests; failed requests can retry. */
export function createTeamDirectory({ fetchImpl = fetch } = {}) {
  const cache = new Map();
  async function leagueTeams(league) {
    if (!SUPPORTED_TEAM_LEAGUES.includes(league)) throw new Error("Unknown league");
    const previous = cache.get(league);
    if (previous && previous.expires > Date.now()) return previous.promise;
    const promise = (async () => {
      const sport = league === "nfl" || league === "college-football" ? "football" : "basketball";
      const response = await fetchImpl(`${SITE_URL}/${sport}/${league}/teams?limit=1000`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`Team directory HTTP ${response.status}`);
      const payload = await response.json();
      const sourceLeague = payload.sports?.[0]?.leagues?.[0];
      const entries = sourceLeague?.teams;
      if (!Array.isArray(entries) || !entries.length) throw new Error("Team directory unavailable");
      const teams = entries.flatMap(({ team }) => {
        if (!/^\d+$/.test(team?.id) || !team.displayName) return [];
        const teamKey = ["nfl", "nba"].includes(league) && /^[a-z]{2,4}$/i.test(team.abbreviation)
          ? team.abbreviation.toLowerCase() : team.id;
        const { logo, logos, defaultLogo, darkLogo, color } = teamBrand(team, league);
        return [{ key: `${league}:${teamKey}`, id: String(team.id), league, teamKey,
          name: team.displayName, mascot: team.name ?? team.displayName,
          abbreviation: team.abbreviation ?? "", logo, logos, defaultLogo, darkLogo, color }];
      }).sort((a, b) => a.name.localeCompare(b.name));
      return { teams, season: sourceLeague.season?.year };
    })();
    cache.set(league, { promise, expires: Date.now() + 86_400_000 });
    try { return await promise; }
    catch (error) { cache.delete(league); throw error; }
  }
  async function divisionTeams(division) {
    if (!Object.hasOwn(COLLEGE_GROUPS, division)) throw new Error("Unknown college division");
    const { teams, season } = await leagueTeams("college-football");
    if (!Number.isInteger(season)) throw new Error("College season unavailable");
    const key = `${season}:${division}`;
    const previous = cache.get(key);
    if (previous && previous.expires > Date.now()) return previous.promise;
    const promise = (async () => {
      // The site teams endpoint ignores groups; the core season groups contain
      // team references. Match IDs against the site directory, never fetch refs.
      const response = await fetchImpl(`${CORE_URL}/seasons/${season}/types/2/groups/${COLLEGE_GROUPS[division]}/teams?limit=1000`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`College division HTTP ${response.status}`);
      const payload = await response.json();
      if (!Array.isArray(payload.items) || !Number.isInteger(payload.count) || payload.count !== payload.items.length) {
        throw new Error("College division unavailable");
      }
      const ids = payload.items.map((item) => /\/teams\/(\d+)(?:\?|$)/.exec(item?.$ref ?? "")?.[1]);
      if (ids.some((id) => !id)) throw new Error("College division unavailable");
      const members = new Set(ids);
      return teams.filter((team) => members.has(team.id));
    })();
    cache.set(key, { promise, expires: Date.now() + 86_400_000 });
    try { return await promise; }
    catch (error) { cache.delete(key); throw error; }
  }
  return {
    async list(league, division) {
      if (division) {
        if (league === "college-football") return divisionTeams(division);
        if (["mens-college-basketball", "womens-college-basketball"].includes(league) && division === "fbs") {
          // FBS is a football classification; match basketball teams by ESPN school ID.
          const [basketball, football] = await Promise.all([leagueTeams(league), divisionTeams("fbs")]);
          const ids = new Set(football.map((team) => team.id));
          return basketball.teams.filter((team) => ids.has(team.id));
        }
        throw new Error("College division requires college football or college basketball FBS schools");
      }
      return league ? (await leagueTeams(league)).teams : (await Promise.all(TEAM_LEAGUES.map(leagueTeams))).flatMap((entry) => entry.teams);
    },
    async find(key) {
      const match = /^(nfl|college-football|nba|mens-college-basketball|womens-college-basketball):([a-z0-9]+)$/.exec(key ?? "");
      if (!match) return undefined;
      return (await leagueTeams(match[1])).teams.find((team) => team.key === key || `${team.league}:${team.id}` === key);
    },
  };
}
