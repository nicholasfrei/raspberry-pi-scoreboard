import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseConfig } from "../src/config.js";
import { normalizeGame } from "../src/scoreboard.js";
import { enrichBasketballGame } from "../src/basketball.js";
import { getScoreboard } from "../src/espn.js";
import { createTeamDirectory } from "../src/team-directory.js";
import { createTeamSelection } from "../src/team-selection.js";
import { createGameBrowser, isSupportedLeague } from "../src/game-browser.js";
import { basketballScoreboardBatchUrls, basketballTeamScheduleUrl, completedNbaScheduleEvents,
  BASKETBALL_RESEARCH_BATCH_SIZE, inspectBasketballGame }
  from "../scripts/capture-basketball-research.js";

const NBA = "nba";
const NCAAM = "mens-college-basketball";
const NBA_URL = "https://www.espn.com/nba/team/_/name/lal/los-angeles-lakers";
const COLLEGE_URL = "https://www.espn.com/mens-college-basketball/team/_/id/57/florida-gators";

function play(id, sequenceNumber, period, type, text, options = {}) {
  return { id, sequenceNumber, period: { number: period, displayValue: period === 1 ? "1st Half" : "2nd Half" },
    clock: { displayValue: "19:00" }, type: { text: type }, text, wallclock: `2026-11-05T00:${String(sequenceNumber).padStart(2, "0")}:00Z`,
    awayScore: 0, homeScore: 0, ...options };
}

function basketballEvent({ id = "123", league = NBA, state = "in", period = 2 } = {}) {
  const teams = league === NBA
    ? [{ id: "home", displayName: "Los Angeles Lakers", shortDisplayName: "L.A. Lakers", location: "Los Angeles", name: "Lakers", abbreviation: "LAL" },
      { id: "away", displayName: "Phoenix Suns", shortDisplayName: "Phoenix", location: "Phoenix", name: "Suns", abbreviation: "PHX" }]
    : [{ id: "home", displayName: "Florida Gators", shortDisplayName: "Florida", location: "Florida", name: "Gators", abbreviation: "FLA" },
      { id: "away", displayName: "Duke Blue Devils", shortDisplayName: "Duke", location: "Duke", name: "Blue Devils", abbreviation: "DUKE" }];
  return { id, date: "2026-11-05T23:00:00Z", name: `${teams[1].displayName} at ${teams[0].displayName}`,
    season: { year: 2026 }, competitions: [{ date: "2026-11-05T23:00:00Z", venue: { fullName: "Sample Arena" },
      status: { displayClock: "18:42", period, type: { state, detail: period === 2 ? "2nd Half" : "1st Half" } },
      competitors: teams.map((team, index) => ({ team, homeAway: index === 0 ? "home" : "away",
        score: index === 0 ? "1" : "5", record: [{ type: "total", summary: "4-2" }] })) }] };
}

function gameFor(event, league = NBA) {
  return normalizeGame(event, { teamId: "home", league });
}

