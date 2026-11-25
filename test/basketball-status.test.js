import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { basketballStatus } from "../public/basketball-status.js";
import { createReplayFrames, REPLAY_GAMES } from "../src/replay.js";

const leagues = ["nba", "mens-college-basketball", "womens-college-basketball"];
function game(options = {}) {
  return {
    sport: "basketball", league: "nba", state: "live", period: 1, clock: "3:46", status: "1st Quarter",
    homeAway: "home", selectedTeam: { id: "home", abbreviation: "ALA", score: 17 },
    opponent: { id: "away", abbreviation: "BAY", score: 28 }, plays: [], ...options,
  };
}

function play(awayScore, homeScore, clock, options = {}) {
  return { period: 1, awayScore, homeScore, clock, eventCategory: "field-goal", scoreValue: 2,
    type: "Jump Shot", text: "Shooter makes jumper", ...options };
}

function runGame(options = {}) {
  return game({ plays: [
    play(20, 17, "6:00", { eventCategory: "rebound" }),
    play(22, 17, "5:40"),
    play(25, 17, "4:55", { scoreValue: 3, eventCategory: "three-pointer" }),
    play(26, 17, "4:20", { scoreValue: 1, eventCategory: "free-throw" }),
    play(28, 17, "3:46"),
  ], ...options });
}

for (const league of leagues) {
  test(`${league}: context bar preserves pregame/final and shows lead/tie without play history`, () => {
    assert.equal(basketballStatus(game({ league, state: "scheduled" })), "Countdown");
    assert.equal(basketballStatus(runGame({ league, state: "final", status: "Halftime" })), "FINAL");
    assert.equal(basketballStatus(game({ league, state: "unknown" })), "Basketball court · play-by-play below");
    assert.equal(basketballStatus(game({ league })), "BAY LEADS BY 11");
    assert.equal(basketballStatus(game({ league, selectedTeam: { id: "home", abbreviation: "ALA", score: 29 } })), "ALA LEADS BY 1");
    assert.equal(basketballStatus(game({ league, selectedTeam: { id: "home", abbreviation: "ALA", score: 28 } })), "TIE GAME");
    for (const score of [null, undefined, NaN, "", -1]) {
      assert.equal(basketballStatus(game({ league, opponent: { id: "away", abbreviation: "BAY", score } })), "LIVE · AWAITING SCORE");
    }
  });

  test(`${league}: 6+ unanswered points include free throws and report elapsed game time`, () => {
    const current = runGame({ league });
    assert.equal(basketballStatus(current), "BAY 8–0 RUN · LAST 2:14");
    assert.equal(basketballStatus({ ...current, plays: current.plays.slice(0, 3), clock: "4:55",
      opponent: { ...current.opponent, score: 25 } }), "BAY LEADS BY 8", "five points is below the threshold");
    assert.equal(basketballStatus({ ...current, plays: current.plays.slice(0, 4), clock: "4:20",
      opponent: { ...current.opponent, score: 26 } }), "BAY 6–0 RUN · LAST 1:40");
    assert.equal(basketballStatus({ ...current, clock: "3:30" }), "BAY 8–0 RUN · LAST 2:30");
    assert.equal(basketballStatus({ ...current, clock: null }), "BAY 8–0 RUN");
    assert.equal(basketballStatus({ ...current, clock: "6:01" }), "BAY 8–0 RUN", "a restored clock cannot create negative duration");
    assert.equal(basketballStatus({ ...current, homeAway: "away", selectedTeam: current.opponent, opponent: current.selectedTeam }),
      "BAY 8–0 RUN · LAST 2:14", "selected favorite must not change home/away attribution");
  });

  test(`${league}: opponent scoring, new periods, corrections and score-only updates end old runs`, () => {
    const current = runGame({ league });
    assert.equal(basketballStatus({ ...current, selectedTeam: { ...current.selectedTeam, score: 18 },
      plays: [...current.plays, play(28, 18, "3:40", { eventCategory: "free-throw", scoreValue: 1 })] }), "BAY LEADS BY 10");
    assert.equal(basketballStatus({ ...current, period: 2, clock: "10:00", status: "2nd period" }), "BAY LEADS BY 11");
    assert.equal(basketballStatus({ ...current, opponent: { ...current.opponent, score: 29 } }), "BAY LEADS BY 12");
    assert.equal(basketballStatus({ ...current, opponent: { ...current.opponent, score: 27 },
      plays: [...current.plays, play(27, 17, "3:46", { eventCategory: "play" })] }), "BAY LEADS BY 10");
    assert.equal(basketballStatus({ ...current, opponent: { ...current.opponent, score: 30 },
      plays: [...current.plays, play(30, 17, "3:46", { eventCategory: "foul" })] }), "BAY LEADS BY 13");
    assert.equal(basketballStatus({ ...current, plays: current.plays.map((entry) => ({ ...entry, awayScore: null })) }), "BAY LEADS BY 11");
  });
}

