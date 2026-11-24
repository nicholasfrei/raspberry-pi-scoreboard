import test from "node:test";
import assert from "node:assert/strict";
import { createFavoriteSchedules, favoriteRefreshAt } from "../src/favorite-schedules.js";
import { favoriteGameStatuses } from "../public/favorite-status.js";
import { selectFavoriteKey } from "../public/favorite-scheduler.js";
import { createTeamDirectory } from "../src/team-directory.js";

const minute = 60_000;
const hour = 60 * minute;
const start = Date.parse("2026-11-05T18:00:00Z");
const event = (id, team, state, date) => ({ id, date: new Date(date).toISOString(), competitions: [{
  status: { type: { state, detail: state } },
  competitors: [{ homeAway: "home", team: { id: team, abbreviation: team === "6" ? "DAL" : "UTSA" } },
    { homeAway: "away", team: { id: "1", abbreviation: "OPP" } }],
}] });
const response = (team, events) => ({ ok: true, json: async () => ({ team: { id: team }, events, season: { year: 2026 } }) });

test("favorite refresh deadlines follow every kickoff and live state", () => {
  const game = (offset, state = "scheduled", extra = {}) => ({ state, kickoffAt: new Date(start + offset).toISOString(), ...extra });
  assert.equal(favoriteRefreshAt([game(30 * hour)], start), start + 6 * hour);
  assert.equal(favoriteRefreshAt([game(25 * hour)], start), start + hour);
  assert.equal(favoriteRefreshAt([game(2 * hour)], start), start + 15 * minute);
  assert.equal(favoriteRefreshAt([game(10 * minute)], start), start + 5 * minute);
  assert.equal(favoriteRefreshAt([game(5 * minute)], start), start + minute);
  assert.equal(favoriteRefreshAt([game(-hour)], start), start + minute);
  assert.equal(favoriteRefreshAt([game(-hour, "live")], start), start + minute);
  assert.equal(favoriteRefreshAt([game(hour, "scheduled", { timeTbd: true })], start), start + hour);
});

test("unranked team schedules discover live games independently of slate and select across leagues", async () => {
  const calls = [];
  const load = createFavoriteSchedules({ now: () => start, fetchImpl: async (url) => {
    calls.push(url);
    return url.includes("2636") ? response("2636", [event("utsa", "2636", "in", start - hour)])
      : response("6", [event("dal", "6", "pre", start + 2 * hour)]);
  } });
  const favorites = [{ key: "nfl:dal" }, { key: "college-football:2636" }];
  const [dal, utsa] = await Promise.all(favorites.map(({ key }) => load(key)));
  const statuses = { ...favoriteGameStatuses([favorites[0]], [dal]), ...favoriteGameStatuses([favorites[1]], [utsa]) };
  assert.equal(selectFavoriteKey({ favorites, gamesByFavorite: statuses, now: start }), "college-football:2636");
  assert.equal(utsa.teamId, "2636");
  assert.equal(utsa.nextRefreshAt, start + minute);
  assert.equal(calls.length, 2);
  assert.ok(calls.every((url) => url.includes("/schedule?") && !url.includes("summary")));
});

test("cache shares in-flight and fresh requests, retains stale results and backs off independently", async () => {
  let clock = start, calls = 0, fail = false;
  const load = createFavoriteSchedules({ now: () => clock, fetchImpl: async () => {
    calls++;
    if (fail) throw new Error("offline");
    return response("2636", [event("utsa", "2636", "in", start - hour)]);
  } });
  const [a, b] = await Promise.all([load("college-football:2636"), load("college-football:2636")]);
  assert.equal(calls, 1);
  assert.deepEqual(a, b);
  await load("college-football:2636");
  assert.equal(calls, 1);
  clock += minute;
  fail = true;
  const stale = await load("college-football:2636");
  assert.equal(stale.stale, true);
  assert.equal(stale.games[0].id, "utsa");
  await load("college-football:2636");
  assert.equal(calls, 2);
  clock += minute;
  fail = false;
  assert.equal((await load("college-football:2636")).stale, false);
  assert.equal(calls, 3);
});

test("malformed and failed schedules remain unknown, never an empty successful slate", async () => {
  const load = createFavoriteSchedules({ now: () => start, fetchImpl: async () => response("2636", [{ id: "broken" }]) });
  const result = await load("college-football:2636");
  assert.equal(result.stale, true);
  assert.equal(result.games, null);
  await assert.rejects(load("college-football:../../x"), /Invalid favorite/);
});

