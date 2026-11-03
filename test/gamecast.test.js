import test from "node:test";
import assert from "node:assert/strict";
import { enrichGame } from "../src/gamecast.js";
import { getScoreboard } from "../src/espn.js";
import { illustratedDrive } from "../public/drive-illustration.js";

function summary({ arkHome = false, state = "in", situation, current, previous = [] } = {}) {
  return {
    header: {
      id: "401856726",
      competitions: [{
        date: "2026-10-17T23:00Z",
        status: { period: 3, displayClock: "8:42", type: { state, detail: state === "post" ? "Final" : "3rd Quarter" } },
        competitors: [
          { homeAway: arkHome ? "home" : "away", score: "31", team: { id: "8", location: "Arkansas", name: "Razorbacks", displayName: "Arkansas Razorbacks", abbreviation: "ARK" } },
          { homeAway: arkHome ? "away" : "home", score: "21", team: { id: "238", location: "Vanderbilt", name: "Commodores", displayName: "Vanderbilt Commodores", abbreviation: "VAN" } },
        ],
      }],
    },
    situation,
    drives: { current, previous },
  };
}
const game = { id: "401856726", name: "Arkansas at Vanderbilt", venue: "FirstBank Stadium" };

test("live win probability uses the newest ESPN point and maps the home/away sides", () => {
  const frame = summary({ current: { id: "drive", team: { id: "238" }, plays: [{
    id: "latest-play", sequenceNumber: "2", period: { number: 3 }, clock: { displayValue: "8:42" }, text: "Run for 5 yards",
  }] } });
  frame.winprobability = [
    { homeWinPercentage: 0.25, tiePercentage: 0, playId: "earlier-play" },
    { homeWinPercentage: 0.625, tiePercentage: 0.125, playId: "latest-play" },
  ];
  const teamGame = { ...game, league: "college-football", selectedTeam: { id: "8" } };

  const away = enrichGame(teamGame, frame);
  assert.deepEqual(away.liveWinProbability, {
    selectedTeam: 25, opponent: 62.5, source: "ESPN Win Probability",
  });

  const home = enrichGame({ ...teamGame, homeAway: "home" }, { ...frame,
    header: { ...frame.header, competitions: [{ ...frame.header.competitions[0], competitors: [
      { ...frame.header.competitions[0].competitors[0], homeAway: "home" },
      { ...frame.header.competitions[0].competitors[1], homeAway: "away" },
    ] }] },
  });
  assert.deepEqual(home.liveWinProbability, {
    selectedTeam: 62.5, opponent: 25, source: "ESPN Win Probability",
  });
});

test("live win probability ignores malformed points and does not apply to a final", () => {
  const teamGame = { ...game, league: "college-football", selectedTeam: { id: "8" } };
  const malformed = summary();
  malformed.winprobability = [{ homeWinPercentage: 1.5, tiePercentage: 0, playId: "bad" }];
  assert.equal(enrichGame(teamGame, malformed).liveWinProbability, null);

  const final = summary({ state: "post" });
  final.winprobability = [{ homeWinPercentage: 0, tiePercentage: 0, playId: "end" }];
  assert.equal(enrichGame(teamGame, final).liveWinProbability, null);
});

test("only a reported end-of-second-quarter play anchors the halftime estimate", () => {
  const frame = summary({ current: { id: "half", team: { id: "8" }, plays: [{
    id: "end", sequenceNumber: "22000", period: { number: 2 }, clock: { displayValue: "0:00" },
    type: { text: "End of Half" }, text: "END QUARTER 2", wallclock: "2026-10-30T01:45:53Z",
  }] } });
  frame.header.competitions[0].status = { period: 2, displayClock: "0:00", type: { state: "in", detail: "Halftime" } };
  assert.equal(enrichGame({ ...game, league: "college-football", selectedTeam: { id: "8" } }, frame).halftimeStartedAt, "2026-10-30T01:45:53Z");
  frame.drives.current.plays[0].text = "END QUARTER 1";
  assert.equal(enrichGame({ ...game, league: "college-football", selectedTeam: { id: "8" } }, frame).halftimeStartedAt, null);
});

