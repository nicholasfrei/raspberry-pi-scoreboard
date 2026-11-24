import { selectScoreboard } from "./scoreboard.js";
import { enrichGame } from "./gamecast.js";
import { teamBrand } from "./branding.js";
import { teamStats } from "./team-stats.js";
import { DEFAULT_CONFIG } from "./config.js";
import { getNflDivisionStandings } from "./nfl-standings.js";
import { getNbaConferenceStandings } from "./nba-standings.js";
import { getEspnClient, SOURCE_EXPIRES_AT, validateSummary } from "./espn-client.js";

const SITE_URL = "https://site.api.espn.com/apis/site/v2/sports";
export const espnSport = (league) => league === "nfl" || league === "college-football" ? "football" : "basketball";
export const espnLeagueUrl = (league) => `${SITE_URL}/${espnSport(league)}/${league}`;
const TEAM_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
// Pro team metadata can include current standings, which change on game day.
const PRO_TEAM_CACHE_TTL_MS = 60_000;
// Separate caches for injected fetch implementations keep tests isolated.
const teamCaches = new WeakMap();
const conferenceCaches = new WeakMap();
const conferenceMembershipCaches = new WeakMap();

/** Lightweight metadata lookup for favorite buttons; does not load game feeds. */
export async function getTeamChoice(config, { fetchImpl = fetch } = {}) {
  const { data: { team } } = await getEspnClient(fetchImpl).request(`${espnLeagueUrl(config.league)}/teams/${config.teamKey}`, {
    ttlMs: ["nfl", "nba"].includes(config.league) ? PRO_TEAM_CACHE_TTL_MS : TEAM_CACHE_TTL_MS,
    timeoutMs: 3_000,
    validate(data) { if (!data.team?.displayName || !data.team.name) throw new Error("Incomplete team metadata"); },
  });
  const { logo, logos, defaultLogo, darkLogo, color } = teamBrand(team, config.league);
  return { name: team.displayName, mascot: team.name, logo, logos, defaultLogo, darkLogo, color };
}

async function getConference(id, league, fetchImpl) {
  if (!/^\d+$/.test(id ?? "")) return null;
  let cache = conferenceCaches.get(fetchImpl);
  if (!cache) conferenceCaches.set(fetchImpl, cache = new Map());
  const key = `${league}:${id}`;
  const previous = cache.get(key);
  if (previous && previous.expiresAt > Date.now()) return previous.conference;
  try {
    const { data: group } = await getEspnClient(fetchImpl).request(`https://sports.core.api.espn.com/v2/sports/${espnSport(league)}/leagues/${league}/groups/${id}`, {
      ttlMs: TEAM_CACHE_TTL_MS, timeoutMs: 5_000,
      validate(data) { if (String(data.id) !== id || !data.isConference) throw new Error("Invalid conference metadata"); },
    });
    const name = group.shortName ?? group.abbreviation ?? group.name ?? null;
    // Core groups usually omit artwork; ESPN's conference CDN uses the same ID.
    // Independents are grouped for standings but have no conference to paint.
    const independent = group.abbreviation?.toLowerCase() === "ind" || /independent/i.test(group.name ?? "");
    const providerLogos = (Array.isArray(group.logos) ? group.logos : group.logos ? [group.logos] : [])
      .map((logo) => typeof logo === "string" ? logo : logo?.href);
    const logos = league === "college-football" && !independent ? [...new Set([
      ...providerLogos,
      typeof group.logo === "string" ? group.logo : group.logo?.href,
      `https://a.espncdn.com/i/teamlogos/ncaa_conf/500/${id}.png`,
      `https://a.espncdn.com/i/teamlogos/ncaa_conf/500-dark/${id}.png`,
    ].filter((logo) => typeof logo === "string" && logo.length))] : [];
    const conference = { id, name, logos };
    cache.set(key, { conference, expiresAt: Date.now() + TEAM_CACHE_TTL_MS });
    return conference;
  } catch {
    const conference = previous?.conference ?? null;
    cache.set(key, { conference, expiresAt: Date.now() + 60_000 });
    return conference;
  }
}

