import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { CELEBRATION_TEAMS, touchdownCelebration, renderTouchdownCelebration, celebrationPreview } from "../public/touchdown-celebrations.js";
import { createHighlightTracker, highlightDetail, highlightDuration, HIGHLIGHT_LABELS } from "../public/highlights.js";

const source = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const css = await readFile(new URL("../public/touchdown-celebrations.css", import.meta.url), "utf8");
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");

for (const profile of CELEBRATION_TEAMS) {
  test(`${profile.location} touchdowns celebrate the scorer on either side, not just the favorite`, () => {
    const { spotlight: game, event } = celebrationPreview(profile.key);
    assert.equal(touchdownCelebration(event, game), profile);
    assert.equal(touchdownCelebration(event, { ...game, selectedTeam: game.opponent, opponent: game.selectedTeam }), profile);
    assert.equal(touchdownCelebration({ ...event, teamId: Number(profile.id) }, game), profile);
    assert.equal(touchdownCelebration({ ...event, teamId: game.opponent.id }, game), null);
  });
}

test("IDs are league-scoped and names/abbreviations never accidentally match another team", () => {
  for (const profile of CELEBRATION_TEAMS) {
    const { spotlight: game, event } = celebrationPreview(profile.key);
    assert.equal(touchdownCelebration(event, { ...game, league: profile.league === "nfl" ? "college-football" : "nfl" }), null);
    assert.equal(touchdownCelebration({ ...event, teamId: "unknown" }, { ...game, selectedTeam: { ...game.selectedTeam, id: "unknown" } }), null);
  }
  const detroit = { league: "nfl", selectedTeam: { id: "8", location: "Detroit", abbreviation: "DET" } };
  assert.equal(touchdownCelebration({ kind: "touchdown", teamId: "8" }, detroit), null);
});

test("missing attribution, non-touchdown scores and other big plays keep the standard takeover", () => {
  const { spotlight: game } = celebrationPreview("texas");
  for (const kind of Object.keys(HIGHLIGHT_LABELS).filter((kind) => kind !== "touchdown")) {
    assert.equal(touchdownCelebration({ kind, teamId: "251" }, game), null, kind);
  }
  for (const teamId of [null, undefined, "missing"]) assert.equal(touchdownCelebration({ kind: "touchdown", teamId }, game), null);
  assert.equal(touchdownCelebration(null, null), null);
  assert.equal(touchdownCelebration({ kind: "touchdown", teamId: "251" }, null), null);
});

function view() {
  const nodes = new Map();
  const node = (selector) => {
    if (!nodes.has(selector)) {
      const classes = new Set();
      const attributes = new Map();
      nodes.set(selector, {
        hidden: false, textContent: "", innerHTML: "", dataset: {}, listeners: {},
        addEventListener(name, callback) { this.listeners[name] = callback; },
        style: { setProperty(key, value) { this[key] = value; } },
        classList: { add: (...names) => names.forEach((name) => classes.add(name)),
          remove: (...names) => names.forEach((name) => classes.delete(name)), contains: (name) => classes.has(name) },
        setAttribute: (name, value) => attributes.set(name, value),
        removeAttribute: (name) => attributes.delete(name),
        getAttribute: (name) => attributes.get(name),
        querySelector: node,
        replaceChildren() { this.innerHTML = ""; this.textContent = ""; },
      });
    }
    return nodes.get(selector);
  };
  return { node, overlay: node("#highlight"), slot: node(".touchdown-celebration") };
}

test("bundled art and chant replace cleanly across teams, generic touchdowns and other events", () => {
  const { node, overlay, slot } = view();
  for (const profile of CELEBRATION_TEAMS) {
    const { spotlight, event } = celebrationPreview(profile.key);
    renderTouchdownCelebration(overlay, event, spotlight);
    assert.equal(overlay.dataset.celebration, profile.key);
    assert.equal(slot.hidden, false);
    assert.equal(slot.getAttribute("aria-label"), profile.description);
    assert.match(slot.innerHTML, /<svg viewBox="[\d ]+" aria-hidden="true">/);
    assert.equal(node("figcaption").textContent, profile.chant);
    assert.doesNotMatch(slot.innerHTML, /https?:|<image|<script|onload=/);
  }
  for (const event of [{ kind: "touchdown", teamId: "sample-opponent" }, { kind: "field-goal", teamId: "6" }]) {
    renderTouchdownCelebration(overlay, event, celebrationPreview("dallas").spotlight);
    assert.equal(slot.hidden, true);
    assert.equal(slot.innerHTML, "");
    assert.equal(slot.getAttribute("aria-label"), undefined);
    assert.equal(overlay.dataset.celebration, undefined);
  }
});

test("feed markup cannot be interpolated into the illustrations or chants", () => {
  const { overlay, slot } = view();
  const { spotlight, event } = celebrationPreview("texas");
  spotlight.selectedTeam.location = '<script>alert("team")</script>';
  event.detail = '<image onload="alert(1)"/>';
  renderTouchdownCelebration(overlay, event, spotlight);
  assert.doesNotMatch(slot.innerHTML, /alert|script|onload/);
});

