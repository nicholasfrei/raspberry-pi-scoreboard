import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { basketballShotGeometry, createBasketballShot } from "../public/basketball-shot.js";
import { createHighlightTracker, highlightDetail, highlightDuration, HIGHLIGHT_LABELS } from "../public/highlights.js";
import { enrichBasketballGame } from "../src/basketball.js";
import { normalizeGame } from "../src/scoreboard.js";

const source = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const madeShot = { made: true, pointsAttempted: 2, coordinate: { x: 23, y: 4 } };
const geometry = basketballShotGeometry({ teamId: "a", shot: madeShot }, game());

function fixture(preview = null) {
  const nodes = new Map();
  function node(selector) {
    if (!nodes.has(selector)) nodes.set(selector, {
      hidden: false, dataset: {}, style: { setProperty(name, value) { this[name] = value; } },
      classList: { add() {}, remove() {} }, setAttribute() {}, removeAttribute() {},
      querySelector: node, replaceChildren() {}, addEventListener() {},
    });
    return nodes.get(selector);
  }
  class SvgElement {
    constructor(ownerDocument) { this.ownerDocument = ownerDocument; this.children = []; }
    setAttribute() {}
    removeAttribute() {}
    appendChild(child) { child.parent = this; this.children.push(child); }
    remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
  }
  const doc = { createElementNS() { return new SvgElement(doc); } };
  const svg = new SvgElement(doc);
  const frames = new Map();
  const timers = new Map();
  const launched = [];
  let frameId = 0, timerId = 0, reduced = false, starts = 0;
  const realShot = createBasketballShot({ svg, requestFrame: (fn) => { frames.set(++frameId, fn); return frameId; },
    cancelFrame: (id) => frames.delete(id), prefersReducedMotion: () => reduced });
  const basketballShot = { start(options) { starts++; launched.push(options.geometry); return realShot.start(options); }, stop: realShot.stop };
  const begin = source.indexOf("function hideHighlight()");
  const end = source.indexOf("\nconst elements =", begin);
  const functions = runInNewContext(`let activeHighlight = null, highlightTimer, previewPending = ${JSON.stringify(preview)};
    ${source.slice(begin, end)}; ({ updateHighlights, showHighlight, hideHighlight })`, {
    document: { querySelector: node }, setTimeout: (fn, ms) => { timers.set(++timerId, { fn, ms }); return timerId; },
    clearTimeout: (id) => timers.delete(id), setTeamLogo() {}, renderTouchdownCelebration() {},
    highlightDetail, highlightDuration, HIGHLIGHT_LABELS, highlightTracker: createHighlightTracker(),
    basketballShot, basketballShotGeometry, basketballGoals: {},
  });
  return { ...functions, svg, frames, timers, node, launched, starts: () => starts, reduce: () => { reduced = true; } };
}

function game(overrides = {}) {
  return { id: "one", league: "nba", sport: "basketball", state: "live", homeAway: "away", latestPlayOrder: ["base"], highlights: [], plays: [],
    selectedTeam: { id: "a", location: "Away", abbreviation: "AWY", score: 2 },
    opponent: { id: "b", location: "Home", abbreviation: "HME", score: 0 }, ...overrides };
}
function withEvent(g, id, kind = "basketball-score") {
  return { ...g, latestPlayOrder: [...g.latestPlayOrder, id],
    highlights: [...g.highlights, { id, kind, teamId: "a" }],
    plays: [...g.plays, { id, eventCategory: kind === "basketball-three-pointer" ? "three-pointer" : "field-goal",
      teamId: "a", shot: structuredClone(madeShot), type: "Jump Shot", text: "Shooter makes jump shot" }] };
}
function liveShot() {
  const v = fixture();
  const baseline = game();
  v.updateHighlights({ spotlight: baseline });
  const scored = withEvent(baseline, "score");
  v.updateHighlights({ spotlight: scored });
  assert.equal(v.svg.children.length, 1);
  return { v, scored };
}