function fullSummary(event) {
  const homeId = "home", awayId = "away";
  const plays = [
    play("p10", 10, 2, "Jump Shot", "Made 3-pt Jump Shot, assist by A. Passer", {
      homeScore: 1, awayScore: 5, scoreValue: 3, scoringPlay: true, team: { id: awayId },
      participants: [{ athlete: { id: "42", displayName: "A. Passer" } }],
    }),
    play("p1", 1, 1, "Jumpball", "Start game"),
    play("p9", 9, 2, "Jump Shot", "Made 2-pt Jump Shot", {
      homeScore: 1, awayScore: 2, scoreValue: 2, scoringPlay: true, team: { id: awayId },
    }),
    play("p5", 5, 1, "End Period", "End of 1st Half", { homeScore: 1 }),
    play("p2", 2, 1, "Shooting Foul", "Shooting Foul on A. Shooter"),
    play("p3", 3, 1, "Free Throw - 1 of 1", "A. Shooter makes free throw", {
      homeScore: 1, scoreValue: 1, scoringPlay: true, team: { id: homeId },
    }),
    play("p4", 4, 1, "Defensive Rebound", "Defensive rebound by A. Rebounder", { homeScore: 1 }),
    play("p6", 6, 2, "Start Period", "Start of 2nd Half", { homeScore: 1 }),
    // A corrected/backfilled play is appended after later plays in source order.
    play("late", 8, 2, "Personal Foul", "Personal Foul on A. Shooter", { homeScore: 1 }),
    play("p11", 11, 2, "End Period", "End of game", { homeScore: 1, awayScore: 5 }),
  ];
  return {
    header: event,
    broadcasts: [{ media: { shortName: "ESPN" } }],
    gameInfo: { venue: { fullName: "Sample Arena" } },
    plays,
    leaders: [
      { team: { id: awayId, abbreviation: "PHX" }, leaders: [
        { name: "points", leaders: [{ value: 21, displayValue: "21", summary: "7/12 FG, 3/4 FT", athlete: { displayName: "A. Scorer", shortName: "A. Scorer" } }] },
        { name: "assists", leaders: [{ value: 8, displayValue: "8", summary: "2 TO, 25 MIN", athlete: { displayName: "A. Passer", shortName: "A. Passer" } }] },
        { name: "rebounds", leaders: [{ value: 9, displayValue: "9", summary: "6 DREB, 3 OREB", athlete: { displayName: "A. Rebounder", shortName: "A. Rebounder" } }] },
      ] },
      { team: { id: homeId, abbreviation: "LAL" }, leaders: [
        { name: "points", leaders: [{ value: 20, displayValue: "20", summary: "8/15 FG, 4/5 FT", athlete: { displayName: "H. Scorer" } }] },
        { name: "assists", leaders: [{ value: 4, displayValue: "4", summary: "1 TO, 19 MIN", athlete: { displayName: "H. Passer" } }] },
        { name: "rebounds", leaders: [{ value: 6, displayValue: "6", summary: "4 DREB, 2 OREB", athlete: { displayName: "H. Rebounder" } }] },
      ] },
    ],
  };
}

test("basketball summaries normalize complete play order, scoring, events and presentation-ready leaders", () => {
  const event = basketballEvent();
  const result = enrichBasketballGame(gameFor(event), fullSummary(event));
  assert.equal(result.sport, "basketball");
  assert.equal(result.league, NBA);
  assert.equal(result.venue, "Sample Arena");
  assert.equal(result.broadcasts[0], "ESPN");
  assert.equal(result.plays.length, 10);
  assert.deepEqual(result.latestPlayOrder.slice(0, 7), ["p1", "p2", "p3", "p4", "p5", "p6", "late"]);
  assert.equal(result.latestPlayOrder.at(-1), "p11");
  assert.equal(result.latestPlaySequence, 11);
  assert.equal(result.plays.find((item) => item.id === "p2").eventCategory, "foul");
  assert.equal(result.plays.find((item) => item.id === "p3").eventCategory, "free-throw");
  assert.equal(result.plays.find((item) => item.id === "p4").eventCategory, "rebound");
  assert.equal(result.plays.find((item) => item.id === "p9").eventCategory, "field-goal");
  assert.equal(result.plays.find((item) => item.id === "p10").eventCategory, "three-pointer");
  assert.deepEqual(result.plays.find((item) => item.id === "p10").participants, [{ id: "42", name: "A. Passer" }]);
  assert.equal(result.plays.find((item) => item.id === "p10").scoringTeamId, "away");
  assert.deepEqual(result.leaders.map(({ category }) => category), ["points", "assists", "rebounds"]);
  assert.equal(result.leaders[0].leaders.find((item) => item.teamId === "away").value, 21);
  assert.equal(result.leaders[1].leaders.find((item) => item.teamId === "away").name, "A. Passer");
  assert.equal(result.leaders[2].leaders.find((item) => item.teamId === "home").value, 6);
  assert.deepEqual(result.highlights.map((item) => item.kind), ["basketball-free-throw", "basketball-score", "basketball-three-pointer"]);
  assert.equal(result.drives.length, 0);
  assert.equal(result.ball, null, "basketball must not invent a football-style possession spot");
});