test("Bevo's horns share one outline mirrored exactly about his face", () => {
  const { overlay, slot } = view();
  const { spotlight, event } = celebrationPreview("texas");
  renderTouchdownCelebration(overlay, event, spotlight);
  const left = slot.innerHTML.match(/class="bevo-horn--left" d="([^"]+)"/)?.[1];
  const right = slot.innerHTML.match(/class="bevo-horn--right" d="([^"]+)" transform="([^"]+)"/);
  assert.ok(left);
  assert.equal(right?.[1], left, "independently drawn horns must not drift in size or curvature");
  assert.equal(right?.[2], "translate(660 0) scale(-1 1)");
  const nod = css.match(/@keyframes bevo-nod \{([\s\S]*?)\n\}/)?.[1];
  assert.ok(nod);
  assert.doesNotMatch(nod, /rotate|skew/, "the nod must not tilt the symmetric horns sideways");
});

test("both mascots have four separately articulated legs, including opposite-phase far legs", () => {
  for (const [key, prefix] of [["texas", "bevo"], ["arkansas", "hog"]]) {
    const { overlay, slot } = view();
    const { spotlight, event } = celebrationPreview(key);
    renderTouchdownCelebration(overlay, event, spotlight);
    const legs = [...slot.innerHTML.matchAll(new RegExp(`class="${prefix}-leg( is-far)?"`, "g"))];
    assert.equal(legs.length, 4, `${key}: four legs, not a single skewed pair`);
    assert.equal(legs.filter((leg) => leg[1]).length, 2);
    assert.match(css, new RegExp(`\\.${prefix}-leg\\.is-far \\{ animation-name: ${prefix}-stride-far; \\}`));
  }
});

