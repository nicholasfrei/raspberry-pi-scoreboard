import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { ballPositionFallback } from "../public/ball-position.js";
import { kickoffCountdown } from "../public/game-timing.js";
import { basketballStatus } from "../public/basketball-status.js";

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
    document: { querySelector: node }, ballPositionFallback, kickoffCountdown, basketballStatus,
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
      ["live", sport === "basketball" ? "LIVE · AWAITING SCORE" : "Awaiting ball position"],
      ["final", "FINAL"],
      ["unknown", sport === "basketball" ? "Basketball court · play-by-play below" : "Ball position appears during play"],
    ]) assert.equal(render({ league, sport, state }), expected);
    if (sport === "football") {
      assert.equal(render({ league, sport, state: "live", period: 2, status: "Halftime" }), "Halftime · awaiting second-half kickoff");
      assert.equal(render({ league, sport, state: "live", fieldContext: { lastPlayType: "Timeout" } }), "TIMEOUT · awaiting ball position");
      assert.equal(render({ league, sport, state: "live", fieldContext: { lastPlayType: "Touchdown", scoring: true } }), "TOUCHDOWN · awaiting next play");
    }
  });
}

for (const [league] of leagues.filter(([, sport]) => sport === "basketball")) {
  test(`${league}: the score-panel strip renders live basketball context and gives FINAL precedence`, () => {
    const render = markerView();
    const game = { league, sport: "basketball", state: "live", homeAway: "home", period: 1, clock: "3:46",
      selectedTeam: { id: "home", abbreviation: "ALA", score: 17 }, opponent: { id: "away", abbreviation: "BAY", score: 28 },
      plays: [
        { period: 1, clock: "6:00", homeScore: 17, awayScore: 20 },
        ...[["5:40", 22], ["5:00", 24], ["4:20", 26], ["3:46", 28]].map(([clock, awayScore]) => ({
          period: 1, clock, homeScore: 17, awayScore, scoreValue: 2, eventCategory: "field-goal",
        })),
      ] };
    assert.equal(render(game), "BAY 8–0 RUN · LAST 2:14");
    assert.equal(render({ ...game, plays: [] }), "BAY LEADS BY 11");
    assert.equal(render({ ...game, status: "Halftime" }), "HALFTIME");
    assert.equal(render({ ...game, plays: [...game.plays, { period: 1, clock: "3:46",
      eventCategory: "timeout", teamId: "home" }] }), "ALA TIMEOUT");
    assert.equal(render({ ...game, state: "final", status: "Halftime" }), "FINAL");
  });
}
