import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { normalizeBasketballShot } from "../src/basketball-shots.js";
import { enrichBasketballGame } from "../src/basketball.js";
import { normalizeGame } from "../src/scoreboard.js";
import { createReplayFrames, REPLAY_GAMES } from "../src/replay.js";
import { basketballShotChartView, basketballShotLocation, basketballShotPosition } from "../public/basketball-shot-chart.js";
import { BASKETBALL_GOALS, basketballShotGeometry } from "../public/basketball-shot.js";

const leagues = ["mens-college-basketball", "womens-college-basketball"];
const root = new URL("./fixtures/games/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("manifest.json", root), "utf8"));
const summaryFor = async (entry) => JSON.parse(gunzipSync(await readFile(new URL(entry.file, root))));
const raw = { shootingPlay: true, scoringPlay: false, pointsAttempted: 3,
  text: "Shooter misses 24-foot three point jumper" };
function attempt(id, distanceFeet = 24, teamId = "a") {
  return { id, teamId, period: 1, clock: "19:17", text: `Shooter misses ${distanceFeet}-foot three point jumper`,
    shot: { made: false, pointsAttempted: 3, coordinate: null, distanceFeet } };
}
function game(league, plays = [attempt("shot")]) {
  return { id: "game", league, sport: "basketball", state: "live", homeAway: "home", plays,
    selectedTeam: { id: "h", abbreviation: "HME" }, opponent: { id: "a", abbreviation: "AWY" } };
}
function assertDistance(location, side, distance) {
  assert.ok(location, `${distance} ft has a location`);
  const rim = BASKETBALL_GOALS[side].rim;
  assert.ok(Math.abs(Math.hypot(location.x - rim.x, location.y - rim.y) / 8.32 - distance) < 1e-9,
    `${side} shot must remain exactly ${distance} ft from the actual basket`);
  assert.ok(location.x >= 108.96 - 1e-9 && location.x <= 891.04 + 1e-9);
  assert.ok(location.y >= 12 - 1e-9 && location.y <= 428 + 1e-9);
}

test("shot distances parse foot/feet, hyphens, spaces and decimals only from shooting-play text", () => {
  for (const phrase of ["24-foot", "24 foot", "24 feet", "24-feet", "24–foot", "24 FOOT"]) {
    assert.equal(normalizeBasketballShot({ ...raw, text: `Shooter misses ${phrase} three point jumper` }).distanceFeet, 24);
  }
  assert.equal(normalizeBasketballShot({ ...raw, text: "Shooter makes 12.5-foot jumper" }).distanceFeet, 12.5);
  assert.equal(normalizeBasketballShot({ ...raw, text: "Shooter makes 0-foot tip shot" }).distanceFeet, 0);
  for (const text of ["Shooter misses three point jumper", "Shooter makes layup", "Shooter makes free throw 1 of 2",
    "Shooter misses -24-foot shot", "Shooter misses .5-foot shot", "Shooter misses Infinity-foot shot", "24-football"]) {
    assert.equal(normalizeBasketballShot({ ...raw, text }).distanceFeet, null, text);
  }
  assert.equal(normalizeBasketballShot({ ...raw, shootingPlay: false }), null);
  assert.equal(normalizeBasketballShot({ ...raw, text: "Overturned 24-foot shot, no basket" }), null);
});

for (const league of leagues) {
  test(`${league}: reported coordinates take priority; missing and sentinel coordinates use only stated distances`, () => {
    const g = game(league);
    const p = g.plays[0];
    p.shot.coordinate = { x: 8, y: 27 };
    assert.deepEqual(basketballShotLocation(p, g, "away"), {
      ...basketballShotPosition(p.shot.coordinate, "away"), estimated: false,
    });
    for (const coordinate of [null, {}, { x: 51, y: 0 }, { x: -214748340, y: -214748365 }]) {
      p.shot.coordinate = coordinate;
      const location = basketballShotLocation(p, g, "away");
      assert.equal(location.estimated, true);
      assertDistance(location, "away", 24);
    }
    for (const distance of [null, undefined, "24", NaN, Infinity, -1, 100]) {
      p.shot.distanceFeet = distance;
      assert.equal(basketballShotLocation(p, g, "away"), null);
    }
    for (const pointsAttempted of [null, 1, 4]) {
      p.shot = { made: true, pointsAttempted, coordinate: null, distanceFeet: 15 };
      assert.equal(basketballShotLocation(p, g, "away"), null, "free throws and unknown point values are not guessed");
    }
    p.shot = { made: null, pointsAttempted: 3, coordinate: null, distanceFeet: 24 };
    assert.equal(basketballShotChartView(g).shots.length, 0, "unknown results remain unavailable");
    assert.equal(basketballShotLocation(p, g, "unknown"), null);
    assert.equal(basketballShotLocation(p, { ...g, league: "nba" }, "away"), null, "NBA remains reported-only");
  });

  test(`${league}: randomized angles spread across wings/top/corners, preserve distance and handle full-court heaves`, () => {
    const g = game(league);
    const bands = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 240; i++) {
      const p = attempt(`shot-${i}`);
      const a = basketballShotLocation(p, g, "away");
      const h = basketballShotLocation(p, g, "home");
      assertDistance(a, "away", 24);
      assertDistance(h, "home", 24);
      assert.ok(Math.abs(a.x + h.x - 1000) < 1e-9, "home and away locations mirror");
      assert.ok(Math.abs(a.y + h.y - 440) < 1e-9);
      const angle = Math.atan2(220 - a.y, a.x - BASKETBALL_GOALS.away.rim.x);
      bands[Math.min(5, Math.floor((angle + Math.PI / 2) / Math.PI * 6))]++;
    }
    assert.ok(bands.every((count) => count > 15), `angles should cover the semicircle: ${bands}`);
    for (const distance of [0, 1, 4, 12.5, 22, 24, 25, 26, 40, 70, 88.75, 90, Math.hypot(88.75, 25)]) {
      for (let i = 0; i < 30; i++) for (const side of ["away", "home"]) {
        assertDistance(basketballShotLocation(attempt(`heave-${i}`, distance), g, side), side, distance);
      }
    }
  });

  test(`${league}: estimates stay fixed across polls, mode changes and favorite choices, but respect corrections/removals`, () => {
    const g = game(league, [attempt("first"), attempt("last", 18, "h")]);
    const all = basketballShotChartView(g, "all");
    assert.equal(all.enabled, true);
    assert.equal(all.shots.length, 2);
    assert.match(all.message, /2 estimated locations.*Random angles/);
    assert.deepEqual(basketballShotChartView(structuredClone(g), "all"), all);
    assert.deepEqual(basketballShotChartView(g).shots, [all.shots[1]]);
    assert.deepEqual(basketballShotChartView({ ...g, homeAway: "away", selectedTeam: g.opponent, opponent: g.selectedTeam }, "all"), all);
    const updated = structuredClone(g);
    updated.plays[1].shot.made = true;
    const corrected = basketballShotChartView(updated).shots[0];
    assert.deepEqual([corrected.x, corrected.y], [all.shots[1].x, all.shots[1].y], "a result correction cannot change the angle");
    updated.plays[1].shot.distanceFeet = 12;
    assertDistance(basketballShotChartView(updated).shots[0], "home", 12);
    updated.plays[1].shot.coordinate = { x: 12, y: 9 };
    assert.equal(basketballShotChartView(updated).shots[0].estimated, false, "late provider coordinates replace the estimate");
    updated.plays.pop();
    assert.deepEqual(basketballShotChartView(updated, "all").shots, [all.shots[0]]);
    updated.plays.push(attempt("unlocated", null));
    assert.deepEqual(basketballShotChartView(updated).shots, [], "never resurrect an older shot as current");
    assert.equal(basketballShotChartView(updated).message, "Last shot location unavailable");
    assert.match(basketballShotChartView(updated, "all").message, /1 shot unavailable.*1 estimated location/);
    const otherGame = basketballShotLocation(g.plays[0], { ...g, id: "another-game" }, "away");
    assert.notDeepEqual([otherGame.x, otherGame.y], [all.shots[0].x, all.shots[0].y]);
    for (const state of ["scheduled", "postponed", "cancelled"]) assert.equal(basketballShotChartView({ ...g, state }).enabled, false);
  });

  test(`${league}: every recorded chart uses real coordinates; removed coordinates exercise the distance fallback`, async () => {
    let fieldGoals = 0, distances = 0;
    for (const entry of manifest.filter((entry) => entry.league === league)) {
      const summary = await summaryFor(entry);
      const normalized = enrichBasketballGame(normalizeGame(summary.header, { league, teamId: entry.homeTeamId }), summary);
      const goals = normalized.plays.filter((play) => [2, 3].includes(play.shot?.pointsAttempted));
      const view = basketballShotChartView(normalized, "all");
      assert.equal(view.shots.length, goals.length, entry.id);
      assert.ok(view.shots.every((shot) => !shot.estimated), entry.id);
      const unlocated = { ...normalized, plays: normalized.plays.map((play) => play.shot
        ? { ...play, shot: { ...play.shot, coordinate: null } } : play) };
      const fallback = basketballShotChartView(unlocated, "all");
      const withDistance = goals.filter((play) => Number.isFinite(play.shot.distanceFeet));
      assert.equal(fallback.shots.length, withDistance.length, entry.id);
      for (const shot of fallback.shots) {
        assert.equal(shot.estimated, true);
        assertDistance(shot, shot.side, shot.play.shot.distanceFeet);
      }
      fieldGoals += view.shots.length;
      distances += fallback.shots.length;
    }
    assert.equal(fieldGoals, league === leagues[0] ? 6028 : 1210);
    assert.equal(distances, league === leagues[0] ? 4214 : 717);
  });
}