test("an end-of-half play overrides a stale second-quarter status", () => {
  const frame = summary({ current: { id: "half", team: { id: "8" }, plays: [{
    id: "end", sequenceNumber: "22000", period: { number: 2 }, clock: { displayValue: "0:00" },
    type: { text: "End Period" }, text: "End of 2nd quarter.", wallclock: "2026-10-31T17:38:17Z",
  }] } });
  frame.header.competitions[0].status = { period: 2, displayClock: "0:22", type: { state: "in", detail: "0:22 - 2nd Quarter" } };
  const enriched = enrichGame({ ...game, league: "college-football", selectedTeam: { id: "8" } }, frame);
  assert.equal(enriched.status, "Halftime");
  assert.equal(enriched.halftimeStartedAt, "2026-10-31T17:38:17Z");
});

test("accepted penalty yardage reaches the drive illustration, but declined and bundled plays do not", () => {
  const spot = (label) => ({ team: { id: "8" }, possessionText: `ARK ${label}`, down: 1 });
  const foul = { id: "flag", sequenceNumber: "1", type: { text: "Penalty" },
    text: "PENALTY ARK False Start 5 yards. NO PLAY", start: spot(25), end: spot(20),
    penalty: { status: { slug: "accepted" }, type: { text: "False Start" }, yards: 5 } };
  const drive = (play) => enrichGame(game, summary({ current: { id: "drive", team: { id: "8" }, plays: [play] } })).drives.at(-1);
  const motion = drive(foul).plays[0].penaltyMotion;
  assert.deepEqual(motion, { start: 25, end: 20 });
  const chart = illustratedDrive({ ...drive(foul), direction: "right" });
  assert.deepEqual(chart.penaltyPaths, [`M ${104 + 25 * 7.92} 220 L ${104 + 20 * 7.92} 220`]);
  assert.equal(chart.finalMarker, undefined, "penalties do not add a snap ring");
  const homeFoul = { ...foul, start: { team: { id: "238" }, possessionText: "VAN 25", down: 1 },
    end: { team: { id: "238" }, possessionText: "VAN 20", down: 1 } };
  const homeDrive = enrichGame(game, summary({ current: { id: "home-drive", team: { id: "238" }, plays: [homeFoul] } })).drives.at(-1);
  assert.deepEqual(homeDrive.plays[0].penaltyMotion, { start: 75, end: 80 });
  assert.deepEqual(illustratedDrive({ ...homeDrive, direction: "left" }).penaltyPaths,
    [`M ${104 + 75 * 7.92} 220 L ${104 + 80 * 7.92} 220`]);
  const following = { id: "rush", sequenceNumber: "2", type: { text: "Rush" }, text: "Rush for 5",
    start: spot(20), end: spot(25) };
  const later = enrichGame(game, summary({ current: { id: "drive", team: { id: "8" }, plays: [foul, following] } })).drives.at(-1);
  const laterChart = illustratedDrive({ ...later, direction: "right" });
  assert.deepEqual(laterChart.penaltyPaths, [], "the next play replaces the yellow line with solid progress");
  assert.equal(laterChart.progressPath, `M ${104 + 25 * 7.92} 220 L ${104 + 20 * 7.92} 220`);
  const between = illustratedDrive({ ...drive(foul), direction: "right", plays: [...drive(foul).plays,
    { id: "timeout", type: "Timeout", snapPercent: null }] });
  assert.deepEqual(between.penaltyPaths, [], "a later non-snap event also ends the current penalty display");
  assert.equal(between.progressPath, `M ${104 + 25 * 7.92} 220 L ${104 + 20 * 7.92} 220`);
  assert.equal(drive({ ...foul, penalty: { ...foul.penalty, status: { slug: "declined" } } }).plays[0].penaltyMotion, null);
  assert.equal(drive({ ...foul, type: { text: "Rush" }, text: "Rush for 5, penalty enforced" }).plays[0].penaltyMotion, null);
  assert.equal(drive({ ...foul, end: spot(25) }).plays[0].penaltyMotion, null);
});

