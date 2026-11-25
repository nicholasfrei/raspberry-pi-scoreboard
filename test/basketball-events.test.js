import test from "node:test";
import assert from "node:assert/strict";
import { normalizeGame } from "../src/scoreboard.js";
import { enrichBasketballGame } from "../src/basketball.js";
import { createHighlightTracker, HIGHLIGHT_LABELS, highlightDetail, highlightDuration } from "../public/highlights.js";

const header = { id: "sample", competitions: [{
  status: { period: 2, displayClock: "7:43", type: { state: "in", detail: "2nd Quarter" } },
  competitors: [
    { homeAway: "home", score: "30", team: { id: "13", displayName: "Los Angeles Lakers", abbreviation: "LAL" } },
    { homeAway: "away", score: "43", team: { id: "22", displayName: "Portland Trail Blazers", abbreviation: "POR" } },
  ],
}] };
const game = normalizeGame(header, { league: "nba", teamId: "13" });
function normalize(type, text, overrides = {}) {
  return enrichBasketballGame(game, { header, plays: [{ id: "event", sequenceNumber: 1,
    period: { number: 2 }, clock: { displayValue: "7:43" }, type: { text: type }, text,
    team: { id: "13" }, homeScore: 30, awayScore: 43, ...overrides }] });
}

// Transcribed from the November 6, 2026 slate, ESPN summaries 401909287–401909295.
// In particular 401909294 has a Traveling type whose text says "turnover",
// and a Bad Pass Turnover containing a newline in both type and text.
const turnovers = [
  ["Bad Pass\nTurnover", "Matisse Thybulle bad pass\nturnover (Chris Youngblood steals)"],
  ["Traveling", "Damian Lillard traveling turnover"],
  ["Offensive Foul Turnover", "Donovan Clingan offensive foul turnover"],
  ["Lost Ball Turnover", "Scoot Henderson lost ball turnover (Jake LaRavia steals)"],
  ["Out of Bounds - Lost Ball Turnover", "Austin Reaves out of bounds lost ball turnover"],
  ["Out of Bounds - Bad Pass Turnover", "Damian Lillard out of bounds bad pass turnover"],
  ["Out of Bounds - Step Turnover", "Scoot Henderson steps out of bounds turnover"],
  ["Back Court Turnover", "Domantas Sabonis back court turnover"],
  ["3-Second Turnover", "Payton Pritchard 3 second turnover"],
  ["Double Dribble Turnover", "Ace Bailey double dribble turnover"],
  ["Shot Clock Turnover", "shot clock turnover "],
];
for (const [type, text] of turnovers) {
  test(`today's NBA turnover: ${type.replace(/\n/g, " ")}`, () => {
    for (const suppliedType of [type, "Play", null]) {
      const result = normalize(suppliedType, text);
      assert.equal(result.plays[0].eventCategory, "turnover");
      assert.equal(result.fieldContext.turnover, true);
      assert.equal(result.highlights[0].kind, "basketball-turnover");
      assert.equal(result.highlights[0].detail, text);
      assert.equal(result.highlights[0].teamId, "13", "identify the team committing the turnover");
      assert.equal(highlightDuration(result.highlights[0].kind), 5_000);
    }
  });
}

const dunks = [
  ["Dunk Shot", "Walker Kessler makes 3-foot dunk (Collin Sexton assists)"],
  ["Driving Dunk Shot", "Toumani Camara makes 2-foot driving dunk (Deni Avdija assists)"],
  ["Alley Oop Dunk Shot", "Ziaire Williams makes alley oop dunk (Adou Thiero assists)"],
  ["Putback Dunk Shot", "Adou Thiero makes 2-foot dunk"],
  ["Running Dunk Shot", "Daniel Gafford makes 1-foot running dunk"],
  ["Cutting Dunk Shot", "Jaxson Hayes makes dunk (Keyonte George assists)"],
  ["Running Alley Oop Dunk Shot", "Ace Bailey makes dunk (Darryn Peterson assists)"],
  ["Reverse Dunk Shot", "Ryan Kalkbrenner makes reverse dunk (Brandon Miller assists)"],
  ["Tip Dunk Shot", "Hannes Steinbach makes tip in dunk"],
];
for (const [type, text] of dunks) {
  test(`today's NBA dunk: ${type}`, () => {
    for (const suppliedType of [type, "Play"]) {
      const result = normalize(suppliedType, text, { scoringPlay: true, scoreValue: 2 });
      assert.equal(result.plays[0].eventCategory, "dunk");
      assert.equal(result.highlights[0].kind, "basketball-dunk");
      assert.equal(HIGHLIGHT_LABELS[result.highlights[0].kind], "DUNK");
    }
  });
}

