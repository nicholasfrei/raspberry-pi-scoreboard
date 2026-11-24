import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { ballPositionFallback } from "../public/ball-position.js";
import { kickoffCountdown } from "../public/game-timing.js";

const source = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const start = source.indexOf("function updateBallMarkers(game) {");
const markerSource = source.slice(start, source.indexOf("\nfunction updateFootballMarker(", start));
const leagues = [
  ["nfl", "football"],
  ["college-football", "football"],
  ["nba", "basketball"],
  ["mens-college-basketball", "basketball"],
  ["womens-college-basketball", "basketball"],
];

function markerView() {
  const nodes = new Map();
  const node = (selector) => {
    if (!nodes.has(selector)) nodes.set(selector, {
      textContent: "", style: {}, classList: { toggle() {} },
      setAttribute() {}, removeAttribute() {},
    });
    return nodes.get(selector);
  };
  const updateBallMarkers = runInNewContext(`${markerSource}; updateBallMarkers`, {
    document: { querySelector: node }, ballPositionFallback, kickoffCountdown,
    logoCandidates: () => [],
  });
  return (game) => {
    updateBallMarkers({
      homeAway: "home", selectedTeam: { id: "home", abbreviation: "HOME" },
      opponent: { id: "away", abbreviation: "AWAY" }, ball: null, ...game,
    });
    return node("#ball-detail").textContent;
  };
}

for (const [league, sport] of leagues) {
  test(`issue 5: ${league} scheduled field/court copy is exactly Countdown`, () => {
    const render = markerView();
    for (const hours of [-1, 1, 48]) {
      const game = { league, sport, state: "scheduled", kickoffAt: new Date(Date.now() + hours * 3_600_000).toISOString() };
      assert.equal(render(game), "Countdown");
      assert.equal(ballPositionFallback(game), "Countdown");
    }
    assert.equal(render({ league, sport, state: "scheduled", timeTbd: true }), "Countdown");
  });

  test(`issue 5: ${league} live/final/unknown copy never becomes Countdown`, () => {
    const render = markerView();
    for (const [state, expected] of [
      ["live", sport === "basketball" ? "Game in progress" : "Awaiting ball position"],
      ["final", sport === "basketball" ? "Basketball court · play-by-play below" : "FINAL"],
      ["unknown", sport === "basketball" ? "Basketball court · play-by-play below" : "Ball position appears during play"],
    ]) assert.equal(render({ league, sport, state }), expected);
    if (sport === "football") {
      assert.equal(render({ league, sport, state: "live", period: 2, status: "Halftime" }), "Halftime · awaiting second-half kickoff");
      assert.equal(render({ league, sport, state: "live", fieldContext: { lastPlayType: "Timeout" } }), "TIMEOUT · awaiting ball position");
      assert.equal(render({ league, sport, state: "live", fieldContext: { lastPlayType: "Touchdown", scoring: true } }), "TOUCHDOWN · awaiting next play");
    }
  });
}