test("a live kickoff still arcs while ESPN attaches it to the kicking team's drive", () => {
  const frame = summary();
  frame.header.id = "401856842";
  frame.header.competitions[0].competitors = [
    { homeAway: "home", score: "7", team: { id: "2641", location: "Texas Tech", name: "Red Raiders",
      displayName: "Texas Tech Red Raiders", abbreviation: "TTU" } },
    { homeAway: "away", score: "3", team: { id: "12", location: "Arizona", name: "Wildcats",
      displayName: "Arizona Wildcats", abbreviation: "ARIZ" } },
  ];
  const kickoff = { id: "kick", sequenceNumber: "24", period: { number: 1 }, clock: { displayValue: "7:03" },
    type: { text: "Kickoff" }, text: "(07:03) #48 S.Harrington kickoff 65 yards to the ARI00 fair catch by #20 C.Smith at ARI00",
    start: { down: 1, distance: 10, yardLine: 35, yardsToEndzone: 65, team: { id: "2641" } },
    end: { down: 1, distance: 10, possessionText: "ARIZ 25", team: { id: "12" } } };
  const prior = { id: "prior", sequenceNumber: "23", period: { number: 1 }, clock: { displayValue: "7:03" },
    type: { text: "Rush" }, text: "Rush to TTU 40", start: { down: 1, possessionText: "TTU 35", team: { id: "2641" } },
    end: { down: 2, possessionText: "TTU 40", team: { id: "2641" } } };
  const game = { id: frame.header.id, league: "college-football", selectedTeam: { id: "12" } };
  for (const [teamId, plays] of [["2641", [kickoff]], ["2641", [prior, kickoff]], ["12", [kickoff]]]) {
    frame.drives.current = { id: "drive", team: { id: teamId }, plays };
    const drive = enrichGame(game, frame).drives.at(-1);
    const kick = drive.plays.at(-1);
    assert.equal(kick.snapPercent, null, "a kickoff is not a scrimmage snap, even on the kicker's drive");
    assert.deepEqual([kick.trajectory?.kind, kick.trajectory?.start, kick.trajectory?.landingPercent, kick.trajectory?.end],
      ["kickoff", 65, 0, 25]);
    const chart = illustratedDrive({ ...drive, direction: teamId === "2641" ? "left" : "right" });
    assert.equal(chart.segment?.kind, "kickoff", "the latest kick replaces an earlier snap route");
    assert.equal(chart.segment.to, 104);
    assert.equal(chart.start, plays.length > 1 ? 65 : 25);
  }
});

test("an appended post-play NFL penalty draws from the play endpoint, not its snap", () => {
  const bundled = { id: "run", sequenceNumber: "2", type: { text: "Rush" }, statYardage: 1,
    text: "Runner to VAN 7 for 1 yard. PENALTY on VAN, Unnecessary Roughness, 4 yards, enforced at VAN 7.",
    start: { team: { id: "8" }, possessionText: "VAN 8", down: 1 },
    end: { team: { id: "8" }, possessionText: "VAN 3", down: 1 },
    penalty: { status: { slug: "accepted" }, type: { text: "Unnecessary Roughness" }, yards: 4 } };
  const result = enrichGame(game, summary({ current: { id: "drive", team: { id: "8" }, plays: [bundled] } }));
  const line = result.drives.at(-1).plays[0];
  assert.deepEqual(line.penaltyMotion, { start: 93, end: 97, fromPlay: true });
  assert.equal(line.trajectory.end, 93);
  const chart = illustratedDrive({ ...result.drives.at(-1), direction: "right" });
  assert.equal(chart.segment.end, 93);
  assert.deepEqual(chart.penaltyPaths, [`M ${104 + 93 * 7.92} 220 L ${104 + 97 * 7.92} 220`]);
  assert.equal(enrichGame(game, summary({ current: { id: "drive", team: { id: "8" }, plays: [
    { ...bundled, text: bundled.text.replace("enforced", "declined"), penalty: { ...bundled.penalty, status: { slug: "declined" } } },
  ] } })).drives.at(-1).plays[0].penaltyMotion, null);
});

test("home possession attacks left across the field", () => {
  for (const [label, expected] of [["VAN 25", 75], ["ARK 32", 32], ["VAN 50", 50]]) {
    const result = enrichGame(game, summary({ situation: { possession: "238", possessionText: label } }));
    assert.equal(result.ball.percent, expected);
    assert.equal(result.ball.direction, "left");
    assert.equal(result.selectedTeam.score, 31);
  }
});

test("away possession attacks right across the field", () => {
  const result = enrichGame(game, summary({ situation: { possession: "8", possessionText: "ARK 25", downDistanceText: "1st & 10" } }));
  assert.equal(result.ball.percent, 25);
  assert.equal(result.ball.direction, "right");
  assert.equal(result.ball.downDistance, "1st & 10");
  assert.equal(result.possessionTeamId, "8");
});

