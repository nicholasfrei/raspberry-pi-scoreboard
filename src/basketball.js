import { normalizeGame } from "./scoreboard.js";
import { broadcastNetworks, matchupPredictor, liveWinProbability } from "./game-details.js";
import { comparePlays } from "./play-order.js";
import { normalizeBasketballShot } from "./basketball-shots.js";

export const BASKETBALL_LEAGUES = ["nba", "mens-college-basketball", "womens-college-basketball"];
export const isBasketballLeague = (league) => BASKETBALL_LEAGUES.includes(league);

const LEADER_CATEGORIES = [
  { name: "points", label: "Points", stat: "PTS" },
  { name: "assists", label: "Assists", stat: "AST" },
  { name: "rebounds", label: "Rebounds", stat: "REB" },
];

function numericValue(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function eventCategory(play) {
  const words = (value) => typeof value === "string" ? value.replace(/([a-z])([A-Z])/g, "$1 $2") : "";
  const type = words(play.type?.text);
  const text = words(play.text);
  const description = `${type} ${text}`;
  // Challenge results describe timeout accounting, not a new timeout.
  if (/coach['’]?s challenge/i.test(description)) return "play";
  if (/\btime[\s-]?out\b/i.test(description)) return "timeout";
  // ESPN's Traveling type omits "turnover"; its play text includes it.
  // Check before fouls so an Offensive Foul Turnover is not just a foul.
  if (/\bturnover\b/i.test(description) || /^travel(?:ing|ling)$/i.test(type)) return "turnover";
  if (/free[\s-]?throw/i.test(description)) return "free-throw";
  const shotType = /shot|lay[ -]?up|dunk|jumper|field goal/i.test(type);
  if (/foul/i.test(type) || !shotType && /\bfoul\b/i.test(text)) return "foul";
  if (/rebound/i.test(type) || !shotType && /\brebound\b/i.test(text)) return "rebound";
  if (/block(?:ed)?\s*shot/i.test(type)) return "play";
  if (numericValue(play.scoreValue) === 3 && /shot|lay[ -]?up|dunk|jumper|field goal/i.test(description)
      || /\b3[- ]?(?:pt|point(?:er)?)\b|\bthree[- ]point(?:er)?\b/i.test(description)) {
    return "three-pointer";
  }
  if (/\bdunk\b/i.test(description)) return "dunk";
  if (/shot|lay[ -]?up|jumper|jump shot|field goal/i.test(description)) return "field-goal";
  if (/\bfoul\b/i.test(text)) return "foul";
  if (/\brebound\b/i.test(text)) return "rebound";
  return "play";
}

function scoreOf(value) {
  const score = numericValue(value);
  return score !== null && score >= 0 ? score : null;
}

function normalizePlays(summary, homeId, awayId) {
  const source = Array.isArray(summary.plays) ? summary.plays
    : Array.isArray(summary.plays?.items) ? summary.plays.items : [];
  const byId = new Map();
  for (const play of source) {
    if (play?.id != null) byId.set(String(play.id), play);
  }
  const ordered = [...byId.values()].sort(comparePlays);
  let previousHome = null;
  let previousAway = null;
  return ordered.map((play) => {
    const homeScore = scoreOf(play.homeScore);
    const awayScore = scoreOf(play.awayScore);
    const homeDelta = homeScore === null || previousHome === null ? 0 : homeScore - previousHome;
    const awayDelta = awayScore === null || previousAway === null ? 0 : awayScore - previousAway;
    if (homeScore !== null) previousHome = homeScore;
    if (awayScore !== null) previousAway = awayScore;

    const explicitTeam = play.team?.id == null ? null : String(play.team.id);
    const scoringTeamId = homeDelta > 0 && awayDelta <= 0 ? homeId
      : awayDelta > 0 && homeDelta <= 0 ? awayId
        : [homeId, awayId].includes(explicitTeam) ? explicitTeam : null;
    const scoreValue = numericValue(play.scoreValue);
    const scoring = Boolean(play.scoringPlay) || homeDelta > 0 || awayDelta > 0;
    const participants = (Array.isArray(play.participants) ? play.participants : []).flatMap((entry) => {
      const athlete = entry?.athlete;
      return athlete?.id == null ? [] : [{ id: String(athlete.id), name: athlete.displayName ?? athlete.shortName ?? null }];
    });
    return {
      id: String(play.id),
      sequenceNumber: numericValue(play.sequenceNumber),
      text: typeof play.text === "string" ? play.text
        : typeof play.type?.text === "string" ? play.type.text : "Play description unavailable",
      period: numericValue(play.period?.number),
      periodLabel: typeof play.period?.displayValue === "string" ? play.period.displayValue : null,
      clock: typeof play.clock?.displayValue === "string" ? play.clock.displayValue : null,
      type: typeof play.type?.text === "string" ? play.type.text : null,
      eventCategory: eventCategory(play),
      scoring,
      scoringTeamId: scoring ? scoringTeamId : null,
      scoreValue: Number.isFinite(scoreValue) ? scoreValue : null,
      awayScore,
      homeScore,
      teamId: [homeId, awayId].includes(explicitTeam) ? explicitTeam : null,
      shot: normalizeBasketballShot(play),
      participants,
      wallclock: typeof play.wallclock === "string" ? play.wallclock : null,
    };
  });
}

function statLeaders(summary, teamIds) {
  const reported = (Array.isArray(summary.leaders) ? summary.leaders : []).flatMap((teamEntry) => {
    if (!teamEntry || typeof teamEntry !== "object") return [];
    const teamId = String(teamEntry.team?.id ?? "");
    if (!teamIds.includes(teamId)) return [];
    return LEADER_CATEGORIES.flatMap((category) => {
      const stat = (Array.isArray(teamEntry.leaders) ? teamEntry.leaders : [])
        .find((entry) => entry?.name?.toLowerCase() === category.name);
      const leader = Array.isArray(stat?.leaders) ? stat.leaders[0] : null;
      if (!leader?.athlete?.displayName) return [];
      const rawValue = leader.value ?? leader.displayValue;
      if (rawValue == null || String(rawValue).trim() === "") return [];
      const value = numericValue(rawValue);
      if (value === null) return [];
      return [{ category: category.name, teamId, team: teamEntry.team?.abbreviation ?? "—",
        name: leader.athlete.displayName, shortName: leader.athlete.shortName ?? leader.athlete.displayName,
        value, displayValue: leader.displayValue ?? String(leader.value),
        summary: leader.summary ?? null, position: leader.athlete.position?.abbreviation ?? null,
        headshot: /^https:\/\//.test(leader.athlete.headshot?.href ?? "") ? leader.athlete.headshot.href : null }];
    });
  });
  const byCategory = new Map(reported.map((leader) => [`${leader.category}:${leader.teamId}`, leader]));
  for (const category of LEADER_CATEGORIES) {
    for (const team of (Array.isArray(summary.boxscore?.players) ? summary.boxscore.players : [])) {
      if (!team || typeof team !== "object") continue;
      const teamId = String(team.team?.id ?? "");
      if (!teamIds.includes(teamId) || byCategory.has(`${category.name}:${teamId}`)) continue;
      const group = (Array.isArray(team.statistics) ? team.statistics : [])
        .find((entry) => Array.isArray(entry?.labels) && entry.labels.includes(category.stat));
      const statIndex = group?.labels?.indexOf(category.stat) ?? -1;
      const athletes = (Array.isArray(group?.athletes) ? group.athletes : []).map((entry) => ({
        athlete: entry?.athlete,
        raw: entry?.stats?.[statIndex],
        value: numericValue(entry?.stats?.[statIndex]),
      })).filter((entry) => entry.athlete?.displayName && entry.raw != null
        && String(entry.raw).trim() !== "" && Number.isFinite(entry.value));
      athletes.sort((a, b) => b.value - a.value || a.athlete.displayName.localeCompare(b.athlete.displayName));
      const leader = athletes[0];
      if (!leader) continue;
      byCategory.set(`${category.name}:${teamId}`, {
        category: category.name, teamId, team: team.team?.abbreviation ?? "—",
        name: leader.athlete.displayName, shortName: leader.athlete.shortName ?? leader.athlete.displayName,
        value: leader.value, displayValue: String(leader.raw), summary: null,
        position: leader.athlete.position?.abbreviation ?? null,
        headshot: /^https:\/\//.test(leader.athlete.headshot?.href ?? "") ? leader.athlete.headshot.href : null,
      });
    }
  }
  return LEADER_CATEGORIES.map((category) => ({
    category: category.name,
    leaders: teamIds.map((teamId) => byCategory.get(`${category.name}:${teamId}`)).filter(Boolean),
  }));
}

function basketballHighlights(plays) {
  return plays.flatMap((play) => {
    let kind;
    let teamId = play.teamId;
    const description = `${play.type ?? ""} ${play.text}`.replace(/([a-z])([A-Z])/g, "$1 $2");
    const missed = /\bmiss(?:ed|es)?\b|\bblock(?:ed|s)?\b|\b(?:not|no)\s+(?:a\s+)?(?:make|made|basket|shot)\b/i.test(description);
    if (["timeout", "turnover"].includes(play.eventCategory)) {
      kind = `basketball-${play.eventCategory}`;
    } else if (play.eventCategory === "free-throw" && missed) {
      kind = "basketball-free-throw-missed";
    } else {
      // Score corrections can land on timeouts, rebounds or fouls. Only
      // actual made shots may produce a scoring celebration.
      if (!["field-goal", "three-pointer", "dunk", "free-throw"].includes(play.eventCategory)
          || missed || !(play.scoring || /\b(?:made|makes)\b/i.test(play.text))) return [];
      teamId = play.scoringTeamId ?? play.teamId;
      if (!teamId) return [];
      kind = { "three-pointer": "basketball-three-pointer", dunk: "basketball-dunk",
        "free-throw": "basketball-free-throw" }[play.eventCategory] ?? "basketball-score";
    }
    return [{ id: play.id, sequence: play.sequenceNumber, kind, teamId,
      detail: play.text, occurredAt: play.wallclock }];
  }).slice(-20);
}

function preserveScheduleDetails(updated, game) {
  for (const key of ["selectedTeam", "opponent"]) {
    const previous = game[key];
    const team = updated[key];
    if (previous?.id !== team.id) continue;
    if (!team.rankSource) {
      team.rank = previous.rank ?? null;
      team.rankSource = previous.rankSource ?? null;
    }
    team.record.overall ??= previous.record?.overall ?? null;
    team.record.conference ??= previous.record?.conference ?? null;
    team.conferenceId ??= previous.conferenceId ?? null;
    team.conferenceName ??= previous.conferenceName ?? null;
    team.conferenceStanding ??= previous.conferenceStanding ?? null;
  }
}

/** Normalize ESPN basketball schedules and flat full-game play-by-play summaries. */
export function enrichBasketballGame(game, summary) {
  const competition = summary.header?.competitions?.[0];
  if (!competition || String(summary.header?.id) !== game.id) throw new Error("Unexpected basketball game summary");
  const updated = normalizeGame({
    id: game.id, date: competition.date ?? game.kickoffAt, name: game.name,
    timeValid: !game.timeTbd,
    competitions: [{ ...competition, broadcasts: competition.broadcasts ?? summary.broadcasts,
      venue: summary.gameInfo?.venue ?? { fullName: game.venue } }],
  }, { teamId: game.selectedTeam?.id, league: game.league });
  if (!updated) throw new Error("Basketball summary is missing the matchup");
  preserveScheduleDetails(updated, game);

  const home = updated.homeAway === "home" ? updated.selectedTeam : updated.opponent;
  const away = updated.homeAway === "home" ? updated.opponent : updated.selectedTeam;
  const plays = normalizePlays(summary, home.id, away.id);
  const latest = plays.at(-1) ?? null;
  const latestSequence = Math.max(0, ...plays.map((play) => play.sequenceNumber).filter(Number.isFinite));
  const halftimePeriod = updated.league === "mens-college-basketball" ? 1 : 2;
  const halftimePlay = plays.findLast((play) => /end period|end of half/i.test(play.type ?? "")
    && !/end of game/i.test(play.text ?? "") && play.period === halftimePeriod);
  if (updated.state === "live" && updated.period === halftimePeriod && latest?.id === halftimePlay?.id
      && !/halftime/i.test(updated.status)) updated.status = "Halftime";

  return {
    ...updated,
    sport: "basketball",
    broadcasts: broadcastNetworks(competition.broadcasts ?? summary.broadcasts).length
      ? broadcastNetworks(competition.broadcasts ?? summary.broadcasts) : game.broadcasts ?? [],
    halftimeStartedAt: halftimePlay?.wallclock ?? null,
    fieldContext: {
      lastPlayId: latest?.id ?? null,
      lastPlayAt: latest?.wallclock ?? null,
      lastPlaySequence: latest?.sequenceNumber ?? null,
      lastPlayPeriod: latest?.period ?? null,
      lastPlayClock: latest?.clock ?? null,
      lastPlayType: latest?.type ?? "",
      scoringType: latest?.eventCategory ?? null,
      scoring: Boolean(latest?.scoring),
      turnover: latest?.eventCategory === "turnover",
      pause: latest?.eventCategory === "timeout" || /end period|end of half|end of game/i.test(latest?.type ?? ""),
      possessionTeamId: null,
    },
    possessionTeamId: null,
    ball: null,
    drives: [],
    currentDriveId: null,
    leaders: statLeaders(summary, [away.id, home.id]),
    highlights: basketballHighlights(plays),
    latestPlaySequence: latestSequence,
    latestPlayOrder: plays.map((play) => play.id),
    plays,
    liveWinProbability: liveWinProbability(summary.winprobability, updated),
    matchupPredictor: matchupPredictor(summary.predictor, updated),
  };
}
