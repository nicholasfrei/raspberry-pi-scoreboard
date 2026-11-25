import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { normalizeBasketballShot } from "../src/basketball-shots.js";
import { enrichBasketballGame } from "../src/basketball.js";
import { normalizeGame } from "../src/scoreboard.js";
import { createReplayFrames, REPLAY_GAMES } from "../src/replay.js";
import { basketballShotPosition, basketballShotChartView, createBasketballShotChart }
  from "../public/basketball-shot-chart.js";

const away = { id: "a", abbreviation: "AWY", color: "#000000" };
const home = { id: "h", abbreviation: "HME", color: "#5a2d81" };
const rawShot = { shootingPlay: true, scoringPlay: true, pointsAttempted: 2,
  coordinate: { x: 23, y: 4 }, text: "Shooter makes driving layup" };
function play(id, options = {}) {
  return { id, teamId: "a", period: 1, clock: "11:36", text: rawShot.text,
    shot: normalizeBasketballShot(rawShot), ...options };
}
function game(plays = [play("first"), play("last", { teamId: "h",
  text: "Shooter misses three point jumper", shot: { made: false, pointsAttempted: 3, coordinate: { x: 29, y: 26 } } })]) {
  return { id: "game", league: "nba", sport: "basketball", state: "live", homeAway: "home",
    selectedTeam: home, opponent: away, plays };
}

test("shot evidence never uses score deltas, placeholders or unrelated play coordinates", () => {
  assert.equal(normalizeBasketballShot({ ...rawShot, shootingPlay: false }), null);
  assert.equal(normalizeBasketballShot({ ...rawShot, shootingPlay: "true" }), null);
  assert.equal(normalizeBasketballShot({ ...rawShot, text: "Shot overturned, no basket" }), null);
  assert.equal(normalizeBasketballShot({ ...rawShot, text: "Shooter misses layup" }).made, false,
    "explicit miss wins over a stale scoring flag");
  assert.equal(normalizeBasketballShot({ ...rawShot, text: "Defender blocks Shooter's layup" }).made, false);
  assert.equal(normalizeBasketballShot({ ...rawShot, scoringPlay: false }).made, false);
  assert.equal(normalizeBasketballShot({ ...rawShot, scoringPlay: undefined, text: "Shot attempted" }).made, null);
  assert.equal(normalizeBasketballShot({ ...rawShot, scoringPlay: undefined }).made, true);
  assert.equal(normalizeBasketballShot({ ...rawShot, pointsAttempted: "3" }).pointsAttempted, 3);
  for (const value of [null, "", "bad", true, 0, 4]) {
    assert.equal(normalizeBasketballShot({ ...rawShot, pointsAttempted: value }).pointsAttempted, null);
  }
  for (const coordinate of [null, {}, { x: null, y: 0 }, { x: "23", y: 4 }, { x: NaN, y: 4 },
    { x: Infinity, y: 0 }, { x: -214748340, y: -214748365 }, { x: 51, y: 4 }, { x: 25, y: -5 }, { x: 25, y: 91 }]) {
    assert.equal(normalizeBasketballShot({ ...rawShot, coordinate }).coordinate, null);
  }
  assert.deepEqual(normalizeBasketballShot(rawShot), { made: true, pointsAttempted: 2, coordinate: { x: 23, y: 4 }, distanceFeet: null });
});

test("ESPN's width/length axes rotate into the actual SVG court for each team", () => {
  // The two examples from game 401909295: 8.51% / 46% from bottom for away,
  // 92.55% / 54% from bottom for home. ESPN uses a four-foot baseline offset.
  const a = basketballShotPosition({ x: 23, y: 4 }, "away");
  const h = basketballShotPosition({ x: 23, y: 3 }, "home");
  assert.ok(Math.abs(a.x - (108.96 + 8 * 8.32)) < 1e-9);
  assert.ok(Math.abs(a.y - (12 + 27 * 8.32)) < 1e-9);
  assert.ok(Math.abs(h.x - (891.04 - 7 * 8.32)) < 1e-9);
  assert.ok(Math.abs(h.y - (12 + 23 * 8.32)) < 1e-9);
  assert.deepEqual(basketballShotPosition({ x: 0, y: -4 }, "away"), { x: 108.96, y: 428 });
  const heave = basketballShotPosition({ x: 50, y: 90 }, "away");
  assert.ok(Math.abs(heave.x - 891.04) < 1e-9, "full-court heaves must not be clamped to half court");
  assert.equal(heave.y, 12);
  assert.equal(basketballShotPosition({ x: 50, y: 91 }, "away"), null);
  assert.equal(basketballShotPosition({ x: 0, y: 0 }, "unknown"), null);
  assert.equal(basketballShotPosition({ x: "0", y: 0 }, "away"), null);
});