test("a provisional goal-line spot cannot move a confirmed zero-yard sack or rush from TTU 10", () => {
  const frame = summary();
  frame.header.id = "401856842";
  frame.header.competitions[0].competitors = [
    { homeAway: "home", score: "0", team: { id: "2641", location: "Texas Tech", name: "Red Raiders", displayName: "Texas Tech Red Raiders", abbreviation: "TTU" } },
    { homeAway: "away", score: "0", team: { id: "12", location: "Arizona", name: "Wildcats", displayName: "Arizona Wildcats", abbreviation: "ARIZ" } },
  ];
  const start = { team: { id: "12" }, down: 3, distance: 7, possessionText: "TTU 10",
    yardsToEndzone: 10, downDistanceText: "3rd & 7 at TTU 10" };
  const play = { id: "sack", sequenceNumber: "1", type: { text: "Sack" }, statYardage: 0,
    text: "(12:11) Shotgun #1 N.Fifita sacked for loss of 0 yards to the TTU10 (#2 T.White)",
    start, end: { team: { id: "12" }, down: 4, distance: 7, yardsToEndzone: 0 } };
  const base = { id: frame.header.id, league: "college-football", selectedTeam: { id: "12" } };
  const result = (changes = {}, situation) => enrichGame(base, { ...frame, situation,
    drives: { current: { id: "drive", team: { id: "12" }, plays: [{ ...play, ...changes }] }, previous: [] } });

  for (const end of [play.end, { ...play.end, possessionText: "TTU 0" }]) {
    const live = result({ end });
    assert.equal(live.ball.percent, 90);
    assert.equal(live.ball.label, "TTU 10");
    assert.equal(live.ball.firstDownPercent, 97);
    assert.equal(live.ball.downDistance, "4th & 7 at TTU 10");
    assert.equal(live.drives[0].plays[0].snapPercent, 90);
  }
  const withSituation = result({}, { possession: "12", possessionText: "TTU 0", down: 4, distance: 7 });
  assert.equal(withSituation.ball.percent, 90, "a matching provisional situation cannot override the confirmed spot");
  assert.equal(withSituation.ball.label, "TTU 10");
  assert.equal(result({}, { possession: "12", possessionText: "TTU 9" }).ball.label, "TTU 9",
    "ordinary reported situations remain authoritative");

  const rush = result({ type: { text: "Rush" }, text: "Shotgun #24 Q.Craig rush middle for 0 yards to the TTU10" });
  assert.equal(rush.ball.percent, 90);
  for (const changes of [
    { text: play.text.replace("TTU10", "TTU09") },
    { text: play.text + " PENALTY on ARIZ" },
    { end: { ...play.end, team: { id: "2641" } } },
    { start: { ...start, yardsToEndzone: 90 } },
  ]) assert.notEqual(result(changes).ball?.label, "TTU 10", "unconfirmed plays must not restore the snap");

  const corrected = result({ statYardage: -8, text: play.text.replace("loss of 0 yards to the TTU10", "loss of 8 yards to the TTU18"),
    end: { ...play.end, yardsToEndzone: 18, possessionText: "TTU 18", distance: 15 } });
  assert.equal(corrected.ball.percent, 82, "a real sack loss still moves the ball to TTU 18");
});

test("score possession follows confirmed live possession, even without a yard-line spot", () => {
  const result = enrichGame(game, summary({ situation: { possession: "238" } }));
  assert.equal(result.ball, null);
  assert.equal(result.possessionTeamId, "238");
  for (const options of [
    { state: "post", situation: { possession: "8", possessionText: "ARK 25" } },
    { situation: { possession: "unknown" } },
    {},
    { current: { plays: [{ id: "td", text: "Touchdown", scoringPlay: true, end: { team: { id: "8" }, yardsToEndzone: 0 } }] } },
  ]) assert.equal(enrichGame(game, summary(options)).possessionTeamId, null);
});

test("line to gain follows possession and only uses valid down/distance metadata", () => {
  for (const [possession, possessionText, down, distance, expected] of [
    ["238", "VAN 25", 1, 10, 65],
    ["8", "ARK 25", 2, 6, 31],
    ["238", "ARK 5", 1, 5, 0],
    ["8", "VAN 5", 1, 5, 100],
    ["8", "ARK 25", undefined, undefined, null],
    ["8", "ARK 25", 0, 10, null],
  ]) {
    const result = enrichGame(game, summary({ situation: { possession, possessionText, down, distance } }));
    assert.equal(result.ball.firstDownPercent, expected);
  }
});

