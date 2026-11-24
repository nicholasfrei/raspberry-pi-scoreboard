import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { parseConfig } from "../src/config.js";
import { normalizeGame } from "../src/scoreboard.js";
import { enrichGame } from "../src/gamecast.js";
import { getScoreboard } from "../src/espn.js";
import { createTeamDirectory } from "../src/team-directory.js";
import { createTeamSelection } from "../src/team-selection.js";
import { browseGames, createGameBrowser, isSupportedLeague } from "../src/game-browser.js";
import { createFavoriteSchedules } from "../src/favorite-schedules.js";
import { createFavoriteScores, isFavoriteScoreKey } from "../src/favorite-scores.js";
import { restoreFavorites } from "../public/team-picker.js";
import { favoriteUpcomingGames } from "../public/favorite-upcoming.js";
import { basketballShotChartView } from "../public/basketball-shot-chart.js";
import { inspectBasketballGame } from "../scripts/capture-basketball-research.js";

const league = "womens-college-basketball";
const men = "mens-college-basketball";
const root = new URL("./fixtures/games/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("manifest.json", root), "utf8"));
const entries = manifest.filter((entry) => entry.league === league);
const response = (data) => ({ ok: true, json: async () => data });
const summaryFor = async (entry) => JSON.parse(gunzipSync(await readFile(new URL(entry.file, root))));

test("NCAAW accepts numeric ESPN team URLs and rejects college abbreviation aliases", () => {
  const config = parseConfig({ teamUrl: `https://www.espn.com/${league}/team/_/id/251/texas-longhorns`,
    favorites: [{ teamUrl: `https://www.espn.com/${league}/team/_/id/8/arkansas-razorbacks` }] });
  assert.equal(config.league, league);
  assert.equal(config.teamKey, "251");
  assert.equal(config.favorites[0].league, league);
  assert.equal(isSupportedLeague(league), true);
  assert.equal(isFavoriteScoreKey(`${league}:251`), true);
  assert.equal(isFavoriteScoreKey(`${league}:tex`), false);
  assert.throws(() => parseConfig({ teamUrl: `https://www.espn.com/${league}/team/_/name/tex` }), /require/);
});

test("NCAAW FBS search intersects school IDs, retaining women's names and isolated favorite caches", async () => {
  const calls = [];
  const directory = createTeamDirectory({ fetchImpl: async (url) => {
    calls.push(url);
    if (url.includes("/groups/80/")) return response({ count: 2, items: ["251", "2641"].map((id) => ({
      $ref: `https://sports.core.api.espn.com/v2/sports/football/leagues/college-football/seasons/2026/teams/${id}?lang=en`,
    })) });
    const teams = url.includes(`/${league}/`) ? [
      { id: "2641", displayName: "Texas Tech Lady Raiders", name: "Lady Raiders" },
      { id: "251", displayName: "Texas Longhorns", name: "Longhorns" },
      { id: "2000", displayName: "FCS School", name: "Wildcats" },
      { id: "9999", displayName: "No Football School", name: "Bears" },
    ] : ["251", "2641", "2000"].map((id) => ({ id, displayName: `School ${id}`, name: "Team" }));
    return response({ sports: [{ leagues: [{ season: { year: 2026 }, teams: teams.map((team) => ({ team })) }] }] });
  } });
  const [women, menTeams] = await Promise.all([directory.list(league, "fbs"), directory.list(men, "fbs")]);
  assert.deepEqual(women.map((team) => team.key), [`${league}:251`, `${league}:2641`]);
  assert.equal(women[1].name, "Texas Tech Lady Raiders");
  assert.equal(menTeams.length, 2);
  assert.equal(calls.filter((url) => url.includes("/groups/80/")).length, 1);
  assert.equal((await directory.find(`${league}:2000`)).name, "FCS School", "like NCAAM, FBS is a search filter, not a watch allowlist");
  await assert.rejects(directory.list(league, "fcs"), /requires college/);
  assert.deepEqual(restoreFavorites(JSON.stringify(women), { teams: [] }), women);
  const registry = createTeamSelection(parseConfig({ teamUrl: `https://www.espn.com/${men}/team/_/id/251` }), {
    directory, load: async ({ config }) => ({ league: config.league, key: config.teamKey }),
  });
  const womensLoader = await registry.resolve(`${league}:251`);
  assert.notEqual(womensLoader, await registry.resolve(`${men}:251`));
  assert.equal((await womensLoader()).league, league);
});

test("the ten retrieved NCAAW games cover four quarters, overtime, and the NCAAM research categories", async () => {
  assert.equal(entries.length, 10);
  assert.equal(entries.reduce((sum, entry) => sum + entry.playCount, 0), 4664);
  assert.ok(entries.some((entry) => entry.periods.includes(5)));
  for (const entry of entries) {
    const summary = await summaryFor(entry);
    const audit = inspectBasketballGame(summary);
    for (const [category, covered] of Object.entries(audit.coverage)) assert.equal(covered, true, `${entry.id}: ${category}`);
    assert.deepEqual(audit.periods.slice(0, 4), [1, 2, 3, 4]);
    assert.ok(summary.plays.every((play) => {
      const [minutes, seconds] = play.clock.displayValue.split(":").map(Number);
      return minutes * 60 + seconds <= (play.period.number > 4 ? 5 : 10) * 60;
    }), "women's quarters are ten minutes and overtime is five minutes");
    const game = normalizeGame(summary.header, { league, teamId: entry.homeTeamId });
    const women = enrichGame(game, summary);
    const asMen = enrichGame({ ...game, league: men }, summary);
    for (const field of ["plays", "leaders", "highlights", "latestPlayOrder", "latestPlaySequence", "broadcasts", "liveWinProbability", "matchupPredictor"]) {
      assert.deepEqual(women[field], asMen[field], `${entry.id}: shared ${field} logic`);
    }
    assert.ok(women.leaders.every((category) => category.leaders.length === 2), "PTS/AST/REB for both teams");
    assert.equal(women.sport, "basketball");
    assert.equal(women.fieldConference, undefined);
    assert.equal(basketballShotChartView(women).enabled, true, "NCAAW shares the college shot chart");
    const halftime = summary.plays.find((play) => play.type.text === "End Period" && play.period.number === 2);
    assert.equal(women.halftimeStartedAt, halftime.wallclock);
  }
});

test("NCAAW halftime is only the Q2 break, not the end of Q1, Q3 or regulation", async () => {
  const entry = entries.find((entry) => entry.id === "401825313");
  const summary = await summaryFor(entry);
  for (const period of [1, 2, 3, 4, 5]) {
    const end = summary.plays.find((play) => play.type.text === "End Period" && play.period.number === period);
    const snapshot = structuredClone(summary);
    snapshot.header.competitions[0].status = { period, displayClock: "0:00", type: { state: "in", detail: "Live" } };
    snapshot.plays = [end];
    const game = normalizeGame(snapshot.header, { league, teamId: entry.homeTeamId });
    const result = enrichGame(game, snapshot);
    assert.equal(result.status, period === 2 ? "Halftime" : "Live");
    assert.equal(result.halftimeStartedAt, period === 2 ? end.wallclock : null);
  }
});

test("NCAAW Top 25 browsing matches NCAAM filtering and preserves date navigation", async () => {
  const summary = await summaryFor(entries[0]);
  const event = structuredClone(summary.header);
  event.date = event.competitions[0].date;
  event.competitions[0].competitors[0].curatedRank = { current: 7 };
  const unranked = structuredClone(event);
  unranked.id = "123";
  for (const competitor of unranked.competitions[0].competitors) {
    delete competitor.curatedRank;
    delete competitor.rank;
    delete competitor.ranks;
  }
  assert.deepEqual(browseGames({ events: [event, unranked] }, league).map((game) => game.id), [event.id]);
  const calls = [];
  const browser = createGameBrowser({ now: () => Date.parse("2026-02-01T20:00:00Z"), fetchImpl: async (url) => {
    calls.push(url);
    return url.includes("/scoreboard?") ? response({ events: [event] }) : { ok: false, status: 404 };
  } });
  const list = await browser.list(league, null, { date: "20260201" });
  assert.equal(list.games[0].sport, "basketball");
  assert.equal(list.date, "20260201");
  assert.equal(list.week, null);
  assert.equal(calls[0], `https://site.api.espn.com/apis/site/v2/sports/basketball/${league}/scoreboard?limit=1000&dates=20260201`);
  assert.throws(() => browser.list(league, 1), /Invalid game week/);
});

test("NCAAW favorites, schedules, Scores watch and upcoming rows use the women's feed", async () => {
  const entry = entries.find((entry) => entry.id === "401807597");
  const summary = await summaryFor(entry);
  const event = { ...summary.header, date: summary.header.competitions[0].date };
  const selected = event.competitions[0].competitors.find((team) => team.team.id === "251").team;
  const schedule = { team: selected, season: { year: 2026 }, events: [event] };
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    assert.ok(url.includes(`/${league}/`), `never cross into men's feeds: ${url}`);
    if (url.includes("/summary?")) return response(summary);
    if (url.includes("/schedule?")) return response(schedule);
    return { ok: false, status: 404 };
  };
  const now = new Date("2026-02-02T20:00:00Z");
  const scoreboard = await getScoreboard({ config: parseConfig({ teamUrl: `https://www.espn.com/${league}/team/_/id/251` }), now, fetchImpl });
  assert.equal(scoreboard.spotlight.id, entry.id);
  assert.equal(scoreboard.spotlight.sport, "basketball");
  assert.equal(scoreboard.spotlight.selectedTeam.score, 78);
  assert.equal(scoreboard.spotlight.opponent.score, 70);
  assert.equal(scoreboard.spotlight.plays.length, 448);
  const browser = createGameBrowser({ now: () => now.getTime(), fetchImpl });
  const watched = await browser.watch(league, entry.id, { teamKey: `${league}:201` });
  assert.equal(watched.spotlight.selectedTeam.id, "201");
  assert.equal(watched.spotlight.selectedTeam.score, 70);
  const load = createFavoriteSchedules({ now: () => now.getTime(), fetchImpl });
  const result = await load(`${league}:251`);
  assert.equal(result.stale, false);
  assert.equal(result.season, 2026);
  assert.equal(result.games[0].sport, "basketball");
  const scores = await createFavoriteScores({ schedule: load, now: () => now.getTime(), timeZone: "America/Chicago" })([`${league}:251`]);
  assert.deepEqual(scores.games.map((game) => game.id), [entry.id]);
  const favorite = { key: `${league}:251`, name: "Texas Longhorns" };
  const upcoming = favoriteUpcomingGames([favorite], { [favorite.key]: { games: [{ ...result.games[0], state: "live" }] } });
  assert.equal(upcoming[0].league, "NCAAW");
  assert.equal(upcoming[0].game.id, entry.id);
  assert.ok(calls.includes(`https://site.api.espn.com/apis/site/v2/sports/basketball/${league}/teams/251/schedule?season=2026`));
});