test("only new tracker events start shots; polls and score amendments do not replay them", () => {
  const { v, scored } = liveShot();
  const overlay = v.svg.children[0];
  assert.equal(v.starts(), 1);
  v.updateHighlights({ spotlight: scored });
  v.updateHighlights({ spotlight: { ...scored, selectedTeam: { ...scored.selectedTeam, score: 3 } } });
  assert.equal(v.starts(), 1);
  assert.equal(v.svg.children[0], overlay);
  const three = withEvent(scored, "three", "basketball-three-pointer");
  v.updateHighlights({ spotlight: three });
  assert.equal(v.starts(), 2);
  assert.equal(overlay.parent, null);
  assert.equal(v.svg.children.length, 1);
  assert.equal(v.frames.size, 1);
  v.updateHighlights({ spotlight: withEvent(three, "other", "sack") });
  assert.equal(v.starts(), 2);
  assert.equal(v.svg.children.length, 0);
  assert.equal(v.frames.size, 0);
});

test("all non-timeout basketball highlights clear after five seconds", () => {
  for (const kind of ["basketball-score", "basketball-three-pointer", "basketball-dunk", "basketball-free-throw",
    "basketball-free-throw-missed", "basketball-turnover"]) {
    const v = fixture();
    const baseline = game();
    v.updateHighlights({ spotlight: baseline });
    v.updateHighlights({ spotlight: withEvent(baseline, "score", kind) });
    const [timer] = v.timers.values();
    assert.equal(timer.ms, 5_000, kind);
    assert.equal(v.node("#highlight").style["--event-duration"], "5000ms");
    timer.fn();
    assert.equal(v.node("#highlight").hidden, true);
    assert.equal(v.svg.children.length, 0);
    assert.equal(v.frames.size, 0);
  }
});

test("timeouts last two minutes without restarting on polls, then expire", () => {
  const v = fixture();
  const baseline = game();
  v.updateHighlights({ spotlight: baseline });
  const timeout = withEvent(baseline, "timeout", "basketball-timeout");
  v.updateHighlights({ spotlight: timeout });
  const [timer] = v.timers.values();
  assert.equal(timer.ms, 120_000);
  assert.equal(v.node("#highlight").style["--event-duration"], "120000ms");
  assert.equal(v.node("#highlight-title").textContent, "TIMEOUT");
  assert.equal(v.starts(), 0);
  v.updateHighlights({ spotlight: timeout });
  assert.equal([...v.timers.values()][0], timer, "a poll must not extend the timeout");
  timer.fn();
  assert.equal(v.node("#highlight").hidden, true);
  v.updateHighlights({ spotlight: timeout });
  assert.equal(v.node("#highlight").hidden, true, "expired events must not replay");
});

test("any later play interrupts a timeout, even without another highlight", () => {
  for (const type of ["Substitution", "Defensive Rebound", "Personal Foul", "Jump Shot", "Start Period"]) {
    const v = fixture();
    const baseline = game();
    v.updateHighlights({ spotlight: baseline });
    const timeout = withEvent(baseline, "timeout", "basketball-timeout");
    v.updateHighlights({ spotlight: timeout });
    // A historical insertion before the timeout cannot interrupt it.
    v.updateHighlights({ spotlight: { ...timeout, latestPlayOrder: ["base", "backfill", "timeout"] } });
    assert.equal(v.node("#highlight").hidden, false);
    v.updateHighlights({ spotlight: { ...timeout, latestPlayOrder: [...timeout.latestPlayOrder, "next"],
      plays: [...timeout.plays, { id: "next", type }] } });
    assert.equal(v.node("#highlight").hidden, true, type);
    assert.equal(v.timers.size, 0);
    assert.equal(v.starts(), 0);
  }
});

test("a new event replaces the timeout with its own duration", () => {
  for (const kind of ["basketball-dunk", "basketball-free-throw", "basketball-turnover", "basketball-timeout"]) {
    const v = fixture();
    const baseline = game();
    v.updateHighlights({ spotlight: baseline });
    const timeout = withEvent(baseline, "timeout", "basketball-timeout");
    v.updateHighlights({ spotlight: timeout });
    v.updateHighlights({ spotlight: withEvent(timeout, "next", kind) });
    assert.equal(v.node("#highlight").dataset.kind, kind);
    assert.equal(v.timers.size, 1);
    assert.equal([...v.timers.values()][0].ms, kind === "basketball-timeout" ? 120_000 : 5_000);
  }
});