test("home/away branding follows the matchup, including Arkansas home games", () => {
  const road = enrichGame(game, summary());
  assert.equal(road.homeAway, "away");
  assert.equal(road.opponent.logo, "/assets/vanderbilt.png");
  assert.equal(road.opponent.mascot, "Commodores");
  const home = enrichGame(game, summary({ arkHome: true, situation: { possession: "8", possessionText: "ARK 25" } }));
  assert.equal(home.homeAway, "home");
  assert.equal(home.selectedTeam.color, "#A41F35");
  assert.equal(home.selectedTeam.logo, "/assets/arkansas.png");
  assert.equal(home.ball.percent, 75);
});

test("turnover fallback uses the end possession, not the drive team", () => {
  const result = enrichGame(game, summary({ current: { team: { id: "238" }, plays: [{
    id: "interception", sequenceNumber: "5", text: "Intercepted by Arkansas", type: { text: "Interception Return" },
    end: { team: { id: "8" }, yardsToEndzone: 65, possessionText: "ARK 35" },
  }] } }));
  assert.equal(result.ball.percent, 35);
  assert.equal(result.ball.direction, "right");
  assert.equal(result.ball.source, "last reported play");
  assert.equal(result.possessionTeamId, "8");
});

test("kick touchbacks and fair catches use the receiving team's correct spot", () => {
  for (const arkHome of [false, true]) {
    const expected = (yards) => arkHome ? 100 - yards : yards;
    for (const [league, type, text, endSpot, yards] of [
      ["college-football", "Kickoff", "Kickoff, Touchback", null, 25],
      ["college-football", "Punt", "Punt, Touchback", null, 20],
      ["nfl", "Punt", "Punt, Touchback", null, 20],
      ["nfl", "Kickoff", "Kickoff lands in the end zone, Touchback", null, 35],
      ["nfl", "Kickoff", "Kickoff bounces into the end zone, Touchback", null, 20],
      ["nfl", "Kickoff", "Kickoff, Touchback", "ARK 35", 35],
      ["nfl", "Kickoff", "Kickoff fair catch at ARK04", null, 4],
      ["college-football", "Kickoff", "Kickoff fair catch at ARK04", null, 25],
      ["college-football", "Kickoff", "Kickoff fair catch at ARK24", null, 25],
      ["college-football", "Kickoff", "Kickoff fair catch at ARK23", "ARK 33", 25],
      ["college-football", "Kickoff", "Kickoff fair catch at ARK26", null, 26],
      ["college-football", "Punt", "Punt fair catch at ARK17", null, 17],
      ["nfl", "Punt", "Punt fair catch at ARK17", null, 17],
    ]) {
      const kick = { id: "kick", sequenceNumber: "1", type: { text: type }, text,
        start: { team: { id: "238" } }, end: { team: { id: "8" }, possessionText: endSpot, down: 1, distance: 10 } };
      const frame = summary({ arkHome, current: { id: "drive", team: { id: "238" }, plays: [kick] } });
      frame.header.season = { year: 2026 };
      const result = enrichGame({ ...game, league }, frame);
      assert.equal(result.ball?.percent, expected(yards), `${league}: ${text}`);
      assert.equal(result.ball?.label, `ARK ${yards}`);
      assert.equal(result.possessionTeamId, "8");
      assert.equal(result.ball.direction, arkHome ? "left" : "right");
      assert.equal(result.ball.firstDownPercent, expected(yards) + (arkHome ? -10 : 10), `${league}: ${text}, arkHome=${arkHome}`);
    }
  }
});

test("interception touchbacks start the confirmed receiving team at its own 20", () => {
  for (const league of ["nfl", "college-football"]) {
    for (const arkHome of [false, true]) {
      const pick = { id: "touchback", sequenceNumber: "1", type: { text: "Interception" },
        text: "Pass intercepted by the defense at ARK 0, Touchback",
        start: { team: { id: "238" } }, end: { team: { id: "8" },
          possessionText: "ARK 0", down: 1, distance: 10, yardsToEndzone: 100 } };
      const frame = summary({ arkHome, current: { id: "drive", team: { id: "238" }, plays: [pick] } });
      const result = enrichGame({ ...game, league }, frame);
      assert.equal(result.ball?.label, "ARK 20");
      assert.equal(result.ball?.percent, arkHome ? 80 : 20);
      assert.equal(result.ball?.source, "touchback rule");
      assert.equal(result.possessionTeamId, "8");
      frame.situation = { possession: "8", possessionText: "ARK 25", down: 1, distance: 10 };
      assert.equal(enrichGame({ ...game, league }, frame).ball?.label, "ARK 25", "live situation still wins");
    }
  }
});

