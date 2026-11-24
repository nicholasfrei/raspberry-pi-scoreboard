import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { teamRecordLabel } from "../public/team-record.js";
import { halftimeCountdown } from "../public/game-timing.js";
import { winChanceTeams } from "../public/win-chance.js";

const source = await readFile(new URL("../public/app.js", import.meta.url), "utf8");

function element() {
  let text = "";
  const classes = new Set();
  return {
    children: [], hidden: false, dataset: {}, classList: {
      add(name) { classes.add(name); },
      toggle(name, force) { if (force) classes.add(name); else classes.delete(name); },
      contains(name) { return classes.has(name); },
    },
    style: { setProperty() {} },
    get textContent() { return text + this.children.map((child) => typeof child === "string" ? child : child.textContent ?? "").join(""); },
    set textContent(value) { text = value; this.children = []; },
    replaceChildren(...children) { text = ""; this.children = children; },
    append(...children) { this.children.push(...children); },
  };
}

function gameView(watchedGame = null) {
  const nodes = new Map();
  const querySelector = (selector) => {
    if (!nodes.has(selector)) nodes.set(selector, element());
    return nodes.get(selector);
  };
  const document = { querySelector, createElement: element };
  const elements = Object.fromEntries(["gameClock", "gameDetail", "gameLabel", "gameVenue", "nextOpponent", "nextDetail"]
    .map((key) => [key, element()]));
  elements.nextDetail = querySelector("#next-detail");
  const noop = () => {};
  const nextDetailsSource = source.slice(source.indexOf("function renderNextDetails("), source.indexOf("function renderLeaders("));
  const predictorSource = source.slice(source.indexOf("function renderPredictor("), source.indexOf("function renderNextDetails("));
  const renderPredictor = runInNewContext(`${predictorSource}; renderPredictor`, { document, winChanceTeams });
  const renderNextDetails = runInNewContext(`${nextDetailsSource}; renderNextDetails`, {
    document, renderPredictor, kickoffText: () => "MON, OCT 26 · 7:15 PM",
  });
  const updateGameSource = source.slice(source.indexOf("function matchupTeamName("), source.indexOf("function updateCountdown("));
  const updateGame = runInNewContext(`${updateGameSource}; updateGame`, {
    document, elements, watchedGame, updateCountdown: noop, updatePossession: noop, renderNextDetails,
    basketballShotChart: { update: noop },
    renderLeaders: noop, renderTeam: noop, updateField: noop, renderDrives: noop, setStatus: noop,
    kickoffText: () => "MON, OCT 26 · 7:15 PM", formatDate: () => "MON, OCT 26", halftimeCountdown,
  });
  return { updateGame, elements, querySelector };
}

const game = {
  state: "live", league: "nfl", homeAway: "away", period: 3, clock: "8:42", status: "3rd Quarter",
  selectedTeam: { id: "6" }, opponent: { id: "21" }, venue: "Lincoln Financial Field", broadcasts: ["ESPN", "ABC"],
};

test("broadcast clock keeps regulation, halftime, and overtime readable without losing kickoff or TV details", () => {
  const { updateGame, elements, querySelector } = gameView();
  for (const [period, clock, status, expectedPeriod, expectedTime] of [
    [3, "8:42", "3rd Quarter", "Q3", "8:42"],
    [2, "0:00", "Halftime", "HALFTIME", null],
    [5, "3:00", "Overtime", "OT1", "3:00"],
    [6, null, "Overtime", "OT2", null],
  ]) {
    updateGame({ ...game, period, clock, status });
    assert.equal(elements.gameClock.hidden, false);
    assert.equal(elements.gameClock.children[0].className, "clock-period");
    assert.equal(elements.gameClock.children[0].textContent, expectedPeriod);
    assert.equal(elements.gameClock.children[1]?.textContent ?? null, expectedTime);
    if (expectedTime) assert.equal(elements.gameClock.children[1].className, "clock-time");
    assert.equal(elements.gameLabel.textContent, "MON, OCT 26 · 7:15 PM");
    assert.equal(querySelector("#game-broadcast").textContent, "ESPN / ABC");
  }
  for (const state of ["final", "scheduled"]) {
    updateGame({ ...game, state });
    assert.equal(elements.gameClock.hidden, true);
    assert.equal(elements.gameClock.textContent, "");
  }
});

test("kickoff times use the configured timezone without displaying a timezone abbreviation", () => {
  const formatterSource = source.slice(source.indexOf("function formatKickoff("), source.indexOf("function kickoffText("));
  const formatTime = runInNewContext(`${formatterSource}; formatTime`, { timeZone: "America/Chicago" });
  assert.equal(formatTime("2026-01-15T01:15:00Z"), "7:15 PM");
  assert.equal(formatTime("2026-07-15T00:15:00Z"), "7:15 PM");
});