// The lightweight teams/{id} endpoint can identify a team's level (for
// example, FBS) rather than its current conference. The schedule endpoint's
// top-level team metadata carries the current conference group.
async function getCurrentConferenceGroup(id, league, fetchImpl) {
  if (!["college-football", "mens-college-basketball", "womens-college-basketball"].includes(league) || !/^\d+$/.test(id ?? "")) return null;
  let cache = conferenceMembershipCaches.get(fetchImpl);
  if (!cache) conferenceMembershipCaches.set(fetchImpl, cache = new Map());
  const key = `${league}:${id}`;
  const previous = cache.get(key);
  if (previous && previous.expiresAt > Date.now()) return previous.group;
  try {
    const { data: { team } } = await getEspnClient(fetchImpl).request(`${espnLeagueUrl(league)}/teams/${id}/schedule`, {
      ttlMs: TEAM_CACHE_TTL_MS,
      validate(data) {
        if (String(data.team?.id) !== id) throw new Error("Mismatched team schedule metadata");
        const groups = data.team.groups;
        const group = groups?.isConference === false ? groups.parent : groups;
        if (!/^\d+$/.test(String(group?.id ?? ""))) throw new Error("Current conference metadata unavailable");
      },
    });
    const groups = team.groups;
    // The group response below performs the definitive isConference check;
    // team metadata can omit that flag even when its ID is a conference.
    const group = groups?.isConference === false ? groups.parent : groups;
    if (!/^\d+$/.test(String(group?.id ?? ""))) throw new Error("Current conference metadata unavailable");
    cache.set(key, { group, expiresAt: Date.now() + TEAM_CACHE_TTL_MS });
    return group;
  } catch {
    const group = previous?.group ?? null;
    cache.set(key, { group, expiresAt: Date.now() + 60_000 });
    return group;
  }
}

async function getTeam(id, league, fetchImpl) {
  if (!/^\d+$/.test(id)) return null;
  let cache = teamCaches.get(fetchImpl);
  if (!cache) teamCaches.set(fetchImpl, cache = new Map());
  const key = `${league}:${id}`;
  const previous = cache.get(key);
  if (previous && previous.expiresAt > Date.now()) return previous.team;
  try {
    const { data: { team } } = await getEspnClient(fetchImpl).request(`${espnLeagueUrl(league)}/teams/${id}`, {
      ttlMs: ["nfl", "nba"].includes(league) ? PRO_TEAM_CACHE_TTL_MS : TEAM_CACHE_TTL_MS,
      validate(data) {
        const team = data.team;
        if (String(team?.id) !== id || !team.displayName || !team.location || !team.name) {
          throw new Error("Incomplete or mismatched team metadata");
        }
      },
    });
    cache.set(key, { team, expiresAt: Date.now() + (["nfl", "nba"].includes(league) ? PRO_TEAM_CACHE_TTL_MS : TEAM_CACHE_TTL_MS) });
    return team;
  } catch {
    // Keep previous metadata during an outage; retry after a short backoff.
    const team = previous?.team ?? null;
    cache.set(key, { team, expiresAt: Date.now() + 60_000 });
    return team;
  }
}

/** Current home affiliation, deliberately separate from historical event records. */
export async function getFieldConference(game, { fetchImpl = fetch } = {}) {
  if (game?.league !== "college-football") return null;
  const home = game.homeAway === "home" ? game.selectedTeam : game.opponent;
  const metadata = await getTeam(home?.id, game.league, fetchImpl);
  // Never guess current membership from an old game's conference or a team map.
  if (!metadata) return null;
  const { conferenceId } = teamStats({ team: metadata }, game.league);
  const conference = conferenceId ? await getConference(conferenceId, game.league, fetchImpl) : null;
  if (conference) return conference;
  const currentGroup = await getCurrentConferenceGroup(home?.id, game.league, fetchImpl);
  return currentGroup ? getConference(String(currentGroup.id), game.league, fetchImpl) : null;
}