test("basketball play normalization uses period, sequence and score deltas for scoring events", () => {
  const event = basketballEvent({ period: 4 });
  const summary = { header: event, plays: { items: [
    play("free-throw", 4, 2, "Free Throw", "Shooter makes free throw", {
      homeScore: "1", awayScore: "5", scoreValue: "1", scoringPlay: true,
    }),
    { ...play("overtime", 5, 5, "Jump Shot", "Made shot", {
      homeScore: 3, awayScore: 5, scoreValue: 2, scoringPlay: true, team: { id: "home" },
    }), period: { number: 5, displayValue: "OT" }, clock: { displayValue: "4:12" } },
    play("three", 3, 2, "Jump Shot", "Made jump shot", {
      homeScore: 0, awayScore: "5", scoreValue: 3, scoringPlay: true, team: { id: "away" },
    }),
    play("two", 2, 1, "Jump Shot", "Made jump shot", {
      homeScore: 0, awayScore: 2, scoreValue: 2, scoringPlay: true, team: { id: "away" },
    }),
    play("start", 1, 1, "Period", "Start", { homeScore: 0, awayScore: 0 }),
  ] } };

  const result = enrichBasketballGame(gameFor(event), summary);
  assert.deepEqual(result.latestPlayOrder, ["start", "two", "three", "free-throw", "overtime"]);
  assert.deepEqual(result.plays.map(({ period, periodLabel, clock }) => [period, periodLabel, clock]), [
    [1, "1st Half", "19:00"], [1, "1st Half", "19:00"], [2, "2nd Half", "19:00"], [2, "2nd Half", "19:00"],
    [5, "OT", "4:12"],
  ]);
  assert.equal(result.plays.find((item) => item.id === "three").eventCategory, "three-pointer",
    "scoreValue identifies a 3 even when the feed's description is generic");
  assert.equal(result.plays.find((item) => item.id === "free-throw").scoringTeamId, "home",
    "score snapshots can attribute a score when the play omits team.id");
  assert.deepEqual(result.highlights.map(({ id, kind, teamId }) => [id, kind, teamId]), [
    ["two", "basketball-score", "away"], ["three", "basketball-three-pointer", "away"],
    ["free-throw", "basketball-free-throw", "home"], ["overtime", "basketball-score", "home"],
  ]);
});

test("basketball categories match observed ESPN compact labels and parenthesized assists", () => {
  const event = basketballEvent();
  const summary = { header: event, plays: [
    play("compact-ft", 1, 1, "MadeFreeThrow", "Shooter makes free throw", {
      homeScore: 1, scoreValue: 1, scoringPlay: true, team: { id: "home" },
    }),
    play("missed-ft", 2, 1, "MadeFreeThrow", "Shooter misses free throw 1 of 2", { scoreValue: 1 }),
    play("missed-three", 3, 1, "JumpShot", "Shooter misses 24-foot three point jumper", { scoreValue: 3 }),
    play("assist-text", 4, 1, "LayUpShot", "Shooter makes layup (B. Passer assists)", {
      homeScore: 3, scoreValue: 2, scoringPlay: true, team: { id: "home" },
    }),
    play("block-only", 5, 1, "Block Shot", "Defender blocks the shot"),
  ] };
  const result = enrichBasketballGame(gameFor(event), summary);
  assert.deepEqual(result.plays.map(({ eventCategory }) => eventCategory), [
    "free-throw", "free-throw", "three-pointer", "field-goal", "play",
  ]);
  assert.equal(result.plays.find(({ id }) => id === "missed-ft").scoring, false,
    "scoreValue is the attempt value even when a free throw misses");
  assert.equal(result.plays.find(({ id }) => id === "missed-three").scoring, false,
    "scoreValue is the attempt value even when a field goal misses");
  assert.deepEqual(result.highlights.map(({ id }) => id), ["compact-ft", "missed-ft", "assist-text"]);
  const audit = inspectBasketballGame(summary);
  assert.ok(audit.counts.assists > 0,
    "ESPN records assists as '(Name assists)', not only 'assisted by' text");
  assert.equal(audit.counts.fieldGoals,
    inspectBasketballGame({ ...summary, plays: summary.plays.filter(({ id }) => id !== "block-only") }).counts.fieldGoals,
    "a Block Shot statistic is not a second field-goal attempt");
});

test("basketball leaders and scoring teams stay within the current matchup", () => {
  const event = basketballEvent({ league: NCAAM, period: 3 });
  const summary = {
    header: event,
    plays: [play("foreign-score", 1, 3, "Jump Shot", "Made three", {
      scoreValue: 3, scoringPlay: true, team: { id: "another-game-team" },
    })],
    leaders: [
      { team: { id: "another-game-team", abbreviation: "OUT" }, leaders: [
        { name: "points", leaders: [{ value: 99, athlete: { displayName: "Unrelated player" } }] },
      ] },
      { team: { id: "away", abbreviation: "DUKE" }, leaders: [
        { name: "points", leaders: [{ value: 22, athlete: { displayName: "Away scorer" } }] },
      ] },
    ],
  };

  const result = enrichBasketballGame(gameFor(event, NCAAM), summary);
  assert.equal(result.plays[0].teamId, null);
  assert.equal(result.plays[0].scoringTeamId, null);
  assert.deepEqual(result.highlights, []);
  assert.deepEqual(result.leaders.flatMap(({ leaders }) => leaders.map(({ teamId }) => teamId)), ["away"]);
  assert.throws(() => enrichBasketballGame(gameFor(event, NCAAM), { ...summary, header: { ...event, id: "999" } }),
    /Unexpected basketball game summary/);
});