test("NCAAW clock uses quarters and period-five overtime while NCAAM still uses halves", () => {
  const { updateGame, elements } = gameView();
  for (const [league, period, status, expected] of [
    ["womens-college-basketball", 1, "1st Quarter", "Q1"],
    ["womens-college-basketball", 2, "Halftime", "HALFTIME"],
    ["womens-college-basketball", 3, "3rd Quarter", "Q3"],
    ["womens-college-basketball", 4, "4th Quarter", "Q4"],
    ["womens-college-basketball", 5, "Overtime", "OT1"],
    ["womens-college-basketball", 6, "Overtime", "OT2"],
    ["mens-college-basketball", 1, "1st Half", "1ST HALF"],
    ["mens-college-basketball", 2, "2nd Half", "2ND HALF"],
    ["mens-college-basketball", 3, "Overtime", "OT1"],
  ]) {
    updateGame({ ...game, sport: "basketball", league, period, status });
    assert.equal(elements.gameClock.children[0].textContent, expected);
    assert.equal(elements.gameClock.children[1]?.textContent ?? null, expected === "HALFTIME" ? null : game.clock);
  }
});

test("clock turns red only in the final two minutes of Q2 and Q4", () => {
  const { updateGame, elements } = gameView();
  for (const [period, clock, status, expected] of [
    [2, "2:01", "2nd Quarter", false],
    [2, "2:00", "2nd Quarter", true],
    [2, "0:32", "2nd Quarter", true],
    [4, "2:00", "4th Quarter", true],
    [4, "0:00", "4th Quarter", true],
    [4, "2:01", "4th Quarter", false],
    [1, "0:32", "1st Quarter", false],
    [3, "0:32", "3rd Quarter", false],
    [5, "0:32", "Overtime", false],
    [2, "0:00", "Halftime", false],
    [2, "invalid", "2nd Quarter", false],
    [4, null, "4th Quarter", false],
  ]) {
    updateGame({ ...game, period, clock, status });
    assert.equal(elements.gameClock.children[1]?.classList.contains("is-two-minute-warning") ?? false,
      expected, `${period}: ${clock} (${status})`);
  }
});