test("concurrent favorite schedule loads are limited to four upstream requests", async () => {
  let running = 0, max = 0;
  const releases = [];
  const load = createFavoriteSchedules({ now: () => start, fetchImpl: async (url) => {
    running++;
    max = Math.max(max, running);
    await new Promise((resolve) => releases.push(resolve));
    running--;
    return response(/teams\/(\d+)\//.exec(url)[1], []);
  } });
  const pending = Array.from({ length: 8 }, (_, i) => load(`college-football:${i + 10}`));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(releases.length, 4);
  while (releases.length) {
    releases.shift()();
    await new Promise((resolve) => setImmediate(resolve));
  }
  await Promise.all(pending);
  assert.equal(max, 4);
});

test("basketball favorites use basketball endpoints and ending-year seasons at each season boundary", async () => {
  for (const [date, nbaSeason, collegeSeason] of [
    ["2026-09-30T18:00:00Z", 2026, 2026],
    ["2026-10-01T18:00:00Z", 2027, 2026],
    ["2026-11-01T18:00:00Z", 2027, 2027],
    ["2027-01-01T18:00:00Z", 2027, 2027],
  ]) {
    const calls = [];
    const load = createFavoriteSchedules({ now: () => Date.parse(date), fetchImpl: async (url) => {
      calls.push(url);
      return response("24", [event("next", "24", "pre", Date.parse(date) + hour)]);
    } });
    const [nba, college, women] = await Promise.all([load("nba:24"), load("mens-college-basketball:24"), load("womens-college-basketball:24")]);
    assert.equal(nba.stale, false);
    assert.equal(college.stale, false);
    assert.equal(women.stale, false);
    assert.equal(women.games[0].sport, "basketball");
    assert.equal(nba.games[0].sport, "basketball");
    assert.ok(calls.includes(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/24/schedule?season=${nbaSeason}`));
    assert.ok(calls.includes(`https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/teams/24/schedule?season=${collegeSeason}`));
    assert.ok(calls.includes(`https://site.api.espn.com/apis/site/v2/sports/basketball/womens-college-basketball/teams/24/schedule?season=${collegeSeason}`));
    await assert.rejects(load("nba:lakers"), /Invalid favorite/);
    await assert.rejects(load("mens-college-basketball:ark"), /Invalid favorite/);
    await assert.rejects(load("womens-college-basketball:ark"), /Invalid favorite/);
  }
});

test("NBA directory abbreviation favorites and numeric IDs load fresh schedules and match their games", async () => {
  const nbaTeams = [
    { id: "24", abbreviation: "SA", displayName: "San Antonio Spurs" },
    { id: "13", abbreviation: "LAL", displayName: "Los Angeles Lakers" },
  ];
  const directory = createTeamDirectory({ fetchImpl: async () => ({ ok: true, json: async () => ({
    sports: [{ leagues: [{ teams: nbaTeams.map((team) => ({ team })) }] }],
  }) }) });
  const teams = await directory.list("nba");
  const calls = [];
  const load = createFavoriteSchedules({ now: () => start, fetchImpl: async (url) => {
    calls.push(url);
    const key = /\/teams\/([^/]+)\/schedule/.exec(url)[1];
    const team = nbaTeams.find((team) => team.id === key || team.abbreviation.toLowerCase() === key);
    assert.ok(team, "schedule requests use the numeric ID or directory abbreviation");
    return response(team.id, [event(`next-${team.id}`, team.id, "pre", start + hour)]);
  } });
  for (const team of teams) {
    assert.equal(team.key, `nba:${team.abbreviation.toLowerCase()}`);
    const [abbreviated, numeric] = await Promise.all([load(team.key), load(`nba:${team.id}`)]);
    for (const schedule of [abbreviated, numeric]) {
      assert.equal(schedule.stale, false);
      assert.equal(schedule.teamId, team.id);
      assert.equal(schedule.games[0].id, `next-${team.id}`);
      assert.equal(favoriteGameStatuses([team], [schedule])[team.key].id, `next-${team.id}`);
    }
    assert.equal(abbreviated.key, team.key, "saved favorite keys need no migration");
    assert.deepEqual(abbreviated.games, numeric.games);
    await load(team.key);
  }
  assert.equal(calls.length, 4, "abbreviated favorites use the normal schedule cache");
});