test("basketball normalization treats malformed or missing feed fields as unknown", () => {
  const event = basketballEvent();
  const malformedPlay = {
    id: "malformed", sequenceNumber: null, period: { number: "bad", displayValue: 2 },
    clock: { displayValue: 360 }, type: { text: 5 }, text: 9, participants: { athlete: { id: "bad" } },
    homeScore: "", awayScore: null, scoreValue: "not-a-number", scoringPlay: false,
  };
  const result = enrichBasketballGame(gameFor(event), {
    header: event, plays: [null, {}, malformedPlay], leaders: "malformed",
    boxscore: { players: { unexpected: true } },
  });
  assert.equal(result.plays.length, 1);
  assert.deepEqual(result.plays[0], {
    id: "malformed", sequenceNumber: null, text: "Play description unavailable", period: null,
    periodLabel: null, clock: null, type: null, eventCategory: "play", scoring: false,
    scoringTeamId: null, scoreValue: null, awayScore: null, homeScore: null, teamId: null,
    shot: null, participants: [], wallclock: null,
  });
  assert.deepEqual(result.leaders.map(({ category, leaders }) => [category, leaders]), [
    ["points", []], ["assists", []], ["rebounds", []],
  ]);

  const empty = enrichBasketballGame(gameFor(event), { header: event });
  assert.deepEqual(empty.plays, []);
  assert.deepEqual(empty.highlights, []);
  assert.ok(empty.leaders.every(({ leaders }) => leaders.length === 0));
});

test("basketball research audit checks the requested play categories without storing play text", () => {
  const summary = fullSummary(basketballEvent());
  const audit = inspectBasketballGame(summary);
  assert.equal(audit.playCount, 10);
  assert.ok(audit.counts.fouls > 0);
  assert.ok(audit.counts.fieldGoals > 0);
  assert.ok(audit.counts.threePointers > 0);
  assert.ok(audit.counts.freeThrows > 0);
  assert.ok(audit.counts.assists > 0);
  assert.ok(audit.counts.rebounds > 0);
  assert.ok(audit.counts.scoreTransitions > 0);
  assert.ok(audit.counts.periodTransitions > 0);
  assert.ok(audit.counts.lateCorrectedOrdering > 0);
  assert.ok(audit.sourceOrderDifferences.movedPlayCount > 0);
  assert.ok(!Object.hasOwn(audit, "plays"), "audit keeps event descriptions out of its report");
});

test("basketball research scoreboard requests are one-day batches capped at ten events", () => {
  const urls = basketballScoreboardBatchUrls(NBA, "20261103", "2026-11-05");
  assert.equal(BASKETBALL_RESEARCH_BATCH_SIZE, 10);
  assert.equal(urls.length, 3);
  assert.deepEqual(urls.map((value) => {
    const url = new URL(value);
    return [url.pathname, url.searchParams.get("dates"), url.searchParams.get("limit")];
  }), [
    ["/apis/site/v2/sports/basketball/nba/scoreboard", "20261103", "10"],
    ["/apis/site/v2/sports/basketball/nba/scoreboard", "20261104", "10"],
    ["/apis/site/v2/sports/basketball/nba/scoreboard", "20261105", "10"],
  ]);
});

test("NBA research discovers games from a validated team-season schedule", () => {
  assert.equal(basketballTeamScheduleUrl("13", 2026),
    "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/13/schedule?season=2026");
  assert.throws(() => basketballTeamScheduleUrl("../13", 2026), /numeric team ID/);
  assert.throws(() => basketballTeamScheduleUrl("13", 1800), /numeric team ID/);
  const payload = { team: { id: "13" }, events: [
    { id: "1", competitions: [{ status: { type: { completed: true } } }] },
    { id: "2", competitions: [{ status: { type: { state: "pre" } } }] },
    { id: "3", competitions: [{ status: { type: { state: "post" } } }] },
    { id: "1", competitions: [{ status: { type: { state: "post" } } }] },
  ] };
  const seen = new Set(["3"]);
  assert.deepEqual(completedNbaScheduleEvents(payload, "13", seen).map(({ id }) => id), ["1"]);
  assert.throws(() => completedNbaScheduleEvents({ ...payload, team: { id: "14" } }, "13"), /did not match/);
  assert.throws(() => completedNbaScheduleEvents({ team: { id: "13" } }, "13"), /omitted events/);
});