test("latest is one field-goal attempt; all includes both teams and no free throws or fouls", () => {
  const g = game();
  g.plays.push(play("ft", { shot: { made: true, pointsAttempted: 1, coordinate: null } }),
    play("foul", { shot: null }));
  assert.deepEqual(basketballShotChartView(g).shots.map(({ play }) => play.id), ["last"]);
  const all = basketballShotChartView(g, "all");
  assert.deepEqual(all.shots.map(({ play, side }) => [play.id, side, play.shot.made]), [["first", "away", true], ["last", "home", false]]);
  assert.deepEqual(all.teams.map(({ made, fieldGoals, freeThrowsMade, freeThrows }) =>
    [made, fieldGoals.length, freeThrowsMade, freeThrows]), [[1, 1, 1, 1], [0, 1, 0, 0]]);
  const reversedFavorite = { ...g, homeAway: "away", selectedTeam: away, opponent: home };
  assert.deepEqual(basketballShotChartView(reversedFavorite, "all"), all, "favorite choice cannot flip team ends");
  const lateQuarter = { ...g, plays: g.plays.map((play) => ({ ...play, period: 4 })) };
  assert.deepEqual(basketballShotChartView(lateQuarter, "all").shots.map(({ x, y }) => [x, y]),
    all.shots.map(({ x, y }) => [x, y]));
});

test("an unlocated latest shot never silently resurrects an older shot", () => {
  const g = game();
  g.plays.push(play("unlocated", { shot: { made: false, pointsAttempted: 2, coordinate: null } }));
  assert.deepEqual(basketballShotChartView(g).shots, []);
  assert.match(basketballShotChartView(g).message, /Last shot location unavailable/);
  assert.equal(basketballShotChartView(g, "all").shots.length, 2);
  assert.equal(basketballShotChartView(g, "all").message, "1 shot unavailable");
  g.plays.push(play("unknown", { shot: { made: null, pointsAttempted: 2, coordinate: { x: 25, y: 10 } } }));
  assert.equal(basketballShotChartView(g, "all").message, "2 shots unavailable");
  assert.deepEqual(basketballShotChartView(game([play("outsider", { teamId: "other" })]), "all").shots, []);
});

test("full recorded NBA game includes every reported attempt, including heaves excluded from official FG totals", async () => {
  const option = REPLAY_GAMES.nba;
  const summary = JSON.parse(gunzipSync(await readFile(new URL(`fixtures/games/${option.file}`, import.meta.url))));
  const normalized = enrichBasketballGame(normalizeGame(summary.header, option), summary);
  const view = basketballShotChartView(normalized, "all");
  assert.equal(view.shots.length, 167);
  assert.equal(basketballShotChartView(normalized).shots.length, 1);
  for (const entry of view.teams) {
    const stats = summary.boxscore.teams.find(({ team }) => team.id === entry.team.id).statistics;
    const heaves = entry.fieldGoals.filter((play) => /heave/i.test(play.text));
    assert.equal(`${entry.made}-${entry.fieldGoals.length - heaves.length}`,
      stats.find(({ name }) => name === "fieldGoalsMade-fieldGoalsAttempted").displayValue);
    assert.equal(`${entry.freeThrowsMade}-${entry.freeThrows}`, stats.find(({ name }) => name === "freeThrowsMade-freeThrowsAttempted").displayValue);
  }
  const frames = createReplayFrames(summary, option);
  let lastCount = 0;
  for (const frame of frames) {
    const chart = basketballShotChartView(frame.spotlight, "all");
    assert.ok(chart.shots.length >= lastCount && chart.shots.length <= lastCount + 1);
    assert.ok(chart.shots.every(({ play }) => frame.spotlight.plays.some(({ id }) => id === play.id)));
    lastCount = chart.shots.length;
  }
  assert.equal(lastCount, view.shots.length);
  const rewind = basketballShotChartView(frames[30].spotlight, "all");
  assert.ok(rewind.shots.length < lastCount, "stepping back must remove later shots");
});