test("a timeout followed by any play in the same poll never starts", () => {
  const v = fixture();
  const baseline = game();
  v.updateHighlights({ spotlight: baseline });
  const timeout = withEvent(baseline, "timeout", "basketball-timeout");
  v.updateHighlights({ spotlight: { ...timeout, latestPlayOrder: [...timeout.latestPlayOrder, "next"] } });
  assert.equal(v.timers.size, 0);
  assert.equal(v.starts(), 0);
});

test("timeout cleanup handles loss of the displayed game", () => {
  const v = fixture();
  const baseline = game();
  v.updateHighlights({ spotlight: baseline });
  v.updateHighlights({ spotlight: withEvent(baseline, "timeout", "basketball-timeout") });
  v.updateHighlights({ spotlight: null });
  assert.equal(v.node("#highlight").hidden, true);
  assert.equal(v.timers.size, 0);
});

test("stale, unavailable, feed loss, correction, final, game and league switches clean up without replay", () => {
  for (const change of [
    (g) => ({ spotlight: g, stale: true }),
    (g) => ({ spotlight: g, gamecastUnavailable: true }),
    () => ({ spotlight: null }),
    (g) => ({ spotlight: { ...g, latestPlayOrder: null } }),
    (g) => ({ spotlight: { ...g, highlights: [] } }),
    (g) => ({ spotlight: { ...g, state: "final" } }),
    (g) => ({ spotlight: { ...g, id: "two" } }),
    (g) => ({ spotlight: { ...g, league: "mens-college-basketball" } }),
  ]) {
    const { v, scored } = liveShot();
    v.updateHighlights(change(scored));
    assert.equal(v.svg.children.length, 0);
    assert.equal(v.frames.size, 0);
    assert.equal(v.starts(), 1);
  }
  const { v, scored } = liveShot();
  v.updateHighlights({ spotlight: scored, stale: true });
  v.updateHighlights({ spotlight: scored }); // reconnect establishes a baseline
  assert.equal(v.starts(), 1);
  v.hideHighlight(); // same cleanup path as a fetch error
  assert.equal(v.frames.size, 0);
});

test("preview is once-only, restricted to basketball and cancelled on feed or game changes", () => {
  const v = fixture("basketball-score");
  const scheduled = withEvent(game({ state: "scheduled" }), "recorded-score");
  v.updateHighlights({ spotlight: scheduled });
  assert.equal(v.starts(), 1);
  assert.equal(v.svg.children.length, 1);
  v.updateHighlights({ spotlight: { ...scheduled, id: "other" } });
  assert.equal(v.svg.children.length, 0);
  assert.equal(v.starts(), 1);
  const football = fixture("basketball-score");
  football.updateHighlights({ spotlight: game({ league: "nfl", sport: "football" }) });
  assert.equal(football.starts(), 0);
  const stale = fixture("basketball-score");
  stale.updateHighlights({ spotlight: game(), stale: true });
  assert.equal(stale.starts(), 0);
  const unlocated = fixture("basketball-score");
  unlocated.updateHighlights({ spotlight: game() });
  assert.equal(unlocated.starts(), 0, "a preview cannot invent a launch point");
});

test("stale score snapshots do not animate a normalized timeout highlight", () => {
  const event = { id: "stale", name: "Away at Home", competitions: [{
    status: { period: 1, displayClock: "5:00", type: { state: "in", detail: "1st Quarter" } },
    competitors: [
      { homeAway: "home", score: "12", team: { id: "h", displayName: "Home", location: "Home", abbreviation: "HME" } },
      { homeAway: "away", score: "8", team: { id: "a", displayName: "Away", location: "Away", abbreviation: "AWY" } },
    ],
  }] };
  const scheduled = normalizeGame(event, { teamId: "a", league: "nba" });
  const play = (id, sequenceNumber, type, text, homeScore) => ({ id, sequenceNumber, type: { text }, text,
    homeScore, awayScore: 8, period: { number: 1 } });
  const preceding = [play("made", 1, "Jump Shot", "Player makes jump shot", 12),
    play("rebound", 2, "Defensive Rebound", "Defensive rebound", 10)];
  const normalized = (plays) => enrichBasketballGame(scheduled, { header: event, plays });
  const baseline = normalized(preceding);
  const corrected = normalized([...preceding, play("timeout", 3, "Timeout", "Home timeout", 12)]);
  assert.equal(corrected.plays.at(-1).scoring, true, "the existing score-delta inference is unchanged");
  assert.ok(corrected.highlights.some((item) => item.id === "timeout"));
  assert.equal(corrected.highlights.at(-1).kind, "basketball-timeout", "a score correction is not a basket");
  const v = fixture();
  v.updateHighlights({ spotlight: baseline });
  v.updateHighlights({ spotlight: corrected });
  assert.equal(v.starts(), 0);
  assert.equal(v.svg.children.length, 0);
});