test("independently transcribed women's assisted three and missed FT retain source semantics", async () => {
  const summary = await summaryFor(entries.find((entry) => entry.id === "401825312"));
  const result = enrichGame(normalizeGame(summary.header, { league, teamId: "26" }), summary);
  const play = result.plays.find((play) => play.id === "401825312118320892");
  assert.equal(play.text, "Chazadi Wright makes 24-foot three point jumper (Hannah Stuelke assists)");
  assert.equal(play.type, "JumpShot");
  assert.equal(play.eventCategory, "three-pointer");
  assert.equal(play.periodLabel, "1st Quarter");
  assert.equal(play.period, 1);
  assert.equal(play.clock, "8:24");
  assert.equal(play.scoring, true);
  assert.equal(play.scoringTeamId, "2294");
  assert.equal(play.awayScore, 3);
  assert.equal(play.homeScore, 2);
  assert.deepEqual(play.participants.map((athlete) => athlete.id), ["5238283", "4682968"]);
  const missed = result.plays.find((play) => play.id === "401825312118323375");
  assert.equal(missed.text, "Hannah Stuelke misses free throw 2 of 2");
  assert.equal(missed.type, "MadeFreeThrow");
  assert.equal(missed.scoreValue, 1, "the attempted point value is not evidence of a make");
  assert.equal(missed.eventCategory, "free-throw");
  assert.equal(missed.scoring, false);
  assert.equal(missed.scoringTeamId, null);
  assert.equal(missed.period, 2);
  assert.equal(missed.clock, "8:39");
  assert.equal(missed.awayScore, 14);
  assert.equal(missed.homeScore, 17);
  assert.deepEqual(missed.participants.map((athlete) => athlete.id), ["4682968"]);
});