test("basketball box-score fallback supplies missing leaders and college periods remain halves/OT", () => {
  const event = basketballEvent({ league: NCAAM, period: 3 });
  const summary = fullSummary(event);
  summary.leaders = [{ team: { id: "away" }, leaders: [
    { name: "points", leaders: [{ value: "N/A", displayValue: "N/A", athlete: { displayName: "Bad summary value" } }] },
  ] }];
  summary.boxscore = { players: [{ team: { id: "away", abbreviation: "DUKE" }, statistics: [{
    labels: ["MIN", "PTS", "REB", "AST"], athletes: [
      { athlete: { displayName: "D. Player", shortName: "D. Player" }, stats: ["30", "18", "8", "5"] },
      { athlete: { displayName: "A. Player", shortName: "A. Player" }, stats: ["32", "18", "8", "5"] },
    ],
  }] }] };
  const result = enrichBasketballGame(gameFor(event, NCAAM), summary);
  assert.equal(result.league, NCAAM);
  assert.equal(result.leaders.find((entry) => entry.category === "points").leaders[0].value, 18);
  assert.equal(result.leaders.find((entry) => entry.category === "points").leaders[0].name, "A. Player",
    "box-score ties resolve deterministically by player name");
  assert.equal(result.leaders.find((entry) => entry.category === "assists").leaders[0].value, 5);
  assert.equal(result.leaders.find((entry) => entry.category === "rebounds").leaders[0].value, 8);
});

test("basketball favorites stay opt-in while the picker exposes NBA and NCAAM search tabs", async () => {
  const defaultConfig = parseConfig({ teamUrl: "https://www.espn.com/nfl/team/_/name/dal/dallas-cowboys" });
  const config = parseConfig({ teamUrl: defaultConfig.teamUrl, favorites: [{ teamUrl: NBA_URL, name: "Los Angeles", mascot: "Lakers" }] });
  const calls = [];
  const load = async ({ config: favorite }) => ({ league: favorite.league, team: favorite.teamKey });
  const directory = createTeamDirectory({ fetchImpl: async (url) => {
    calls.push(url);
    const league = url.includes("/nba/") ? NBA : url.includes("/mens-college-basketball/") ? NCAAM
      : url.includes("/nfl/") ? "nfl" : "college-football";
    return { ok: true, json: async () => ({ sports: [{ leagues: [{ season: { year: 2026 }, teams: [{ team: {
      id: league === NBA ? "13" : league === NCAAM ? "57" : "6",
      displayName: "Sample Team", shortDisplayName: "Sample", name: "Team", abbreviation: league === NBA ? "LAL" : "SMP",
    } }] }] }] }) };
  } });
  const registry = createTeamSelection(config, { load, directory });
  assert.equal(registry.catalog.defaultKey, "nfl:dal");
  assert.deepEqual(registry.catalog.teams.map((team) => team.key), ["nba:lal", "nfl:dal"]);
  assert.equal((await registry.get("nba:lal")()).league, NBA);
  assert.equal((await registry.resolve("nba:13")) !== undefined, true);
  assert.ok(calls.some((url) => url.includes("/basketball/nba/teams?limit=1000")));
  assert.equal(isSupportedLeague(NBA), true);
  assert.equal(isSupportedLeague(NCAAM), true);

  const search = await registry.searchTeams();
  assert.deepEqual(search.map((team) => team.league), ["nfl", "college-football"]);
  const configJson = JSON.parse(await readFile(new URL("../config.json", import.meta.url), "utf8"));
  assert.ok(configJson.favorites.every(({ teamUrl }) => /\/(?:nfl|college-football)\//.test(teamUrl)));
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const choices = html.match(/<button type="button" data-league="[^"]+"/g) ?? [];
  assert.deepEqual(choices, [
    '<button type="button" data-league="nfl"',
    '<button type="button" data-league="fbs"',
    '<button type="button" data-league="fcs"',
    '<button type="button" data-league="nba"',
    '<button type="button" data-league="ncaam"',
    '<button type="button" data-league="ncaaw"',
  ]);
});

test("basketball scoreboard requests the selected league schedule and each selected game's summary", async () => {
  const event = basketballEvent({ id: "456", state: "post", period: 4 });
  event.competitions[0].competitors[0].team.id = "13";
  event.competitions[0].competitors[1].team.id = "21";
  event.competitions[0].status.type = { state: "post", completed: true, detail: "Final" };
  const calls = [];
  const result = await getScoreboard({ config: parseConfig({ teamUrl: NBA_URL }),
    now: new Date("2026-11-05T12:00:00Z"), fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes("/schedule?")) return { ok: true, json: async () => ({ team: event.competitions[0].competitors[0].team,
        season: { year: 2026 }, events: [event] }) };
      if (url.includes("/summary?")) return { ok: true, json: async () => ({ ...fullSummary(event), header: event }) };
      if (url.endsWith("/teams/13")) return { ok: true, json: async () => ({ team: { ...event.competitions[0].competitors[0].team,
        logos: [{ href: "https://example.test/lal.png", rel: ["default"] }] } }) };
      if (url.endsWith("/teams/21")) return { ok: true, json: async () => ({ team: event.competitions[0].competitors[1].team }) };
      return { ok: false, status: 404 };
    } });
  assert.ok(calls.some((url) => url.includes("/basketball/nba/teams/lal/schedule?season=2027")));
  assert.ok(calls.some((url) => url.includes("/basketball/nba/summary?event=456")));
  assert.equal(result.spotlight.sport, "basketball");
  assert.equal(result.spotlight.state, "final");
  assert.equal(result.source, "ESPN schedule + game summary");
});