test("run calculation uses score snapshots rather than attempted shot values or a partial feed's first score", () => {
  const current = runGame();
  assert.equal(basketballStatus({ ...current, plays: [current.plays.at(-1)] }), "BAY LEADS BY 11");
  assert.equal(basketballStatus({ ...current, plays: [play(20, 17, "6:00"), play(28, 17, "3:46")] }), "BAY LEADS BY 11");
  assert.equal(basketballStatus({ ...current, plays: [...current.plays,
    play(28, 17, "3:40", { text: "Shooter misses three point jumper", scoreValue: 3, eventCategory: "three-pointer" })], clock: "3:40" }),
  "BAY 8–0 RUN · LAST 2:20", "misses do not add points or reset a run");
  assert.equal(basketballStatus({ ...current, plays: current.plays.map((entry, index) => index === 2 ? { ...entry, awayScore: null } : entry) }),
    "BAY LEADS BY 11", "missing score snapshots break the chain of proof");
  assert.equal(basketballStatus({ ...current, plays: current.plays.map((entry, index) => index === 2 ? { ...entry, scoreValue: 2 } : entry) }),
    "BAY LEADS BY 11", "a mismatched point value may be a correction, not a basket");
});

test("home scoring runs and opening runs use the proper team and baseline", () => {
  const current = runGame();
  assert.equal(basketballStatus({ ...current,
    selectedTeam: { ...current.selectedTeam, score: 28 }, opponent: { ...current.opponent, score: 17 },
    plays: current.plays.map((entry) => ({ ...entry, homeScore: entry.awayScore, awayScore: entry.homeScore })),
  }), "ALA 8–0 RUN · LAST 2:14");
  assert.equal(basketballStatus(game({ clock: "10:00", selectedTeam: { id: "home", abbreviation: "ALA", score: 0 },
    opponent: { id: "away", abbreviation: "BAY", score: 6 }, plays: [
      play(0, 0, "12:00", { eventCategory: "play" }), play(2, 0, "11:40"), play(4, 0, "11:00"), play(6, 0, "10:00"),
    ] })), "BAY 6–0 RUN · LAST 2:00");
});

test("timeouts override runs and distinguish teams, official timeouts and unknown callers", () => {
  const current = runGame();
  const timeout = play(28, 17, "3:46", { eventCategory: "timeout", type: "Full Timeout", text: "Alabama timeout", teamId: "home" });
  const stopped = { ...current, plays: [...current.plays, timeout] };
  assert.equal(basketballStatus(stopped), "ALA TIMEOUT");
  assert.equal(basketballStatus({ ...stopped, plays: [...current.plays, { ...timeout, teamId: "away" }] }), "BAY TIMEOUT");
  for (const teamId of [null, "foreign-team"]) {
    assert.equal(basketballStatus({ ...stopped, plays: [...current.plays, { ...timeout, teamId }] }), "TIMEOUT");
  }
  for (const text of ["Official TV Timeout", "Official Timeout", "Media timeout"]) {
    assert.equal(basketballStatus({ ...stopped, plays: [...current.plays, { ...timeout, text }] }), "OFFICIAL TV TIMEOUT");
  }
  assert.equal(basketballStatus({ ...stopped, plays: [...stopped.plays, play(28, 17, "3:46", {
    eventCategory: "play", type: "Substitution", text: "Player enters the game",
  })] }), "ALA TIMEOUT");
  assert.equal(basketballStatus({ ...stopped, clock: "3:45" }), "BAY 8–0 RUN · LAST 2:15");
  assert.equal(basketballStatus({ ...stopped, plays: [...stopped.plays, play(28, 17, "3:46", {
    eventCategory: "rebound", type: "Rebound", text: "Defensive rebound",
  })] }), "BAY 8–0 RUN · LAST 2:14");
  assert.equal(basketballStatus({ ...current, status: "Official TV Timeout" }), "OFFICIAL TV TIMEOUT");
  assert.equal(basketballStatus({ ...current, plays: [...current.plays, play(28, 17, "3:46", {
    type: "Coach's Challenge", text: "Coach's challenge successful; timeout returned", eventCategory: "play",
  })] }), "BAY 8–0 RUN · LAST 2:14");
});

