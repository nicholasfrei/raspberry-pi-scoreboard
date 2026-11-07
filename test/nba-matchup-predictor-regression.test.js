import test from "node:test";
import assert from "node:assert/strict";
import { enrichGame } from "../src/gamecast.js";
import { normalizeGame } from "../src/scoreboard.js";
import { getScoreboard } from "../src/espn.js";
import { createGameBrowser } from "../src/game-browser.js";

// Predictor shape and percentages reported by ESPN's NBA summary for
// Washington at Atlanta (401909287), checked on 2026-11-06.
const predictor = {
  header: "Matchup Predictor",
  homeTeam: { id: "1", gameProjection: "71.3", teamChanceLoss: "28.7" },
  awayTeam: { id: "27", gameProjection: "28.7", teamChanceLoss: "71.3" },
};
const expectedHome = { selectedTeam: 71.3, opponent: 28.7, source: "ESPN Analytics" };

function event(id = "401909287", date = "2026-11-07T00:00Z") {
  return { id, date, season: { year: 2027 }, competitions: [{ date,
    status: { type: { state: "pre", name: "STATUS_SCHEDULED", detail: "Scheduled" } },
    competitors: [
      { homeAway: "home", team: { id: "1", displayName: "Atlanta Hawks", location: "Atlanta", name: "Hawks" } },
      { homeAway: "away", team: { id: "27", displayName: "Washington Wizards", location: "Washington", name: "Wizards" } },
    ],
  }] };
}

test("NBA enrichment retains ESPN's real pregame predictor for either selected team", () => {
  const header = event();
  for (const [teamId, expected] of [["1", expectedHome], ["27", {
    selectedTeam: 28.7, opponent: 71.3, source: "ESPN Analytics",
  }]]) {
    const game = normalizeGame(header, { teamId, league: "nba" });
    const enriched = enrichGame(game, { header, predictor });
    assert.equal(enriched.state, "scheduled");
    assert.deepEqual(enriched.matchupPredictor, expected);
  }
});

test("NBA pregame predictions stay unavailable without complete valid ESPN percentages", () => {
  const header = event();
  const game = normalizeGame(header, { teamId: "1", league: "nba" });
  for (const invalid of [undefined, null, {},
    { homeTeam: predictor.homeTeam },
    { ...predictor, awayTeam: { id: "99", gameProjection: "28.7" } },
    ...[null, "", " ", false, "NaN", -1, 101, 40].map((value) => ({
      ...predictor, homeTeam: { id: "1", gameProjection: value },
    })),
  ]) {
    const enriched = enrichGame(game, { header, predictor: invalid,
      // Real odds/records must not be repurposed into fabricated model output.
      pickcenter: [{ details: "ATL -7.5", homeTeamOdds: { favorite: true } }],
    });
    assert.equal(enriched.matchupPredictor, null);
  }
  assert.deepEqual(enrichGame(game, { header, predictor: {
    homeTeam: { id: "1", gameProjection: "0" },
    awayTeam: { id: "27", gameProjection: "100" },
  } }).matchupPredictor, { selectedTeam: 0, opponent: 100, source: "ESPN Analytics" });
});

test("NBA live probability uses ESPN's latest valid point, flips for away favorites, and never uses pregame odds", () => {
  const header = event();
  header.competitions[0].status.type.state = "in";
  for (const teamId of ["1", "27"]) {
    const game = normalizeGame(header, { teamId, league: "nba" });
    const summary = { header, predictor, winprobability: [
      { homeWinPercentage: 0.54 }, { homeWinPercentage: 0.045 },
      { homeWinPercentage: null }, { homeWinPercentage: "" }, { homeWinPercentage: false },
      { homeWinPercentage: 1.5 },
    ] };
    const result = enrichGame(game, summary);
    assert.equal(result.liveWinProbability.selectedTeam.toFixed(1), teamId === "1" ? "4.5" : "95.5");
    assert.equal(result.liveWinProbability.opponent.toFixed(1), teamId === "1" ? "95.5" : "4.5");
    assert.equal(enrichGame(game, { header, predictor }).liveWinProbability, null);
    assert.equal(enrichGame(game, { ...summary, winprobability: [{ homeWinPercentage: 0 }] })
      .liveWinProbability.selectedTeam, teamId === "1" ? 0 : 100);
    header.competitions[0].status.type.state = "post";
    assert.equal(enrichGame(game, summary).liveWinProbability, null);
    header.competitions[0].status.type.state = "in";
  }
});

test("NBA scheduled/countdown scoreboard and next matchup receive their own ESPN predictor", async () => {
  const first = event();
  const next = event("401909300", "2026-11-09T00:00Z");
  const nextPredictor = { homeTeam: { id: "1", gameProjection: "62" },
    awayTeam: { id: "27", gameProjection: "38" } };
  const result = await getScoreboard({
    config: { league: "nba", teamKey: "1", timeZone: "America/New_York" },
    now: new Date("2026-11-06T18:00:00Z"),
    fetchImpl: async (url) => {
      if (url.includes("/schedule?")) return { ok: true, json: async () => ({
        team: { id: "1" }, season: { year: 2027 }, events: [first, next],
      }) };
      if (url.includes(`summary?event=${first.id}`)) return { ok: true, json: async () => ({ header: first, predictor }) };
      if (url.includes(`summary?event=${next.id}`)) return { ok: true, json: async () => ({ header: next, predictor: nextPredictor }) };
      return { ok: false, status: 503 };
    },
  });
  assert.equal(result.spotlight.id, first.id);
  assert.equal(result.spotlight.state, "scheduled");
  assert.deepEqual(result.spotlight.matchupPredictor, expectedHome);
  assert.equal(result.nextGame.id, next.id);
  assert.deepEqual(result.nextGame.matchupPredictor, {
    selectedTeam: 62, opponent: 38, source: "ESPN Analytics",
  });
});

test("watching a scheduled NBA matchup exposes its ESPN predictor without a next game", async () => {
  const header = event();
  const browser = createGameBrowser({ fetchImpl: async (url) => {
    assert.match(url, /basketball\/nba\/summary\?event=401909287$/);
    return { ok: true, json: async () => ({ header, predictor }) };
  } });
  const result = await browser.watch("nba", header.id);
  assert.equal(result.nextGame, null);
  assert.deepEqual(result.spotlight.matchupPredictor, expectedHome);
});
