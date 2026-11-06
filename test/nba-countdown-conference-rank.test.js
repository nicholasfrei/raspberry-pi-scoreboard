import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { getScoreboard } from "../src/espn.js";
import { createGameBrowser } from "../src/game-browser.js";
import { normalizeGame } from "../src/scoreboard.js";
import { enrichGame } from "../src/gamecast.js";
import { teamStats } from "../src/team-stats.js";
import { getNbaConferenceStandings } from "../src/nba-standings.js";
import { teamRecordLabel } from "../public/team-record.js";

const teams = {
  "20": { id: "20", location: "Philadelphia", name: "76ers", displayName: "Philadelphia 76ers", standingSummary: "1st in Atlantic Division" },
  "5": { id: "5", location: "Cleveland", name: "Cavaliers", displayName: "Cleveland Cavaliers", standingSummary: "2nd in Central Division" },
  "4": { id: "4", location: "Chicago", name: "Bulls", displayName: "Chicago Bulls", standingSummary: "4th in Central Division" },
};

// ESPN conference positions observed on November 6, 2026. Deliberately retain
// the provider's unsorted order; neither W-L records nor row order imply rank.
function standingsPayload() {
  return { season: { year: 2027 }, children: [{ name: "Eastern Conference", isConference: true,
    standings: { entries: [["4", 14], ["15", 15], ["19", 12], ["17", 13], ["30", 9],
      ["14", 10], ["11", 11], ["28", 5], ["5", 6], ["18", 7], ["27", 8],
      ["1", 4], ["8", 2], ["2", 3], ["20", 1]].map(([id, position]) => ({
      team: { id }, stats: [{ name: "playoffSeed", value: position }],
    })) } }] };
}

function scheduledEvent(id = "401909289", opponent = "5", date = "2026-11-07T00:00:00Z") {
  return { id, date, competitions: [{ date, status: { type: { state: "pre", detail: "Scheduled" } },
    competitors: [
      { homeAway: "away", team: { ...teams["20"] }, records: [{ type: "total", summary: "8-1" }] },
      { homeAway: "home", team: { ...teams[opponent] }, records: [{ type: "total", summary: opponent === "5" ? "4-4" : "1-7" }] },
    ] }] };
}

function fixtureFetch({ standings = standingsPayload, metadata = (id) => teams[id] } = {}) {
  const events = [scheduledEvent(), scheduledEvent("401909945", "4", "2026-11-08T20:30:00Z")];
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    let data;
    if (url.includes("/schedule?")) data = { team: teams["20"], season: { year: 2027 }, events };
    else if (url.includes("/summary?")) {
      const event = structuredClone(events.find((event) => url.endsWith(`event=${event.id}`)));
      for (const competitor of event.competitions[0].competitors) delete competitor.records;
      data = { header: { ...event, season: { year: 2027 } } };
    } else if (url.includes("/standings?")) data = standings();
    else if (url.includes("/teams/")) data = { team: metadata(url.split("/").at(-1)) };
    else throw new Error(`Unexpected URL: ${url}`);
    return { ok: true, json: async () => data };
  };
  return { fetchImpl, calls };
}

const config = { league: "nba", teamKey: "20", timeZone: "America/New_York" };
const now = new Date("2026-11-06T12:00:00Z");

test("NBA countdown header and next game receive actual conference positions alongside matchup records", async () => {
  const { fetchImpl, calls } = fixtureFetch();
  const scoreboard = await getScoreboard({ config, now, fetchImpl });
  assert.equal(scoreboard.season, 2027, "NBA uses the season-ending year, not the November calendar year");
  assert.equal(scoreboard.spotlight.state, "scheduled");
  assert.equal(teamRecordLabel(scoreboard.spotlight.selectedTeam, "nba"), "8-1 · 1st in Eastern Conference");
  assert.equal(teamRecordLabel(scoreboard.spotlight.opponent, "nba"), "4-4 · 6th in Eastern Conference");
  assert.equal(teamRecordLabel(scoreboard.nextGame.opponent, "nba"), "1-7 · 14th in Eastern Conference");
  assert.equal(calls.filter((url) => url.includes("/standings?season=2027")).length, 1);
  await getScoreboard({ config, now, fetchImpl });
  assert.equal(calls.filter((url) => url.includes("/standings?")).length, 1, "polls reuse the one-minute standings cache");
});

test("NBA scheduled header renderer displays both conference ranks and explains their current-data source", async () => {
  const { fetchImpl } = fixtureFetch();
  const { spotlight } = await getScoreboard({ config, now, fetchImpl });
  const source = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const nodes = new Map();
  const querySelector = (selector) => {
    if (!nodes.has(selector)) nodes.set(selector, { dataset: {}, classList: { toggle() {} } });
    return nodes.get(selector);
  };
  const renderTeam = runInNewContext(`${source.slice(source.indexOf("function rankedName("), source.indexOf("function renderPredictor("))}; renderTeam`, {
    document: { querySelector }, selectedTeamId: "20", teamRecordLabel, setTeamLogo() {},
  });
  renderTeam("away", spotlight.selectedTeam, "nba");
  renderTeam("home", spotlight.opponent, "nba");
  assert.equal(querySelector("#away-record").textContent, "8-1 · 1st in Eastern Conference");
  assert.equal(querySelector("#home-record").textContent, "4-4 · 6th in Eastern Conference");
  assert.match(querySelector("#home-record").title, /Current conference standing from ESPN/);
});