test("kick fallback defers to the live situation and avoids uncertain or penalized plays", () => {
  const kick = { id: "kick", sequenceNumber: "1", type: { text: "Kickoff" }, text: "Kickoff, Touchback",
    start: { team: { id: "238" } }, end: { team: { id: "8" } } };
  const options = { current: { id: "drive", plays: [kick] } };
  assert.equal(enrichGame({ ...game, league: "nfl" }, summary(options)).ball, null, "unknown NFL landing is not guessed");
  assert.equal(enrichGame({ ...game, league: "nfl" }, summary({ current: { id: "drive", plays: [{ ...kick,
    text: "Kickoff lands in the end zone, Touchback" }] } })).ball, null, "unknown season is not guessed");
  const midfield = summary({ current: { id: "drive", plays: [{ ...kick, text: "Kickoff lands in the end zone, Touchback",
    start: { ...kick.start, yardsToEndzone: 50 } }] } });
  midfield.header.season = { year: 2026 };
  assert.equal(enrichGame({ ...game, league: "nfl" }, midfield).ball?.label, "ARK 20");
  assert.equal(enrichGame(game, summary({ ...options, situation: { possession: "8", possessionText: "ARK 40" } })).ball.label, "ARK 40");
  for (const text of ["Kickoff, Touchback PENALTY ARK holding", "Kickoff, Touchback, no play", "Kickoff, muff and fumble, Touchback"]) {
    assert.equal(enrichGame(game, summary({ current: { id: "drive", plays: [{ ...kick, text }] } })).ball, null, text);
  }
  assert.equal(enrichGame(game, summary({ current: { id: "drive", plays: [{ ...kick, start: {}, end: {} }] } })).ball, null);
  assert.equal(enrichGame(game, summary({ current: { id: "drive", plays: [{ ...kick, end: { team: { id: "238" } } }] } })).ball, null);
});

test("a straightforward missed college field goal can use the previous spot when the result spot is missing", () => {
  for (const [arkHome, label, expectedLabel, percent] of [
    [false, "VAN 35", "VAN 35", 65], [false, "VAN 8", "VAN 20", 80],
    [true, "VAN 35", "VAN 35", 35], [true, "VAN 8", "VAN 20", 20],
  ]) {
    const kick = { id: "miss", sequenceNumber: "1", type: { text: "Field Goal Missed" },
      text: "Field goal is no good, wide right", start: { team: { id: "8" }, possessionText: label }, end: {} };
    const result = enrichGame(game, summary({ arkHome, current: { id: "drive", plays: [kick] } }));
    assert.equal(result.ball?.label, expectedLabel);
    assert.equal(result.ball?.percent, percent);
    assert.equal(result.possessionTeamId, "238");
    assert.equal(result.ball.firstDownPercent, null, "do not invent down/distance");
  }
});

test("missed and blocked kicks do not invent a spot when their outcome is ambiguous", () => {
  const kick = { id: "kick", sequenceNumber: "1", type: { text: "Field Goal Missed" },
    text: "Field goal is no good, wide right", start: { team: { id: "8" }, possessionText: "VAN 35" }, end: {} };
  for (const variant of [
    { ...kick, type: { text: "Blocked Field Goal" }, text: "Field goal blocked" },
    { ...kick, text: "Field goal is no good, returned 30 yards" },
    { ...kick, text: "Field goal is no good, PENALTY defensive offside" },
    { ...kick, text: "Field goal is no good, short" },
    { ...kick, start: { possessionText: "VAN 35" } },
  ]) assert.equal(enrichGame(game, summary({ current: { id: "drive", plays: [variant] } })).ball, null);
  assert.equal(enrichGame({ ...game, league: "nfl" }, summary({ current: { id: "drive", plays: [kick] } })).ball, null,
    "NFL kick spot is not inferred from the line of scrimmage");
  const withSituation = summary({ situation: { possession: "238", possessionText: "VAN 10" }, current: { id: "drive", plays: [kick] } });
  assert.equal(enrichGame(game, withSituation).ball.label, "VAN 10", "confirmed situation wins");
});