test("court shots require matching shot evidence, including in batched updates", () => {
  for (const [category, type, text, kind, scoreValue] of [
    ["field-goal", "JumpShot", "Shooter makes jump shot", "basketball-score"],
    ["three-pointer", "Jump Shot", "Made 3-pt Jump Shot", "basketball-three-pointer"],
    ["dunk", "Running Alley Oop Dunk Shot", "Shooter makes dunk", "basketball-dunk"],
    ["free-throw", "Free Throw - Technical", "Shooter makes technical free throw", "basketball-free-throw"],
    ["free-throw", "MadeFreeThrow", "Shooter makes free throw", "basketball-score"],
    // Normalization can classify a shot as a foul because of incidental text.
    ["foul", "LayUpShot", "Shooter makes layup, shooting foul on defender", "basketball-score"],
    ["field-goal", "LayUpShot", "Shooter makes layup after offensive rebound", "basketball-score"],
    ["field-goal", "Jump Shot", "Shooter jump shot", "basketball-score", 2],
    ["three-pointer", "JumpShot", "Shooter 3-point jumper", "basketball-three-pointer", 3],
    ["free-throw", "Free Throw", "Shooter free throw", "basketball-score", 1],
  ]) {
    const v = fixture();
    const baseline = game();
    v.updateHighlights({ spotlight: baseline });
    const scored = withEvent(baseline, "score", kind);
    scored.plays = [{ id: "score", teamId: "a", shot: madeShot, eventCategory: category, type, text, scoreValue },
      { id: "later", eventCategory: "rebound", type: "Rebound", text: "Rebound" }];
    scored.latestPlayOrder.push("later");
    v.updateHighlights({ spotlight: scored });
    assert.equal(v.starts(), 1, `${category} should animate even if followed by another play`);
  }
  for (const play of [
    { eventCategory: "play", type: "Timeout", text: "Timeout" },
    { eventCategory: "rebound", type: "Defensive Rebound", text: "Rebound" },
    { eventCategory: "foul", type: "Shooting Foul", text: "Shooting foul" },
    { eventCategory: "three-pointer", type: "JumpShot", text: "Shooter misses three point jumper" },
    { eventCategory: "free-throw", type: "Free Throw", text: "Shooter missed free throw" },
    { eventCategory: "free-throw", type: "MissedFreeThrow", text: null },
    { eventCategory: "three-pointer", type: "Timeout", text: "Timeout" },
    { eventCategory: "three-pointer", type: "Timeout", text: "Timeout", scoreValue: 3 },
    { eventCategory: "three-pointer", type: "DefensiveRebound", text: "Defensive rebound", scoreValue: 3 },
    { eventCategory: "foul", type: "Shooting Foul", text: "Shooting foul on shot", scoreValue: 2 },
    { eventCategory: "three-pointer", type: "Jump Shot", text: "Shooter misses 3-point shot", scoreValue: 3 },
    { eventCategory: "three-pointer", type: null, text: "Timeout", scoreValue: 3 },
    { eventCategory: "three-pointer", type: null, text: "Player defensive rebound on three-point shot", scoreValue: 3 },
    { eventCategory: "three-pointer", type: null, text: "Unknown play", scoreValue: 3 },
    { eventCategory: "field-goal", type: "Jump Shot", text: "Shooter did not make shot" },
    { eventCategory: "field-goal", type: "Jump Shot", text: "Shot attempt" },
    { eventCategory: null, type: null, text: null },
    null,
  ]) {
    const v = fixture();
    const baseline = game();
    v.updateHighlights({ spotlight: baseline });
    const scored = withEvent(baseline, "score");
    scored.plays = play ? [{ id: "score", ...play }] : [];
    v.updateHighlights({ spotlight: scored });
    assert.equal(v.starts(), 0, JSON.stringify(play));
  }
  for (const plays of [
    [{ id: "different", eventCategory: "field-goal", text: "Shooter makes jump shot" }],
    [{ id: "score", eventCategory: "field-goal", text: "Shooter makes jump shot" },
      { id: "score", eventCategory: "field-goal", text: "Shooter makes jump shot" }],
  ]) {
    const v = fixture();
    const baseline = game();
    v.updateHighlights({ spotlight: baseline });
    v.updateHighlights({ spotlight: { ...withEvent(baseline, "score"), plays } });
    assert.equal(v.starts(), 0, "missing or ambiguous matching IDs cannot prove a shot");
  }
});