class Element {
  constructor(name, document) {
    this.name = name; this.ownerDocument = document; this.children = []; this.dataset = {};
    this.attributes = {}; this.listeners = {}; this.hidden = false; this.textContent = "";
    this.style = { setProperty() {} };
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
    if (name === "data-shot-id") this.dataset.shotId = String(value);
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  addEventListener(type, handler) { this.listeners[type] = handler; }
  closest() { return this.dataset.shotId ? this : null; }
  click(target = this) { this.listeners.click?.({ target }); }
}

function fixture() {
  const document = { createElement: (name) => new Element(name, document),
    createElementNS: (ns, name) => { assert.equal(ns, "http://www.w3.org/2000/svg"); return new Element(name, document); } };
  const nodes = Object.fromEntries(["svg", "layer", "toggle", "legend", "note", "detail"].map((name) => [name, document.createElement(name)]));
  const chart = createBasketballShotChart({ ...nodes, document });
  return { ...nodes, chart };
}

for (const league of ["nba", "mens-college-basketball", "womens-college-basketball"]) {
  test(`${league} opens with all shots and keeps Live mode only for the current game`, () => {
    const v = fixture();
    const g = { ...game(), league };
    v.chart.update(g);
    assert.equal(v.toggle.hidden, false);
    assert.equal(v.toggle.textContent, "Live");
    assert.equal(v.toggle.attributes["aria-pressed"], "true");
    assert.equal(v.layer.children.length, 2);
    const marker = v.layer.children[0];
    v.chart.update(structuredClone(g));
    assert.equal(v.layer.children[0], marker, "an unchanged poll preserves DOM and focus");
    v.chart.update({ ...g, plays: [...g.plays, play("new")] });
    assert.equal(v.layer.children.length, 3);
    assert.equal(v.toggle.textContent, "Live", "new shots do not reset all-shots mode");
    v.toggle.click();
    assert.equal(v.toggle.textContent, "All shots");
    assert.equal(v.toggle.attributes["aria-pressed"], "false");
    assert.equal(v.layer.children.length, 1);
    assert.equal(v.layer.children[0].dataset.shotId, "new");
    v.chart.update(structuredClone(g));
    assert.equal(v.toggle.textContent, "All shots", "polls retain Live mode");
    assert.equal(v.layer.children[0].dataset.shotId, "last");
    const reloaded = fixture();
    reloaded.chart.update(g);
    assert.equal(reloaded.layer.children.length, 2);
    v.chart.update({ ...g, id: "next" });
    assert.equal(v.layer.children.length, 2);
    assert.equal(v.toggle.textContent, "Live", "another game resets to all shots");
    v.toggle.click();
    v.chart.update(g);
    assert.equal(v.layer.children.length, 2, "returning to a game also starts with all shots");
  });
}

test("switching leagues with the same game ID resets to all shots and clears selection", () => {
  const v = fixture();
  v.chart.update(game());
  v.toggle.click();
  v.layer.click(v.layer.children[0]);
  assert.equal(v.detail.hidden, false);
  v.chart.update({ ...game(), league: "mens-college-basketball" });
  assert.equal(v.layer.children.length, 2);
  assert.equal(v.toggle.textContent, "Live");
  assert.equal(v.detail.hidden, true);
});

test("corrections replace coordinates/results and removed shots disappear instead of accumulating", () => {
  const v = fixture();
  const original = game();
  v.chart.update(original);
  const changed = { ...original, plays: [play("first", { shot: { made: false, pointsAttempted: 3, coordinate: { x: 10, y: 20 } } })] };
  v.chart.update(changed);
  assert.equal(v.layer.children.length, 1);
  assert.equal(v.layer.children[0].attributes["data-made"], "false");
  assert.equal(v.layer.children[0].children.at(-1).attributes.fill, "none");
  const position = basketballShotPosition({ x: 10, y: 20 }, "away");
  assert.equal(v.layer.children[0].attributes.transform, `translate(${position.x} ${position.y})`);
  v.chart.update({ ...changed, plays: [] });
  assert.equal(v.layer.children.length, 0);
  assert.equal(v.note.textContent, "No shot locations yet");
});

test("shot markers expose safe text details on touch/keyboard with filled makes and hollow misses", () => {
  const v = fixture();
  const g = game();
  g.plays[0].text = "Shooter makes <img src=x> layup";
  v.chart.update(g);
  const [made, missed] = v.layer.children;
  assert.equal(made.children.at(-1).attributes.fill, away.color);
  assert.equal(missed.children.at(-1).attributes.fill, "none");
  assert.equal(made.attributes.tabindex, "0");
  assert.equal(made.attributes.role, "button");
  v.layer.click(made);
  assert.equal(v.detail.hidden, false);
  assert.match(v.detail.textContent, /Made.*<img src=x>/);
  assert.equal(v.detail.children.length, 0, "provider text is never parsed as HTML");
  assert.equal(made.attributes["aria-pressed"], "true");
  v.detail.click();
  assert.equal(v.detail.hidden, true);
  let prevented = false;
  v.layer.listeners.keydown({ target: missed, key: "Enter", preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.match(v.detail.textContent, /Missed/);
  v.layer.listeners.keydown({ target: missed, key: "Escape" });
  assert.equal(v.detail.hidden, true);
});

test("college chart controls identify the league, halves/quarters/overtime and estimated markers accessibly", () => {
  const v = fixture();
  for (const [league, label, period, periodLabel] of [
    ["mens-college-basketball", "NCAAM", 1, "H1"],
    ["mens-college-basketball", "NCAAM", 3, "OT1"],
    ["womens-college-basketball", "NCAAW", 1, "Q1"],
    ["womens-college-basketball", "NCAAW", 5, "OT1"],
  ]) {
    const g = { ...game(), league, plays: [play("estimate", { period,
      text: "Shooter misses 24-foot three point jumper",
      shot: { made: false, pointsAttempted: 3, coordinate: null, distanceFeet: 24 } })] };
    v.chart.update(g);
    assert.equal(v.toggle.hidden, false);
    assert.match(v.svg.attributes["aria-label"], new RegExp(`${label} shot chart`));
    const marker = v.layer.children[0];
    assert.equal(marker.attributes["data-estimated"], "true");
    assert.match(marker.attributes["aria-label"], new RegExp(`${periodLabel}.*Estimated location \\(24 ft; angle randomized\\)`));
    assert.equal(marker.children.at(-2).attributes["stroke-dasharray"], "3 2");
    assert.equal(marker.children.at(-1).attributes.fill, "none", "estimated misses remain hollow");
    assert.match(v.legend.children.at(-1).textContent, /Estimated/);
    assert.match(v.note.textContent, /estimated location/);
    v.layer.click(marker);
    assert.match(v.detail.textContent, /Estimated location/);
    const polledMarker = marker;
    v.chart.update(structuredClone(g));
    assert.equal(v.layer.children[0], polledMarker, "stable estimates preserve focus on polling");
    g.plays[0].shot.coordinate = { x: 23, y: 4 };
    g.plays[0].shot.made = true;
    v.chart.update(g);
    assert.equal(v.layer.children[0].attributes["data-estimated"], "false");
    assert.equal(v.layer.children[0].children.at(-2).attributes["stroke-dasharray"], "none");
    assert.equal(v.layer.children[0].children.at(-1).attributes.fill, away.color);
    assert.equal(v.note.hidden, true, "reported coordinates remove the estimated note");
    assert.doesNotMatch(v.detail.textContent, /Estimated/);
    v.toggle.click();
    assert.equal(v.toggle.textContent, "All shots");
    v.toggle.click();
  }
});

test("chart controls clear for pregame, other leagues and game loss", () => {
  const v = fixture();
  v.chart.update(game());
  assert.equal(v.layer.children.length, 2);
  v.toggle.click();
  v.chart.update({ ...game(), state: "scheduled" });
  v.chart.update(game());
  assert.equal(v.toggle.textContent, "All shots", "the same game's state changes retain Live mode");
  for (const change of [{ state: "scheduled" }, { league: "nfl", sport: "football" }, { league: "wnba" }, null]) {
    v.chart.update(change ? { ...game(), ...change } : null);
    assert.equal(v.toggle.hidden, true);
    assert.equal(v.legend.hidden, true);
    assert.equal(v.detail.hidden, true);
    assert.equal(v.note.hidden, true);
    assert.equal(v.layer.children.length, 0);
  }
  v.chart.update(game());
  assert.equal(v.toggle.textContent, "Live", "reopening after game loss starts with all shots");
  v.chart.update({ ...game(), state: "final" });
  assert.equal(v.toggle.hidden, false);
});

test("shot chart is wired into court updates with the existing button style and static route", async () => {
  const [app, html, css, server] = await Promise.all(["public/app.js", "public/index.html", "public/styles.css", "server.js"]
    .map((file) => readFile(new URL(`../${file}`, import.meta.url), "utf8")));
  assert.match(app, /function updateField\(game\)\s*\{\s*basketballShotChart\.update\(game\)/);
  assert.match(app, /basketballShotChart\.update\(null\)/);
  assert.match(html, /id="court-shot-toggle" class="scores-link court-shot-toggle"[^>]*aria-controls="court-shot-chart"/);
  assert.match(css, /\.court-shot-toggle\s*\{[^}]*position: absolute;[^}]*top: 12px;[^}]*right: 10px;/);
  assert.match(server, /"basketball-shot-chart\.js"/);
});
