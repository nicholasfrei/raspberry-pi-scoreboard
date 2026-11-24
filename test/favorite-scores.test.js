import test from "node:test";
import assert from "node:assert/strict";
import { createFavoriteScores, favoriteScoresWeek } from "../src/favorite-scores.js";

test("favorite score weeks run Thursday through Wednesday in the configured zone, across DST and New Year", () => {
  for (const [at, zone, start, end] of [
    ["2026-11-05T05:59:59Z", "America/Chicago", "20261029", "20261104"],
    ["2026-11-05T06:00:00Z", "America/Chicago", "20261105", "20261111"],
    ["2026-11-08T18:00:00Z", "America/Chicago", "20261105", "20261111"],
    ["2026-11-12T05:59:59Z", "America/Chicago", "20261105", "20261111"],
    ["2026-11-12T06:00:00Z", "America/Chicago", "20261112", "20261118"],
    ["2026-11-01T08:00:00Z", "America/Chicago", "20261029", "20261104"],
    ["2027-01-01T01:00:00Z", "America/Chicago", "20261231", "20270106"],
    ["2026-11-04T12:30:00Z", "Pacific/Auckland", "20261105", "20261111"],
  ]) assert.deepEqual(favoriteScoresWeek(Date.parse(at), zone), { start, end }, `${at} / ${zone}`);
});

const game = (league, id, kickoffAt, state = "scheduled", extra = {}) => ({ league, id, kickoffAt, state, ...extra });
const at = Date.parse("2026-11-08T18:00:00Z");

test("weekly favorites include finals, live and all upcoming games across leagues; deduplicate favorite matchups", async () => {
  const past = game("nfl", "same-id", "2026-11-06T01:15:00Z", "final");
  const live = game("college-football", "same-id", "2026-11-07T18:00:00Z", "live");
  const basketball = [game("nba", "nba-1", "2026-11-06T03:00:00Z", "final"), game("nba", "nba-2", "2026-11-10T03:00:00Z")];
  const games = {
    "nfl:dal": [past, game("nfl", "outside-before", "2026-11-05T05:59:59Z"), game("nfl", "last-minute", "2026-11-12T05:59:59Z"), game("nfl", "outside-after", "2026-11-12T06:00:00Z")],
    "nfl:6": [past], "college-football:8": [live], "nba:lal": basketball,
    "mens-college-basketball:251": [game("mens-college-basketball", "college-hoops", "2026-11-11T20:00:00Z")],
  };
  const calls = [];
  const load = createFavoriteScores({ now: () => at, timeZone: "America/Chicago", schedule: async (key) => {
    calls.push(key);
    return { games: games[key], refreshedAt: new Date(at).toISOString(), stale: false };
  } });
  const result = await load([...Object.keys(games), "nfl:dal"]);
  assert.equal(calls.length, 5);
  assert.deepEqual(result.games.map(({ id }) => id), ["same-id", "nba-1", "same-id", "nba-2", "college-hoops", "last-minute"]);
  assert.equal(result.favoriteCount, 5);
  assert.equal(result.stale, false);
  assert.deepEqual(result.week, { start: "20261105", end: "20261111" });
});

test("TBD dates are not shifted out of the week and malformed dates are omitted", async () => {
  const load = createFavoriteScores({ now: () => at, timeZone: "America/Chicago", schedule: async () => ({
    games: [game("college-football", "tbd", "2026-11-05T00:00:00Z", "scheduled", { timeTbd: true }), game("college-football", "bad", "bad")],
    refreshedAt: new Date(at).toISOString(),
  }) });
  assert.deepEqual((await load(["college-football:8"])).games.map(({ id }) => id), ["tbd"]);
});

test("partial outages retain cached games, prefer fresh duplicate scores, and never claim unavailable schedules are empty", async () => {
  const old = game("nfl", "one", "2026-11-08T18:00:00Z", "live", { score: 7 });
  const fresh = { ...old, score: 14 };
  const load = createFavoriteScores({ now: () => at, timeZone: "America/Chicago", schedule: async (key) => {
    if (key === "nba:lal") throw new Error("offline");
    if (key === "nfl:6") return { games: [fresh], refreshedAt: new Date(at).toISOString(), stale: false };
    return { games: [old], refreshedAt: new Date(at - 60_000).toISOString(), stale: true };
  } });
  const result = await load(["nfl:dal", "nfl:6", "nba:lal"]);
  assert.equal(result.games[0].score, 14);
  assert.equal(result.stale, true);
  assert.deepEqual(result.staleTeams, ["nfl:dal"]);
  assert.deepEqual(result.unavailableTeams, ["nba:lal"]);
  assert.equal(result.refreshedAt, new Date(at - 60_000).toISOString());
});

test("empty favorites do not load schedules and invalid favorites never reach upstream", async () => {
  let calls = 0;
  const load = createFavoriteScores({ now: () => at, timeZone: "America/Chicago", schedule: async () => { calls++; } });
  assert.equal((await load([])).favoriteCount, 0);
  assert.equal(calls, 0);
  for (const keys of [["nfl:../x"], ["mens-college-basketball:tex"], ["mlb:nyy"], Array(201).fill("nfl:dal")]) {
    await assert.rejects(load(keys), /Invalid favorites/);
  }
  assert.equal(calls, 0);
});