test("college made-shot animation launches from the same reported or estimated point as its marker", () => {
  for (const league of leagues) for (const teamId of ["a", "h"]) {
    const p = attempt("made", 24, teamId);
    p.shot.made = true;
    const g = game(league, [p]);
    for (const coordinate of [null, { x: 8, y: 27 }]) {
      p.shot.coordinate = coordinate;
      const marker = basketballShotChartView(g).shots[0];
      const geometry = basketballShotGeometry(p, g);
      assert.deepEqual(geometry.start, { x: marker.x, y: marker.y });
      assert.equal(geometry.side, marker.side);
    }
    p.shot.coordinate = null;
    p.shot.made = false;
    assert.equal(basketballShotGeometry(p, g), null);
    p.shot.made = true;
    p.shot.distanceFeet = null;
    assert.equal(basketballShotGeometry(p, g), null);
  }
});

for (const key of ["ncaam", "ncaaw"]) {
  test(`${key} replay charts expose only the current prefix and keep estimates fixed when rewound`, async () => {
    const option = REPLAY_GAMES[key];
    const summary = await summaryFor(option);
    for (const play of summary.plays) play.coordinate = null;
    const frames = createReplayFrames(summary, option);
    const final = basketballShotChartView(frames.at(-1).spotlight, "all");
    const positions = new Map(final.shots.map((shot) => [shot.play.id, [shot.x, shot.y]]));
    let count = 0;
    for (const frame of frames) {
      const view = basketballShotChartView(frame.spotlight, "all");
      assert.ok(view.shots.length >= count && view.shots.length <= count + 1);
      for (const shot of view.shots) {
        assert.ok(frame.spotlight.plays.some((play) => play.id === shot.play.id));
        assert.deepEqual([shot.x, shot.y], positions.get(shot.play.id));
      }
      count = view.shots.length;
    }
    assert.ok(count > 40);
    assert.ok(basketballShotChartView(frames[30].spotlight, "all").shots.length < count);
  });
}
