import test from "node:test";
import assert from "node:assert/strict";
import { getScoreboard } from "../src/espn.js";
import { createGameBrowser } from "../src/game-browser.js";
import { enrichGame } from "../src/gamecast.js";
import { normalizeGame } from "../src/scoreboard.js";
import { teamStats } from "../src/team-stats.js";
import { teamRecordLabel } from "../public/team-record.js";

const response = (data) => ({ ok: true, json: async () => data });
const unavailable = () => ({ ok: false, status: 503 });
const now = new Date("2026-11-06T18:00:00Z");

function matchup(groupId, state = "pre") {
  return { id: "401856743", date: "2026-11-07T17:00Z", season: { year: 2026 },
    competitions: [{ date: "2026-11-07T17:00Z", status: { type: { state } },
      competitors: [
        { homeAway: "away", team: { id: "251", displayName: "Texas Longhorns", location: "Texas", name: "Longhorns", groups: { id: groupId } } },
        { homeAway: "home", team: { id: "142", displayName: "Missouri Tigers", location: "Missouri", name: "Tigers", groups: { id: groupId } } },
      ].map((competitor) => ({ ...competitor, record: [{ type: "total", summary: "6-2" }, { type: "vsconf", summary: "3-2" }] })),
    }] };
}

async function load(view, league, game, fetchImpl) {
  if (view === "scores") return createGameBrowser({ fetchImpl, now: () => now.getTime() }).watch(league, game.id);
  return getScoreboard({ config: { league, teamKey: "251", timeZone: "America/Chicago" }, now, fetchImpl });
}

for (const view of ["favorites", "scores"]) {
  for (const [league, sport, groupId] of [["college-football", "football", "8"], ["mens-college-basketball", "basketball", "23"], ["womens-college-basketball", "basketball", "23"]]) {
    test(`${view}: ${league} resolves both SEC record labels using the correct sport and caches lookups`, async () => {
      const game = matchup(groupId);
      const calls = [];
      const fetchImpl = async (url) => {
        calls.push(url);
        if (url.includes("/summary?")) return response({ header: game });
        if (url.includes("/schedule?")) return response({ team: { id: "251" }, events: [game] });
        if (url.includes("/groups/")) {
          assert.equal(url, `https://sports.core.api.espn.com/v2/sports/${sport}/leagues/${league}/groups/${groupId}`);
          return response({ id: groupId, isConference: true, shortName: "SEC" });
        }
        const team = game.competitions[0].competitors.find((c) => url.endsWith(`/teams/${c.team.id}`))?.team;
        assert.ok(team, `Unexpected URL: ${url}`);
        return response({ team });
      };
      const result = await load(view, league, game, fetchImpl);
      for (const team of [result.spotlight.selectedTeam, result.spotlight.opponent]) {
        assert.equal(team.conferenceName, "SEC");
        assert.equal(teamRecordLabel(team, league), "6-2 (3-2 SEC)");
      }
      assert.equal(result.spotlight.fieldConference?.name ?? null, league === "college-football" ? "SEC" : null);
      await load(view, league, game, fetchImpl);
      assert.equal(calls.filter((url) => url.includes("/groups/")).length, 1);
      assert.equal(calls.filter((url) => /\/teams\/\d+$/.test(url)).length, 2);
    });
  }
  for (const league of ["nfl", "nba"]) {
    test(`${view}: ${league} retains league-specific standings instead of college conference records`, async () => {
      const game = matchup(undefined);
      const standing = league === "nfl" ? "2nd in NFC East" : "5th in Western Conference";
      const fetchImpl = async (url) => {
        if (url.includes("/summary?")) return response({ header: game });
        if (url.includes("/schedule?")) return response({ team: { id: "251" }, events: [game] });
        const team = game.competitions[0].competitors.find((c) => url.endsWith(`/teams/${c.team.id}`))?.team;
        assert.ok(team, `Unexpected URL: ${url}`);
        return response({ team: { ...team, standingSummary: standing } });
      };
      const result = await load(view, league, game, fetchImpl);
      for (const team of [result.spotlight.selectedTeam, result.spotlight.opponent]) {
        assert.equal(teamRecordLabel(team, league), `6-2 · ${standing}`);
      }
      assert.equal(result.spotlight.fieldConference, null);
    });
  }
}