test("NFL field goal miss uses a reported kick distance, not the line of scrimmage", () => {
  for (const [arkHome, start, distance, expected] of [
    [false, "VAN 35", 53, "VAN 43"], [false, "VAN 8", 26, "VAN 20"],
    [false, "VAN 45", 63, "ARK 47"], [true, "VAN 35", 53, "VAN 43"],
  ]) {
    const kick = { id: "kick", sequenceNumber: "1", type: { text: "Field Goal Missed" },
      text: `${distance} yard field goal is No Good, Wide Right`,
      start: { team: { id: "8" }, possessionText: start },
      end: { team: { id: "238" }, possessionText: start, down: 1, distance: 10 } };
    assert.equal(enrichGame({ ...game, league: "nfl" }, summary({ arkHome, current: { id: "drive", plays: [kick] } })).ball?.label, expected);
    const reported = { ...kick, end: { ...kick.end, possessionText: "VAN 30" } };
    assert.equal(enrichGame({ ...game, league: "nfl" }, summary({ arkHome, current: { id: "drive", plays: [reported] } })).ball?.label, "VAN 30",
      "a different reported end spot takes precedence");
  }
});

test("final, missing and invalid position data never invent a live ball", () => {
  for (const options of [
    { state: "post", situation: { possession: "8", possessionText: "ARK 25" } },
    {},
    { situation: { possession: "8", possessionText: "ARK 75" } },
    { situation: { possession: "unknown", possessionText: "ARK 25" } },
    { situation: { possession: "8" }, current: { plays: [{ end: { team: { id: "8" }, yardsToEndzone: 50 } }] } },
  ]) assert.equal(enrichGame(game, summary(options)).ball, null);
});

test("plays deduplicate across drives and stay newest-first, limited to five", () => {
  const plays = Array.from({ length: 7 }, (_, index) => ({ id: `p${index}`, sequenceNumber: String(index), text: `Play ${index}` }));
  const result = enrichGame(game, summary({ previous: [{ id: "previous", team: { id: "8", abbreviation: "ARK" }, plays }], current: {
    id: "current", team: { id: "238", abbreviation: "VAN" }, description: "1 play, 7 yards, 0:30",
    displayResult: "Punt", yards: 7, timeElapsed: { displayValue: "0:30" }, plays: [plays[6]],
  } }));
  assert.deepEqual(result.plays.map((play) => play.id), ["p6", "p5", "p4", "p3", "p2"]);
  assert.equal(result.currentDriveId, "current");
  assert.deepEqual(result.drives.map((drive) => drive.id), ["previous", "current"]);
  assert.deepEqual(result.drives[0].plays.map((play) => play.id), plays.map((play) => play.id));
  assert.deepEqual(result.drives[1].plays.map((play) => play.id), ["p6"]);
  assert.equal(result.drives[1].description, "1 play, 7 yards, 0:30");
  assert.equal(result.drives[1].result, "Punt");
});

test("drive scoring colors follow the scoring team, not a turnover's starting offense", () => {
  const frame = summary({ current: { id: "drive", team: { id: "8" }, plays: [{
    id: "pick-six", text: "Interception returned for touchdown", scoringPlay: true,
    sequenceNumber: "1", type: { text: "Interception Return Touchdown" },
    start: { team: { id: "8" } }, end: { team: { id: "238" } },
  }] } });
  frame.scoringPlays = [{ id: "pick-six", team: { id: "238" } }];
  assert.equal(enrichGame(game, frame).drives[0].plays[0].scoringTeamId, "238");
  assert.equal(enrichGame(game, frame).plays[0].scoringTeamId, "238", "recent plays also identify the scorer");
  frame.scoringPlays = [];
  assert.equal(enrichGame(game, frame).drives[0].plays[0].scoringTeamId, null);
  assert.equal(enrichGame(game, frame).plays[0].scoringTeamId, null);
});