test("reduced motion and highlight dismissal remove pending animation; geometry matches the actual hoop", () => {
  const reduced = fixture();
  reduced.reduce();
  const baseline = game();
  reduced.updateHighlights({ spotlight: baseline });
  reduced.updateHighlights({ spotlight: withEvent(baseline, "score") });
  assert.equal(reduced.starts(), 1);
  assert.equal(reduced.frames.size, 0);
  assert.equal(reduced.svg.children.length, 0);
  const { v } = liveShot();
  v.hideHighlight();
  assert.equal(v.frames.size, 0);
  assert.equal(v.svg.children.length, 0);
  assert.match(source, /if \(reducedMotion\.matches\) basketballShot\.stop\(\)/);
  assert.equal(geometry.rim.x, 152.64);
  assert.equal(geometry.rim.y, 220);
  assert.equal(geometry.rimWidth, 12.48);
  assert.ok(Math.abs(geometry.ballRadius * 2 / geometry.rimWidth - 29.5 / (Math.PI * 18)) < 1e-12);
  assert.ok(Math.abs(geometry.ballRadius - 3.255) < 0.001);
  const markingsStroke = Number(html.match(/<g fill="none" stroke="#fff1d3" stroke-width="([\d.]+)"/)[1]);
  const rimRadius = Number(html.match(/<circle cx="152\.64" cy="220" r="([\d.]+)"/)[1]);
  const paintedOpening = rimRadius * 2 - markingsStroke;
  assert.ok(Math.abs(paintedOpening / 8.32 * 12 - 18) < 0.001);
  assert.ok(Math.abs(paintedOpening - geometry.rimWidth) < 0.001);
  assert.match(source, /createBasketballGoal\(\{ svg: document\.querySelector\("\.basketball-court"\), geometry \}\)/);
  assert.match(source, /basketballShot\.start\(\{ geometry, goal: basketballGoals\[geometry\.side\] \}\)/);
  assert.match(source, /catch \{[\s\S]*?hideHighlight\(\);[\s\S]*?highlightTracker\.observe\(null\)/);
});

test("made-score highlights without real locations or with a missed result do not launch a basketball", () => {
  for (const shot of [null, { ...madeShot, coordinate: null }, { ...madeShot, made: false },
    { ...madeShot, coordinate: { x: 25, y: 91 } }]) {
    const v = fixture();
    const baseline = game();
    v.updateHighlights({ spotlight: baseline });
    const scored = withEvent(baseline, "score");
    scored.plays[0].shot = shot;
    v.updateHighlights({ spotlight: scored });
    assert.equal(v.starts(), 0);
    assert.equal(v.node("#highlight").hidden, false, "the score banner is independent of location availability");
  }
});

test("batched scoring animations use the event's exact location, not another shot or the favorite's basket", () => {
  for (const teamId of ["a", "b"]) {
    const v = fixture();
    const baseline = game();
    v.updateHighlights({ spotlight: baseline });
    const scored = withEvent(baseline, "score");
    scored.highlights[0].teamId = teamId;
    const play = scored.plays[0];
    play.teamId = teamId;
    play.shot.coordinate = { x: 8, y: 27 };
    scored.plays.push({ id: "later-miss", teamId, shot: { ...madeShot, made: false, coordinate: { x: 40, y: 16 } } });
    scored.latestPlayOrder.push("later-miss");
    v.updateHighlights({ spotlight: scored });
    assert.equal(v.starts(), 1);
    assert.deepEqual(v.launched[0], basketballShotGeometry(play, scored));
    assert.equal(v.launched[0].side, teamId === "a" ? "away" : "home");
  }
});