for (const league of ["college-football", "mens-college-basketball", "womens-college-basketball"]) {
  test(`${league}: subdivision-only metadata uses schedule membership for both competitors`, async () => {
    const groupId = league === "college-football" ? "8" : "23";
    const game = matchup("90");
    const fetchImpl = async (url) => {
      if (url.includes("/summary?")) return response({ header: game });
      if (url.endsWith("/groups/90")) return response({ id: "90", isConference: false, name: "Division I" });
      if (url.endsWith(`/groups/${groupId}`)) return response({ id: groupId, isConference: true, shortName: "SEC" });
      const id = url.match(/\/teams\/(\d+)/)?.[1];
      if (url.endsWith("/schedule")) return response({ team: { id, groups: { id: groupId } } });
      const team = game.competitions[0].competitors.find((c) => c.team.id === id)?.team;
      return response({ team });
    };
    const result = await load("scores", league, game, fetchImpl);
    for (const team of [result.spotlight.selectedTeam, result.spotlight.opponent]) {
      assert.equal(team.conferenceId, groupId);
      assert.equal(teamRecordLabel(team, league), "6-2 (3-2 SEC)");
    }
  });
}

test("missing conference data stays generic during outages and recovers after backoff", async (t) => {
  let time = now.getTime(), offline = true;
  t.mock.method(Date, "now", () => time);
  const game = matchup("8");
  const browser = createGameBrowser({ now: () => time, fetchImpl: async (url) => {
    if (url.includes("/summary?")) return response({ header: game });
    if (url.endsWith("/groups/8") && !offline) return response({ id: "8", isConference: true, shortName: "SEC" });
    return unavailable();
  } });
  const first = await browser.watch("college-football", game.id);
  assert.equal(teamRecordLabel(first.spotlight.selectedTeam, "college-football"), "6-2 (3-2 Conf.)");
  offline = false;
  time += 60_001;
  const recovered = await browser.watch("college-football", game.id);
  assert.equal(teamRecordLabel(recovered.spotlight.selectedTeam, "college-football"), "6-2 (3-2 SEC)");
});

test("Scores resolves each opponent's own conference without replacing historical records", async () => {
  const game = matchup("8", "post");
  game.competitions[0].competitors[1].team.groups = { id: "1" };
  const browser = createGameBrowser({ fetchImpl: async (url) => {
    if (url.includes("/summary?")) return response({ header: game });
    if (url.includes("/groups/")) {
      const id = url.split("/").at(-1);
      return response({ id, isConference: true, shortName: id === "8" ? "SEC" : "ACC" });
    }
    const team = game.competitions[0].competitors.find((c) => url.endsWith(`/teams/${c.team.id}`))?.team;
    return response({ team: { ...team, record: { items: [{ type: "total", summary: "9-0" }, { type: "vsconf", summary: "5-0" }] } } });
  } });
  const result = await browser.watch("college-football", game.id);
  assert.equal(teamRecordLabel(result.spotlight.selectedTeam, "college-football"), "6-2 (3-2 ACC)");
  assert.equal(teamRecordLabel(result.spotlight.opponent, "college-football"), "6-2 (3-2 SEC)");
});

for (const league of ["nfl", "nba"]) {
  test(`Scores: ${league} can fill omitted standings from the league table`, async () => {
    const game = matchup(undefined);
    const ids = ["251", "142", ...Array.from({ length: league === "nfl" ? 2 : 13 }, (_, i) => String(i + 1))];
    const standings = { entries: ids.map((id, i) => ({ team: { id }, stats: [{ name: "playoffSeed", value: i + 1 }] })) };
    const calls = [];
    const browser = createGameBrowser({ fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes("/summary?")) return response({ header: game });
      if (url.includes("/standings?")) return response({ season: { year: 2026 }, children: league === "nfl"
        ? [{ children: [{ name: "NFC East", isConference: false, standings }] }]
        : [{ name: "Western Conference", isConference: true, standings }] });
      return unavailable();
    } });
    const { spotlight } = await browser.watch(league, game.id);
    const place = league === "nfl" ? "NFC East" : "Western Conference";
    assert.equal(teamRecordLabel(spotlight.selectedTeam, league), `6-2 · 2nd in ${place}`);
    assert.equal(teamRecordLabel(spotlight.opponent, league), `6-2 · 1st in ${place}`);
    assert.equal(calls.filter((url) => url.includes("/standings?")).length, 1);
  });
}

test("basketball summaries preserve schedule conference identity when summary groups are omitted", () => {
  const event = matchup("23");
  for (const c of event.competitions[0].competitors) c.team.groups = { id: "23", isConference: true, shortName: "SEC" };
  const game = normalizeGame(event, { league: "mens-college-basketball", teamId: "251" });
  const summary = structuredClone(event);
  for (const c of summary.competitions[0].competitors) delete c.team.groups;
  const updated = enrichGame(game, { header: summary });
  assert.equal(updated.selectedTeam.conferenceId, "23");
  assert.equal(updated.opponent.conferenceName, "SEC");
});

test("conference names can use a verified full name, but never an unverified subdivision name", () => {
  assert.equal(teamStats({ team: { groups: { id: "23", isConference: true, name: "Southeastern Conference" } } }).conferenceName,
    "Southeastern Conference");
  assert.equal(teamStats({ team: { groups: { id: "90", isConference: false, name: "Division I" } } }).conferenceName, null);
});