test("today's timeout text is recognized without relying on type or a scoring flag", () => {
  for (const type of ["Full Timeout", "Play", null]) {
    const result = normalize(type, "Lakers Full timeout");
    assert.equal(result.plays[0].eventCategory, "timeout");
    assert.equal(result.fieldContext.pause, true);
    assert.equal(result.highlights[0].kind, "basketball-timeout");
    assert.equal(highlightDuration(result.highlights[0].kind), 120_000);
  }
  const official = normalize("Official Timeout", "Official timeout", { team: undefined });
  assert.equal(official.highlights[0].teamId, null, "do not invent a team for an official timeout");
});

test("challenge results mentioning retained or charged timeouts are not new timeouts", () => {
  for (const [type, text] of [
    ["Coach's Challenge (Overturned)", "(02:37) [Hornets] COACH'S CHALLENGE (CALL OVERTURNED) [Hornets] retain their timeout"],
    ["Coach's Challenge (Supported)", "(05:40) [Hawks] COACH'S CHALLENGE (REPLAY SUPPORTS CALL) [Hawks] charged with a timeout"],
    ["Coach's Challenge (Stands)", "(02:21) [Cavaliers] COACH'S CHALLENGE (CALL STANDS) [Cavaliers] charged with a timeout"],
  ]) {
    const result = normalize(type, text);
    assert.equal(result.fieldContext.pause, false);
    assert.deepEqual(result.highlights, []);
  }
});

test("three-point text, not just scoreValue, identifies today's made threes", () => {
  for (const [type, text] of [
    ["Jump Shot", "Damian Lillard makes 30-foot three point jumper (Deni Avdija assists)"],
    ["Pullup Jump Shot", "Jayson Tatum makes 24-foot three pointer"],
    ["Step Back Bank Jump Shot", "James Harden makes 25-foot three point shot"],
    ["Step Back Jump Shot", "Derrick White makes 25-foot three point step back jumpshot (Jayson Tatum assists)"],
  ]) {
    const result = normalize(type, text, { scoringPlay: true });
    assert.equal(result.highlights[0].kind, "basketball-three-pointer");
  }
});

test("free throws get their own made and missed events, including technical and flagrant attempts", () => {
  for (const [type, text, kind] of [
    ["Free Throw - 1 of 2", "Austin Reaves makes free throw 1 of 2", "basketball-free-throw"],
    ["Free Throw - 2 of 2", "Austin Reaves makes free throw 2 of 2", "basketball-free-throw"],
    ["Free Throw - Technical", "Jrue Holiday makes technical free throw", "basketball-free-throw"],
    ["Free Throw - 1 of 1", "Deni Avdija misses free throw 1 of 1", "basketball-free-throw-missed"],
    ["Free Throw - Flagrant 1 of 3", "James Harden makes free throw flagrant 1 of 3", "basketball-free-throw"],
    ["Free Throw - Flagrant 2 of 3", "James Harden misses free throw flagrant 2 of 3", "basketball-free-throw-missed"],
    ["Free Throw - Technical", "Ja'Kobe Walter misses technical free throw", "basketball-free-throw-missed"],
    ["MadeFreeThrow", "Shooter misses free throw 1 of 2", "basketball-free-throw-missed"],
  ]) {
    // Positive scoreValue is an attempt value, not proof of a make.
    const result = normalize(type, text, { scoreValue: 1 });
    assert.equal(result.highlights[0].kind, kind, text);
    assert.equal(highlightDuration(kind), 5_000);
  }
});