function applyTeamMetadata(team, metadata, state, league) {
  if (!metadata) return team;
  const stats = teamStats({ team: metadata }, league);
  return {
    ...team,
    name: metadata.displayName,
    shortName: metadata.shortDisplayName ?? metadata.location,
    abbreviation: metadata.abbreviation ?? team.abbreviation,
    conferenceId: team.conferenceId ?? stats.conferenceId,
    conferenceName: team.conferenceName ?? stats.conferenceName,
    divisionStanding: stats.divisionStanding ?? team.divisionStanding,
    conferenceStanding: stats.conferenceStanding ?? team.conferenceStanding ?? null,
    record: {
      // A current team record is not a historical game's record.
      overall: team.record.overall ?? (state === "final" ? null : stats.record.overall),
      conference: team.record.conference ?? (state === "final" ? null : stats.record.conference),
    },
    ...teamBrand({
      color: team.color, alternateColor: team.alternateColor,
      ...metadata,
      logos: metadata.logos?.length ? metadata.logos : team.logos?.map((href) => ({ href })),
    }, league),
  };
}

/** Shared metadata/standings enrichment for favorites and games opened from Scores. */
export async function enrichScoreboardTeams(scoreboard, { fetchImpl = fetch, metadata = null } = {}) {
  const { league } = scoreboard;
  const games = [scoreboard.spotlight, scoreboard.nextGame].filter(Boolean);
  const ids = [...new Set(games.flatMap((game) => [game.selectedTeam.id, game.opponent.id]))];
  metadata ??= new Map(await Promise.all(ids.map(async (id) => [id, await getTeam(id, league, fetchImpl)])));
  for (const game of games) {
    game.selectedTeam = applyTeamMetadata(game.selectedTeam, metadata.get(game.selectedTeam.id), game.state, league);
    game.opponent = applyTeamMetadata(game.opponent, metadata.get(game.opponent.id), game.state, league);
  }
  const teams = games.flatMap((game) => [game.selectedTeam, game.opponent]);
  const conferenceIds = league !== "nba"
    ? [...new Set(teams.filter((team) => !team.conferenceName && team.conferenceId).map((team) => team.conferenceId))] : [];
  const conferences = new Map(await Promise.all(conferenceIds.map(async (id) => [id, await getConference(id, league, fetchImpl)])));
  for (const team of teams) team.conferenceName ??= conferences.get(team.conferenceId)?.name ?? null;
  if (["college-football", "mens-college-basketball", "womens-college-basketball"].includes(league)) {
    // Some team feeds identify only the subdivision. Resolve actual membership
    // from schedules instead of labelling FBS/Division I as a conference.
    const missingIds = [...new Set(teams.filter((team) => !team.conferenceName).map((team) => team.id))];
    const memberships = new Map(await Promise.all(missingIds.map(async (id) => [id, await getCurrentConferenceGroup(id, league, fetchImpl)])));
    const groupIds = [...new Set([...memberships.values()].filter(Boolean).map((group) => String(group.id)))];
    const current = new Map(await Promise.all(groupIds.map(async (id) => [id, await getConference(id, league, fetchImpl)])));
    for (const team of teams) {
      const conference = current.get(String(memberships.get(team.id)?.id));
      if (!team.conferenceName && conference?.name) {
        team.conferenceId = conference.id;
        team.conferenceName = conference.name;
      }
    }
  }
  await Promise.all(games.map(async (game) => {
    game.fieldConference = await getFieldConference(game, { fetchImpl });
  }));
  if (league === "nfl" && teams.some((team) => !team.divisionStanding)) {
    const standings = await getNflDivisionStandings(scoreboard.season, fetchImpl);
    for (const team of teams) team.divisionStanding ??= standings.get(team.id) ?? null;
  }
  if (league === "nba" && teams.some((team) => !team.conferenceStanding)) {
    const standings = await getNbaConferenceStandings(scoreboard.season, fetchImpl);
    for (const team of teams) team.conferenceStanding ??= standings.get(team.id) ?? null;
  }
  return scoreboard;
}