test("game-browser fetches basketball scoreboards and exact ESPN summaries without adding week controls", async () => {
  const event = basketballEvent({ id: "789", state: "in" });
  const calls = [];
  const browser = createGameBrowser({ fetchImpl: async (url) => {
    calls.push(url);
    if (url.includes("/nba/scoreboard?limit=1000&dates=")) return { ok: true, json: async () => ({ events: [event] }) };
    return { ok: true, json: async () => ({ header: event, plays: [] }) };
  } });
  const list = await browser.list(NBA);
  assert.equal(list.games[0].sport, "basketball");
  assert.ok(calls[0].startsWith("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard"));
  const watch = await browser.watch(NBA, "789");
  assert.equal(watch.spotlight.id, "789");
  assert.equal(watch.spotlight.sport, "basketball");
  assert.ok(calls.some((url) => url.endsWith("/basketball/nba/summary?event=789")));
  assert.throws(() => browser.list(NBA, 1), /Invalid game week/);
  assert.throws(() => browser.watch("mlb", "789"), /Invalid game/);
});

test("game-browser keeps NBA and college feeds isolated for identical game IDs", async () => {
  const nba = basketballEvent({ id: "900", league: NBA, state: "post", period: 4 });
  const college = basketballEvent({ id: "900", league: NCAAM, state: "post", period: 2 });
  nba.competitions[0].status.type = { state: "post", completed: true, detail: "Final" };
  college.competitions[0].status.type = { state: "post", completed: true, detail: "Final" };
  college.competitions[0].competitors[0].curatedRank = { current: 7 };
  const calls = [];
  const browser = createGameBrowser({ fetchImpl: async (url) => {
    calls.push(url);
    if (url.includes("/nba/scoreboard?")) return { ok: true, json: async () => ({ events: [nba] }) };
    if (url.includes("/mens-college-basketball/scoreboard?")) return { ok: true, json: async () => ({ events: [college] }) };
    const event = url.includes("/nba/") ? nba : college;
    return { ok: true, json: async () => ({ header: event, plays: [] }) };
  } });

  const [nbaList, collegeList] = await Promise.all([browser.list(NBA), browser.list(NCAAM)]);
  assert.equal(nbaList.games[0].league, NBA);
  assert.equal(collegeList.games[0].league, NCAAM);
  const [nbaWatch, collegeWatch] = await Promise.all([browser.watch(NBA, "900"), browser.watch(NCAAM, "900")]);
  assert.equal(nbaWatch.spotlight.league, NBA);
  assert.equal(collegeWatch.spotlight.league, NCAAM);
  assert.equal(calls.filter((url) => url.includes("/summary?event=900")).length, 2);
});