test("timeouts from older periods cannot leak into a new period", () => {
  assert.equal(basketballStatus(game({ period: 2, plays: [play(28, 17, "3:46", {
    type: "Timeout", text: "Official timeout", eventCategory: "timeout",
  })] })), "BAY LEADS BY 11");
  assert.equal(basketballStatus(game({ period: 1, clock: "23.4", plays: [play(28, 17, "0:23.4", {
    type: "Timeout", text: "Official timeout", eventCategory: "timeout",
  })] })), "OFFICIAL TV TIMEOUT", "ESPN's seconds-only clocks match minute/second clocks");
});

test("halftime and quarter/half/overtime breaks have league-aware labels and override timeouts/runs", () => {
  for (const league of leagues) {
    const halves = league === "mens-college-basketball";
    const regulation = halves ? 2 : 4;
    assert.equal(basketballStatus(runGame({ league, status: "Halftime" })), "HALFTIME");
    for (let period = 1; period <= regulation + 2; period++) {
      const expected = period === regulation / 2 ? "HALFTIME"
        : period > regulation ? `END OF ${period === regulation + 1 ? "OT" : "2OT"}`
          : `END OF ${["", "1ST", "2ND", "3RD", "4TH"][period]} ${halves ? "HALF" : "QUARTER"}`;
      assert.equal(basketballStatus(game({ league, period, status: `End of ${period}` })), expected);
      assert.equal(basketballStatus(game({ league, period, clock: "0:00", status: "Replay", plays: [
        play(28, 17, "0:00", { period, eventCategory: "play", type: "EndPeriod", text: "End of period" }),
      ] })), expected);
    }
    assert.equal(basketballStatus(game({ league, period: 2, status: "2nd period", plays: [
      play(28, 17, "0:00", { type: "End Period", text: "End of period", eventCategory: "play" }),
    ] })), "BAY LEADS BY 11", "old break plays must not leak forward");
    assert.equal(basketballStatus(game({ league, clock: "0.0", plays: [
      play(28, 17, "0:00", { type: "End Period", text: "End of period", eventCategory: "play" }),
      play(28, 17, "0:00", { type: "Substitution", text: "Player enters the game", eventCategory: "play" }),
    ] })), halves ? "HALFTIME" : "END OF 1ST QUARTER");
  }
});

test("recorded NBA/NCAAM/NCAAW games show runs and pauses without leaking future frames or seek history", async () => {
  for (const key of ["nba", "ncaam", "ncaaw"]) {
    const option = REPLAY_GAMES[key];
    const summary = JSON.parse(gunzipSync(await readFile(new URL(`fixtures/games/${option.file}`, import.meta.url))));
    const frames = createReplayFrames(summary, option);
    const statuses = frames.map((frame) => basketballStatus(frame.spotlight));
    assert.equal(statuses[0], "TIE GAME");
    assert.equal(statuses.at(-1), "FINAL");
    assert.ok(statuses.some((text) => /\d+–0 RUN/.test(text)), `${key} has a verified scoring run`);
    assert.ok(statuses.some((text) => /TIMEOUT/.test(text)), `${key} has timeout statuses`);
    assert.ok(statuses.includes("HALFTIME"), `${key} has halftime`);
    for (let index = frames.length - 1; index >= 0; index--) {
      assert.equal(basketballStatus(frames[index].spotlight), statuses[index], "backward seeks and repeated polls are deterministic");
    }
  }
});