export async function getScoreboard({ config = DEFAULT_CONFIG, now = new Date(), fetchImpl = fetch, clock = Date.now, countdownDays = 1 } = {}) {
  const client = getEspnClient(fetchImpl, clock);
  const { league, teamKey } = config;
  const seasonStartMonth = league === "nba" ? 9
    : ["mens-college-basketball", "womens-college-basketball"].includes(league) ? 10 : 7;
  // Basketball season IDs use the year the season ends (e.g. 2026-27 is
  // season=2027), unlike the calendar-year season IDs used by football.
  const season = ["nba", "mens-college-basketball", "womens-college-basketball"].includes(league)
    ? now.getUTCFullYear() + (now.getUTCMonth() >= seasonStartMonth ? 1 : 0)
    : now.getUTCFullYear() - (now.getUTCMonth() < 7 ? 1 : 0);
  const url = `${espnLeagueUrl(league)}/teams/${teamKey}/schedule?season=${season}`;
  const schedule = await client.request(url, { validate(data) {
    if (!Array.isArray(data.events)) throw new Error("ESPN schedule response did not include an events list");
    if (!/^\d+$/.test(String(data.team?.id ?? (/^\d+$/.test(teamKey) ? teamKey : "")))) {
      throw new Error("ESPN schedule did not resolve the configured team's ID");
    }
  } });
  const payload = schedule.data;

  const teamId = String(payload.team?.id ?? (/^\d+$/.test(teamKey) ? teamKey : ""));
  if (!/^\d+$/.test(teamId)) throw new Error("ESPN schedule did not resolve the configured team's ID");
  const scoreboard = selectScoreboard(payload, now, { teamId, league, countdownDays });
  scoreboard.countdownDays = countdownDays;
  scoreboard.refreshedAt = schedule.refreshedAt;
  scoreboard[SOURCE_EXPIRES_AT] = schedule.expiresAt;
  scoreboard.timeZone = config.timeZone;
  const ids = [...new Set([scoreboard.spotlight, scoreboard.nextGame].filter(Boolean)
    .flatMap((game) => [game.selectedTeam.id, game.opponent.id]).concat(teamId))];
  // Look up actual competitors, without FBS/FCS conference or season allowlists.
  // Run in parallel with summary loading so a cold cache adds no serial delay.
  const metadataPromise = Promise.all(ids.map(async (id) => [id, await getTeam(id, league, fetchImpl)]));
  await Promise.all(["spotlight", "nextGame"].map(async (key) => {
    const game = scoreboard[key];
    if (!game) return;
    try {
      const summary = await client.request(`${espnLeagueUrl(league)}/summary?event=${game.id}`, {
        validate: (data) => validateSummary(data, game.id),
      });
      scoreboard[key] = enrichGame(game, summary.data);
      scoreboard[SOURCE_EXPIRES_AT] = Math.min(scoreboard[SOURCE_EXPIRES_AT], summary.expiresAt);
      if (key === "spotlight") scoreboard.refreshedAt = summary.refreshedAt;
    } catch {
      if (key === "spotlight") scoreboard.gamecastUnavailable = true;
      else scoreboard.nextGameDetailsUnavailable = true;
    }
  }));
  const metadata = new Map(await metadataPromise);
  await enrichScoreboardTeams(scoreboard, { fetchImpl, metadata });
  const selectedMetadata = metadata.get(teamId);
  if (selectedMetadata) {
    scoreboard.team = {
      ...scoreboard.team,
      name: selectedMetadata.displayName,
      abbreviation: selectedMetadata.abbreviation ?? scoreboard.team.abbreviation,
      ...teamBrand(selectedMetadata, league),
    };
  }
  scoreboard.source = "ESPN schedule + game summary";
  return scoreboard;
}