test("receiving leaders can show provider-confirmed fumbles without inventing INTs", () => {
  const frame = summary();
  frame.leaders = [{ team: { id: "8" }, leaders: [{ name: "receivingYards", leaders: [{
    athlete: { id: "wr", displayName: "Example Receiver", shortName: "E. Receiver", position: { abbreviation: "WR" } },
    summary: "5 REC", displayValue: "5 REC, 70 YDS", value: 70,
  }] }] }];
  frame.boxscore = { players: [{ team: { id: "8" }, statistics: [{
    name: "fumbles", labels: ["FUM", "LOST", "REC"], athletes: [{ athlete: { id: "wr" }, stats: ["1", "0", "1"] }],
  }] }] };
  const leader = enrichGame(game, frame).leaders.find((item) => item.category === "receivingYards").leaders[0];
  assert.equal(leader.fumbles, 1);
  assert.equal(leader.interceptions, null);
});

test("a summary outage keeps the schedule score and flags missing gamecast", async () => {
  const data = summary({ state: "post" });
  const result = await getScoreboard({
    now: new Date("2026-10-26T12:00Z"),
    fetchImpl: async (url) => url.includes("/schedule?")
      ? { ok: true, json: async () => ({ events: [{ id: game.id, date: "2026-10-17T23:00Z", competitions: data.header.competitions }] }) }
      : { ok: false, status: 503 },
  });
  assert.equal(result.spotlight.selectedTeam.score, 31);
  assert.equal(result.gamecastUnavailable, true);
  assert.equal(result.spotlight.ball, undefined);
});

test("periods and terminal markers keep a reused overtime sequence out of the second quarter", () => {
  const result = enrichGame(game, summary({ previous: [{ plays: [
    { id: "q2", text: "Second quarter", sequenceNumber: "42", period: { number: 2 }, wallclock: "2026-10-17T23:45Z" },
    { id: "end", text: "End of OT.", type: { text: "End of Game" }, sequenceNumber: "42", period: { number: 5 }, wallclock: "2026-10-18T02:35Z" },
    { id: "ot", text: "Overtime play", sequenceNumber: "158", period: { number: 5 }, wallclock: "2026-10-18T02:34Z" },
  ] }] }));
  assert.deepEqual(result.plays.map((play) => play.id), ["end", "ot", "q2"]);
});

test("timeouts and quarter breaks use the current drive's real spot, not marker placeholder yardage", () => {
  const realPlay = { id: "run", text: "Rush to VAN 35", sequenceNumber: "1", type: { text: "Rush" },
    end: { team: { id: "238" }, yardsToEndzone: 65, possessionText: "VAN 35", down: 2, distance: 6, downDistanceText: "2nd & 6 at VAN 35" } };
  for (const type of ["Timeout", "Official Timeout", "End Period", "End of Half", "End of Regulation"]) {
    const marker = { id: "pause", text: type, sequenceNumber: "2", type: { text: type },
      end: { team: { id: "8" }, yardsToEndzone: 0, down: 0, distance: 0 } };
    const result = enrichGame(game, summary({ current: { id: "drive-1", plays: [realPlay, marker] } }));
    assert.equal(result.ball.percent, 65, type);
    assert.equal(result.ball.firstDownPercent, 59);
    assert.equal(result.possessionTeamId, "238");
    assert.equal(result.fieldContext.pause, true);
    assert.equal(result.fieldContext.driveId, "drive-1");
    assert.equal(result.fieldContext.lastPlayType, type);
    assert.equal(result.fieldContext.lastPlayId, "pause");
  }
});

test("timeout fallback never crosses a touchdown, kickoff, or drive boundary", () => {
  const realPlay = { id: "run", text: "Rush", sequenceNumber: "1", type: { text: "Rush" },
    end: { team: { id: "8" }, yardsToEndzone: 50 } };
  const timeout = { id: "timeout", text: "Timeout", sequenceNumber: "3", type: { text: "Timeout" },
    end: { team: { id: "8" }, yardsToEndzone: 0 } };
  for (const barrier of [
    { id: "td", text: "Touchdown", sequenceNumber: "2", type: { text: "Passing Touchdown" }, scoringPlay: true },
    { id: "kick", text: "Kickoff", sequenceNumber: "2", type: { text: "Kickoff" } },
  ]) {
    const result = enrichGame(game, summary({ current: { plays: [realPlay, barrier, timeout] } }));
    assert.equal(result.ball, null);
  }
  const result = enrichGame(game, summary({ previous: [{ plays: [realPlay] }], current: { plays: [timeout] } }));
  assert.equal(result.ball, null);
});