test("the kettle surrounds the player in depth order and the landing keeps the airborne horizontal position", () => {
  const { overlay, slot } = view();
  const { spotlight, event } = celebrationPreview("dallas");
  renderTouchdownCelebration(overlay, event, spotlight);
  assert.ok(slot.innerHTML.indexOf('class="kettle-back"') < slot.innerHTML.indexOf('class="zeke-jump"'));
  assert.ok(slot.innerHTML.indexOf('class="zeke-jump"') < slot.innerHTML.indexOf('class="kettle-front"'));
  assert.equal([...slot.innerHTML.matchAll(/class="zeke-shoe"/g)].length, 2);
  assert.equal([...slot.innerHTML.matchAll(/class="zeke-calf zeke-calf--(?:left|right)"/g)].length, 2,
    "knees must articulate separately so the airborne pose tucks instead of doing a split");
  const jump = css.match(/@keyframes kettle-jump \{([\s\S]*?)\n\}/)?.[1];
  const frames = [...jump.matchAll(/(\d+)% \{ transform: translate\((\d+)px, (\d+)px\)/g)]
    .map(([, percent, x, y]) => ({ percent: Number(percent), x: Number(x), y: Number(y) }));
  const centered = frames.find((frame) => frame.percent === 60);
  assert.deepEqual(centered, { percent: 60, x: 430, y: 190 });
  assert.ok(centered.y < 205, "feet must clear the top of the rim before the drop");
  for (const frame of frames.filter((frame) => frame.percent >= 60)) {
    assert.equal(frame.x, 430, `the ${frame.percent}% landing frame must not move through a sidewall`);
  }
  assert.match(css, /\.zeke-jump \{ transform: translate\(430px, 290px\); \}/,
    "reduced motion starts inside the kettle, not at the player coordinate origin");
  assert.match(css, /\[data-celebration="dallas"\] \.touchdown-celebration svg \{ height: 184px; \}/,
    "the two-line Cowboys chant needs reserved vertical room");
});

test("previews are deterministic synthetic matchups and do not need an ESPN request", () => {
  for (const profile of CELEBRATION_TEAMS) {
    const preview = celebrationPreview(profile.key);
    assert.equal(preview.spotlight.id, `celebration-${profile.key}`);
    assert.equal(preview.event.teamId, profile.id);
    assert.equal(preview.spotlight.selectedTeam.score, 20);
    assert.equal(preview.spotlight.opponent.score, 17);
    assert.deepEqual(preview.spotlight.drives, []);
    preview.team.score = 99;
    assert.equal(celebrationPreview(profile.key).team.score, 20);
  }
  assert.equal(celebrationPreview("not-a-team").team.key, "texas");
  assert.match(html, /id="celebration-team" aria-label="Celebration team"/);
  assert.match(source, /demo === "celebrations"[\s\S]*?startCelebrationDemo\(\)/);
  const demo = source.slice(source.indexOf("function startCelebrationDemo()"), source.indexOf("const demo = new URLSearchParams"));
  assert.doesNotMatch(demo, /fetch\(|refreshScoreboard|polling/);
});

function highlightView() {
  const result = view();
  const timers = new Map();
  let nextTimer = 0;
  const start = source.indexOf("function hideHighlight()");
  const end = source.indexOf("\nconst elements =", start);
  const functions = runInNewContext(`let activeHighlight = null, highlightTimer, previewPending = null;
    ${source.slice(start, end)}; ({ showHighlight, updateHighlights, hideHighlight })`, {
    document: { querySelector: result.node },
    setTimeout: (callback, duration) => { timers.set(++nextTimer, { callback, duration }); return nextTimer; },
    clearTimeout: (id) => timers.delete(id),
    setTeamLogo: () => {}, renderTouchdownCelebration,
    highlightDetail, highlightDuration, HIGHLIGHT_LABELS, highlightTracker: createHighlightTracker(),
    basketballShot: { stop() {}, start() {} }, basketballShotGeometry: {},
  });
  return { ...result, ...functions, timers };
}

test("live score amendments keep the same illustration and timer; replacement events remove team art", () => {
  const v = highlightView();
  const { spotlight: game, event } = celebrationPreview("dallas");
  const liveEvent = { ...event, id: "td", sequence: 2 };
  game.highlights = [liveEvent];
  game.latestPlaySequence = 2;
  v.showHighlight(liveEvent, game);
  const originalArt = v.slot.innerHTML;
  assert.equal(v.node("#highlight-detail").textContent, "DAL 20-17 OPP");
  assert.equal([...v.timers.values()][0].duration, 180_000);
  game.selectedTeam.score = 21;
  v.updateHighlights({ spotlight: game });
  assert.equal(v.slot.innerHTML, originalArt);
  assert.equal(v.node("#highlight-detail").textContent, "DAL 21-17 OPP");
  assert.deepEqual([...v.timers.keys()], [1], "a score amendment must not restart the timer or animation");
  v.showHighlight({ kind: "field-goal", teamId: "6" }, game);
  assert.equal(v.overlay.dataset.kind, "field-goal");
  assert.equal(v.overlay.dataset.celebration, undefined);
  assert.equal(v.slot.hidden, true);
  assert.equal(v.slot.innerHTML, "");
  assert.equal(v.timers.size, 1);
  v.hideHighlight();
  assert.equal(v.overlay.hidden, true);
  assert.equal(v.timers.size, 0);
});

test("corrections, stale feeds and game changes still dismiss an active celebration", () => {
  for (const change of [
    (game) => ({ spotlight: { ...game, highlights: [] } }),
    (game) => ({ spotlight: game, stale: true }),
    (game) => ({ spotlight: game, gamecastUnavailable: true }),
    (game) => ({ spotlight: { ...game, id: "new-game" } }),
    (game) => ({ spotlight: { ...game, ball: { percent: 35 } } }),
  ]) {
    const v = highlightView();
    const { spotlight: game, event } = celebrationPreview("arkansas");
    game.highlights = [event];
    v.showHighlight(event, game);
    v.updateHighlights(change(game));
    assert.equal(v.overlay.hidden, true);
    assert.equal(v.timers.size, 0);
  }
});

test("clicking a celebration restores the normal panel, cancels its timer and does not replay the event", () => {
  const v = highlightView();
  const { spotlight: game, event } = celebrationPreview("dallas");
  const liveEvent = { ...event, id: "td", sequence: 2, occurredAt: new Date().toISOString() };
  game.highlights = [];
  game.latestPlaySequence = 1;
  v.updateHighlights({ spotlight: game });
  game.highlights = [liveEvent];
  game.latestPlaySequence = 2;
  v.updateHighlights({ spotlight: game });
  assert.equal(v.overlay.hidden, false);
  v.overlay.listeners.click();
  assert.equal(v.overlay.hidden, true);
  assert.equal(v.timers.size, 0);
  assert.equal(v.node(".score-panel").classList.contains("has-highlight"), false);
  assert.equal(v.node(".matchup").getAttribute("aria-hidden"), undefined);
  v.updateHighlights({ spotlight: game });
  assert.equal(v.overlay.hidden, true, "the same event stays dismissed on the next poll");
  v.showHighlight({ ...liveEvent, id: "next" }, game);
  assert.equal(v.overlay.hidden, false, "dismissing one event does not disable future celebrations");
  assert.match(html, /<button id="highlight-dismiss" class="scores-link highlight-dismiss" type="button" aria-label="Dismiss celebration and return to scoreboard">Dismiss<\/button>/);
});

test("right-side art reserves its own column and reduced motion leaves a still illustration", () => {
  assert.match(html, /<figure class="touchdown-celebration" hidden><\/figure>/);
  assert.match(html, /href="\/touchdown-celebrations.css"/);
  assert.match(css, /grid-template-columns: 140px minmax\(0, 1fr\) 480px/);
  assert.match(css, /\.touchdown-celebration \{[^}]*grid-column: 3;[^}]*grid-row: 1 \/ 4/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation: none !important/);
  assert.doesNotMatch(css, /\binfinite\b|setInterval/);
});