for (const league of ["nba", "mens-college-basketball", "womens-college-basketball"]) {
  test(`${league} free-throw event text keeps the shooter's name and attempt details`, () => {
    const game = normalizeGame(header, { league, teamId: "13" });
    for (const [type, text] of [
      ["Free Throw - 1 of 2", "Austin Reaves makes free throw 1 of 2"],
      ["MadeFreeThrow", "Aiden Sherrell makes free throw 2 of 2"],
      ["MadeFreeThrow", "Hannah Stuelke makes free throw 1 of 2"],
      ["Free Throw - Technical", "Jrue Holiday makes technical free throw"],
      ["Free Throw - Flagrant 1 of 3", "James Harden makes free throw flagrant 1 of 3"],
      ["MadeFreeThrow", "Hannah Stuelke misses free throw 2 of 2"],
    ]) {
      const result = enrichBasketballGame(game, { header, plays: [{ id: "ft", sequenceNumber: 1,
        type: { text: type }, text, team: { id: "13" }, scoreValue: 1 }] });
      const event = result.highlights[0];
      assert.equal(highlightDetail(event, result), text);
      assert.equal(highlightDetail(event, { ...result,
        selectedTeam: { ...result.selectedTeam, score: 31 } }), text, "score refreshes preserve the shooter");
    }
    for (const kind of ["basketball-score", "basketball-three-pointer", "basketball-dunk"]) {
      assert.equal(highlightDetail({ kind, detail: "Shooter makes shot" }, game), "LAL 30-43 POR");
    }
  });
}

test("missed/blocked dunks and threes and score corrections on non-shots are not baskets", () => {
  for (const [type, text] of [
    ["Driving Dunk Shot", "Kentavious Caldwell-Pope blocks Peyton Watson's driving dunk"],
    ["Dunk Shot", "Shooter misses dunk"],
    ["Jump Shot", "Matisse Thybulle misses 23-foot three point jumper"],
    ["Jump Shot", "Shooter did not make shot"],
    ["Defensive Rebound", "Walker Kessler defensive rebound"],
    ["Shooting Foul", "Collin Sexton shooting foul"],
    ["Substitution", "Jake LaRavia enters the game for Ziaire Williams"],
  ]) {
    const result = normalize(type, text, { scoringPlay: true, scoreValue: 3 });
    assert.deepEqual(result.highlights, [], text);
  }
});

test("NBA events still obey baseline, stable IDs, batching and backfill rules", () => {
  const tracker = createHighlightTracker();
  const baseline = normalize("Jump Shot", "Shooter makes jump shot", { scoringPlay: true });
  tracker.observe({ spotlight: baseline });
  const result = normalize("Full Timeout", "Lakers Full timeout");
  const timeout = result.highlights[0];
  const snapshot = { ...result, latestPlayOrder: ["event", "timeout"],
    highlights: [{ ...timeout, id: "timeout" }] };
  assert.equal(tracker.observe({ spotlight: snapshot }).kind, "basketball-timeout");
  assert.equal(tracker.observe({ spotlight: snapshot }), null, "identical polls do not replay");
  const backfill = { ...snapshot, latestPlayOrder: ["event", "backfill", "timeout"],
    highlights: [...snapshot.highlights, { ...timeout, id: "backfill", kind: "basketball-dunk" }] };
  assert.equal(tracker.observe({ spotlight: backfill }), null, "historical insertions stay silent");
  const batch = { ...snapshot, latestPlayOrder: ["event", "timeout", "ft", "turnover"],
    highlights: [...snapshot.highlights, { ...timeout, id: "ft", kind: "basketball-free-throw" },
      { ...timeout, id: "turnover", kind: "basketball-turnover" }] };
  assert.equal(tracker.observe({ spotlight: batch }).kind, "basketball-turnover");
});