test("clock uses the score color and shares the fourth-down warning red", async () => {
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.clock-time\s*\{[^}]*color: #f5f4eb;/);
  assert.match(css, /\.score-number\s*\{[^}]*color: #f5f4eb;/);
  assert.match(css, /\.clock-time\.is-two-minute-warning, \.down-distance\.is-fourth-down\s*\{ color: #f56367; \}/);
});

test("a reported halftime marker shows the break timer without an estimate label", () => {
  const { updateGame, elements } = gameView();
  updateGame({ ...game, period: 2, clock: "0:00", status: "Halftime",
    halftimeStartedAt: new Date(Date.now() - 17_000).toISOString() });
  assert.match(elements.gameClock.children[1].textContent, /^12:4[23]$/);
  assert.equal(elements.gameClock.children.length, 2);
  assert.equal(elements.gameClock.children[1].classList.contains("is-two-minute-warning"), false);
});

test("neutral-site team labels identify designated sides rather than claiming a home stadium", () => {
  const { updateGame, querySelector } = gameView();
  updateGame({ ...game, neutralSite: true });
  assert.equal(querySelector("#away-side").textContent, "DESIGNATED AWAY");
  assert.equal(querySelector("#home-side").textContent, "DESIGNATED HOME");
  updateGame(game);
  assert.equal(querySelector("#away-side").textContent, "AWAY");
  assert.equal(querySelector("#home-side").textContent, "HOME");
});

test("Next Up names both full teams in away-at-home order and badges the TV channel", () => {
  const { updateGame, elements, querySelector } = gameView();
  const upcoming = {
    state: "scheduled", homeAway: "home",
    selectedTeam: { id: "MIZ", name: "Missouri Tigers", mascot: "Tigers", shortName: "Missouri", abbreviation: "MIZ" },
    opponent: { id: "TEX", name: "Texas Longhorns", mascot: "Longhorns", shortName: "Texas", abbreviation: "TEX" },
    broadcasts: ["Fox"],
    matchupPredictor: { selectedTeam: 45, opponent: 55, source: "ESPN Analytics" },
  };
  updateGame({ ...game, state: "final" }, upcoming);

  assert.equal(elements.nextOpponent.textContent, "Texas Longhorns @ Missouri Tigers");
  assert.equal(elements.nextDetail.children[0].textContent, "MON, OCT 26 · 7:15 PM");
  assert.equal(elements.nextDetail.children[1].textContent, "·");
  assert.equal(elements.nextDetail.children[2].className, "broadcast-badge");
  assert.equal(elements.nextDetail.children[2].textContent, "Fox");
  assert.equal(querySelector("#next-predictor").textContent, "Win chance: MIZ 45.0% · TEX 55.0%");
});

test("Next Up builds full names from team location and mascot when display names are missing", () => {
  const { updateGame, elements } = gameView();
  updateGame({ ...game, state: "final" }, {
    state: "scheduled", homeAway: "away",
    selectedTeam: { location: "Chicago", mascot: "Bears", shortName: "Bears" },
    opponent: { location: "Seattle", mascot: "Seahawks", shortName: "Seahawks" },
    broadcasts: [],
  });

  assert.equal(elements.nextOpponent.textContent, "Chicago Bears @ Seattle Seahawks");
  assert.equal(elements.nextDetail.children[2].textContent, "TBD");
});

for (const league of ["nfl", "college-football", "nba", "mens-college-basketball", "womens-college-basketball"]) {
  for (const route of ["favorites", "upcoming", "scores previous week", "scores current week", "scores future week"]) {
    test(`${league} ${route}: scheduled uses its own predictor, live uses its own probability, final advances`, () => {
      const { updateGame, elements, querySelector } = gameView(route === "favorites" ? null : { id: "opened" });
      const current = { ...game, league, homeAway: "home", state: "scheduled",
        selectedTeam: { id: "A", name: "Team A", abbreviation: "A" },
        opponent: { id: "B", name: "Team B", abbreviation: "B" }, broadcasts: ["ESPN"],
        matchupPredictor: { selectedTeam: 20, opponent: 80, source: "ESPN Analytics" } };
      const next = { ...current, opponent: { id: "C", name: "Team C", abbreviation: "C" },
        broadcasts: ["KUNP 16", "BlazerVision", "DAZN SAS"],
        matchupPredictor: { selectedTeam: 60, opponent: 40, source: "ESPN Analytics" } };
      updateGame(current, next);
      assert.equal(querySelector(".next-label").textContent, "MATCHUP");
      assert.equal(elements.nextOpponent.textContent, "Team B @ Team A");
      assert.equal(querySelector("#next-predictor").textContent, "Win chance: A 20.0% · B 80.0%");
      updateGame({ ...current, state: "live", liveWinProbability: { selectedTeam: 70, opponent: 30 } }, next);
      assert.equal(elements.nextOpponent.textContent, "Team B @ Team A");
      assert.equal(querySelector("#next-predictor").textContent, "Win probability: A 70.0% · B 30.0%");
      updateGame({ ...current, state: "final" }, next);
      assert.equal(querySelector(".next-label").textContent, "NEXT UP");
      assert.equal(elements.nextOpponent.textContent, "Team C @ Team A");
      assert.equal(querySelector("#next-predictor").textContent, "Win chance: A 60.0% · C 40.0%");
      assert.equal(elements.nextDetail.children[2].title, "KUNP 16 / BlazerVision / DAZN SAS");
      updateGame({ ...current, state: "final" }, null);
      assert.equal(elements.nextOpponent.textContent, "NO NEXT GAME LISTED");
      assert.equal(querySelector("#next-predictor").textContent, "Win chance: no game listed");
    });
  }
}

test("the live matchup win probability refreshes with each field update", () => {
  const { updateGame, querySelector } = gameView();
  const liveGame = {
    ...game,
    state: "live",
    homeAway: "home",
    selectedTeam: { id: "CHI", abbreviation: "CHI", color: "#C83803" },
    opponent: { id: "SEA", abbreviation: "SEA", color: "#002244" },
    matchupPredictor: { selectedTeam: 20, opponent: 80, source: "ESPN Analytics" },
  };
  const nextGame = {
    state: "scheduled", homeAway: "home", selectedTeam: { id: "next-home", name: "Home Team" },
    opponent: { id: "next-away", name: "Away Team" },
    matchupPredictor: { selectedTeam: 30, opponent: 70, source: "ESPN Analytics" },
  };

  updateGame({ ...liveGame, liveWinProbability: { selectedTeam: 64.9, opponent: 35.1, source: "ESPN Win Probability" } }, nextGame);
  assert.equal(querySelector("#next-predictor").textContent,
    "Win probability: CHI 64.9% · SEA 35.1%");

  updateGame({ ...liveGame, liveWinProbability: { selectedTeam: 58.2, opponent: 41.8, source: "ESPN Win Probability" } }, nextGame);
  assert.equal(querySelector("#next-predictor").textContent,
    "Win probability: CHI 58.2% · SEA 41.8%");
});

test("the fresh footer status keeps its update time without the ESPN DATA prefix", () => {
  const start = source.indexOf("function setFeedState(");
  const end = source.indexOf("\nlet refreshing", start);
  const setFeedStateSource = source.slice(start, end);
  const elements = { feedDot: element(), feedLabel: element() };
  const setFeedState = runInNewContext(`${setFeedStateSource}; setFeedState`, {
    elements, formatKickoff: () => "7:15 PM",
  });

  setFeedState("fresh", "2026-11-02T01:15:00Z");
  assert.equal(elements.feedLabel.textContent, "UPDATED 7:15 PM");
});

test("team headings use full NFL names while retaining college event rankings and complete records", () => {
  const { querySelector } = gameView();
  const teamSource = source.slice(source.indexOf("function rankedName("), source.indexOf("function renderNextDetails("));
  const renderTeam = runInNewContext(`${teamSource}; renderTeam`, {
    document: { querySelector }, selectedTeamId: "6", teamRecordLabel, setTeamLogo() {},
  });
  renderTeam("away", { id: "6", name: "Dallas Cowboys", location: "Dallas", record: { overall: "3-4" },
    divisionStanding: "2nd in NFC East", score: 17 }, "nfl");
  assert.equal(querySelector("#away-name").textContent, "Dallas Cowboys");
  assert.equal(querySelector("#away-score").textContent, "17");
  assert.equal(querySelector("#away-record").textContent, "3-4 · 2nd in NFC East");
  renderTeam("home", { id: "251", location: "Texas", rank: 19, rankSource: "ESPN event ranking",
    record: { overall: "5-2", conference: "2-2" }, conferenceName: "SEC", score: 24 }, "college-football");
  assert.equal(querySelector("#home-name").textContent, "#19 Texas");
  assert.equal(querySelector("#home-name").title, "ESPN event ranking");
  assert.equal(querySelector("#home-record").textContent, "5-2 (2-2 SEC)");
});

test("score possession footballs reserve space beside a shared, wider clock track", async () => {
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.score-readout\s*\{[^}]*grid-template-columns: 54px minmax\(0, 1fr\) var\(--clock-width\) minmax\(0, 1fr\) 54px;/);
  assert.match(css, /\.possession-ball\s*\{[^}]*width: 100%;[^}]*height: auto;/);
});

test("the broadcast layout preserves the boxed channel, full drive list, and complete leaders footer", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.match(html, /id="game-broadcast" class="broadcast-badge"/);
  assert.match(html, /id="drive-content" class="drive-content">\s*<ol id="recent-plays"/);
  assert.match(css, /\.drive-content\s*\{[^}]*min-height: 0;[^}]*overflow-y: auto;/);
  assert.match(css, /\.gamecast-layout\s*\{[^}]*flex: 0 1 550px;[^}]*min-height: 0;/);
  assert.match(css, /\.gamecast-layout\s*\{[^}]*grid-template-columns: minmax\(0, 2fr\) minmax\(0, 1fr\);/);
  assert.doesNotMatch(html, /field-heading|field-direction|field-legend|field-drive-caption|THE FIELD/);
  assert.doesNotMatch(source, /#field-direction/);
  assert.match(css, /\.footer-bar\s*\{[^}]*flex: 1 0 0;/);
  assert.match(css, /#next-detail\s*\{[^}]*flex-wrap: nowrap;/,
    "multiple TV channels must not create another footer line");
  assert.match(css, /#next-detail \.broadcast-badge\s*\{[^}]*min-width: 0;[^}]*overflow: hidden;[^}]*text-overflow: ellipsis;[^}]*white-space: nowrap;/,
    "the channel badge shrinks with an ellipsis instead of pushing the updated status off screen");
  assert.match(css, /\.game-meta #game-broadcast\s*\{[^}]*min-width: 0;[^}]*overflow: hidden;[^}]*text-overflow: ellipsis;[^}]*white-space: nowrap;/,
    "long header TV listings must not increase the scoreboard height either");
  assert.match(source, /const plays = selected \? \[\.\.\.selected\.plays\]\.reverse\(\)/);
  assert.match(source, /game\.sport === "basketball" \? \[\.\.\.\(game\.plays \?\? \[\]\)\]\.reverse\(\)/);
  for (const metric of ["attempts", "yards", "touchdowns", "interceptions", "fumbles"]) {
    assert.ok(source.includes(`leader?.${metric}`), `${metric} remains in the game-leader renderer`);
  }
});