test("NBA scheduled games opened from Scores receive the same conference ranks as favorite countdowns", async () => {
  const { fetchImpl } = fixtureFetch();
  const browser = createGameBrowser({ fetchImpl, now: () => now.getTime() });
  // Watch summaries may omit event W-L records; current team metadata is the
  // permitted fallback for scheduled games, not a source for historical records.
  const { fetchImpl: watchedFetch } = fixtureFetch({ metadata: (id) => ({ ...teams[id], record: { items: [
    { type: "total", summary: id === "20" ? "8-1" : "4-4" },
  ] } }) });
  const watchedBrowser = createGameBrowser({ fetchImpl: watchedFetch, now: () => now.getTime() });
  const result = await watchedBrowser.watch("nba", "401909289");
  assert.equal(result.spotlight.state, "scheduled");
  assert.equal(teamRecordLabel(result.spotlight.selectedTeam, "nba"), "4-4 · 6th in Eastern Conference");
  assert.equal(teamRecordLabel(result.spotlight.opponent, "nba"), "8-1 · 1st in Eastern Conference");
  const withoutRecords = await browser.watch("nba", "401909289");
  assert.equal(withoutRecords.spotlight.opponent.conferenceStanding, "1st in Eastern Conference");
});

test("NBA conference metadata excludes division places, college ranks, and invalid ordinal positions", () => {
  for (const standingSummary of ["1st in Atlantic Division", "2nd in Central Division", "1st in Eastern", "16th in Eastern Conference", "11st in Eastern Conference", "#1"]) {
    assert.equal(teamStats({ team: { standingSummary } }, "nba").conferenceStanding, null);
  }
  assert.equal(teamStats({ standingSummary: "  11th  in Western Conference " }, "nba").conferenceStanding, "11th in Western Conference");
  assert.equal(teamStats({ standingSummary: "1st in Eastern Conference" }, "mens-college-basketball").conferenceStanding, null);
});

test("NBA conference metadata survives summary omissions without substituting a division position", () => {
  const event = scheduledEvent();
  event.competitions[0].competitors[0].team.standingSummary = "1st in Eastern Conference";
  const game = normalizeGame(event, { teamId: "20", league: "nba" });
  const summary = scheduledEvent();
  assert.equal(enrichGame(game, { header: summary }).selectedTeam.conferenceStanding, "1st in Eastern Conference");
  summary.competitions[0].competitors[0].team.standingSummary = "2nd in Eastern Conference";
  assert.equal(enrichGame(game, { header: summary }).selectedTeam.conferenceStanding, "2nd in Eastern Conference");
});

test("NBA metadata fallback refreshes conference ranks after a minute without altering matchup W-L", async (t) => {
  let clock = now.getTime();
  t.mock.method(Date, "now", () => clock);
  let place = "1st";
  const { fetchImpl, calls } = fixtureFetch({
    standings: () => { throw new Error("Standings unavailable"); },
    metadata: (id) => ({ ...teams[id], standingSummary: `${place} in Eastern Conference` }),
  });
  const first = await getScoreboard({ config, now, fetchImpl });
  assert.equal(teamRecordLabel(first.spotlight.selectedTeam, "nba"), "8-1 · 1st in Eastern Conference");
  place = "2nd";
  clock += 61_000;
  const second = await getScoreboard({ config, now, fetchImpl });
  assert.equal(teamRecordLabel(second.spotlight.selectedTeam, "nba"), "8-1 · 2nd in Eastern Conference");
  assert.equal(calls.filter((url) => url.endsWith("/teams/20")).length, 2);
});

test("NBA incomplete standings refresh preserves verified same-season places only", async (t) => {
  let clock = now.getTime();
  t.mock.method(Date, "now", () => clock);
  let data = standingsPayload();
  const fetchImpl = async () => ({ ok: true, json: async () => data });
  assert.equal((await getNbaConferenceStandings(2027, fetchImpl)).get("20"), "1st in Eastern Conference");
  data = { season: { year: 2027 }, children: [] };
  clock += 61_000;
  assert.equal((await getNbaConferenceStandings(2027, fetchImpl)).get("20"), "1st in Eastern Conference");
  assert.equal((await getNbaConferenceStandings(2028, fetchImpl)).size, 0);
});

test("NBA unavailable conference positions remain absent rather than inferred from records or divisions", async () => {
  const { fetchImpl } = fixtureFetch({ standings: () => { throw new Error("Standings unavailable"); } });
  const { spotlight } = await getScoreboard({ config, now, fetchImpl });
  assert.equal(teamRecordLabel(spotlight.selectedTeam, "nba"), "8-1");
  assert.equal(teamRecordLabel(spotlight.opponent, "nba"), "4-4");
});
