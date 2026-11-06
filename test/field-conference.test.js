import test from "node:test";
import assert from "node:assert/strict";
import { getFieldConference, getScoreboard } from "../src/espn.js";

const utah = { id: "254", displayName: "Utah Utes", location: "Utah", name: "Utes" };
const away = { id: "8", displayName: "Arkansas Razorbacks", location: "Arkansas", name: "Razorbacks" };
const game = { league: "college-football", homeAway: "away", selectedTeam: away,
  opponent: { ...utah, conferenceId: "9", conferenceName: "Pac-12" } };
const group = (id, name = "Big 12") => ({ id, isConference: true, name, shortName: name });
const response = (data) => ({ ok: true, json: async () => data });

test("the home team's current conference wins over old event membership and refreshes after realignment", async (t) => {
  let now = Date.now(), conferenceId = "4";
  t.mock.method(Date, "now", () => now);
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.endsWith("/teams/254")) return response({ team: { ...utah, groups: { id: conferenceId } } });
    if (url.includes("/groups/")) return response(group(conferenceId, conferenceId === "4" ? "Big 12" : "New Conference"));
    throw new Error(`Unexpected URL: ${url}`);
  };
  const conference = await getFieldConference(game, { fetchImpl });
  assert.equal(conference.id, "4");
  assert.equal(conference.name, "Big 12");
  assert.deepEqual(conference.logos, [
    "https://a.espncdn.com/i/teamlogos/ncaa_conf/500/4.png",
    "https://a.espncdn.com/i/teamlogos/ncaa_conf/500-dark/4.png",
  ]);
  assert.equal(game.opponent.conferenceName, "Pac-12", "historical event metadata is untouched");
  assert.deepEqual(await getFieldConference(game, { fetchImpl }), conference);
  assert.equal(calls.length, 2, "team and conference lookups are cached across polls");
  now += 24 * 60 * 60 * 1000 + 1;
  conferenceId = "99";
  const updated = await getFieldConference(game, { fetchImpl });
  assert.equal(updated.id, "99");
  assert.match(updated.logos[0], /\/99\.png$/);
  assert.equal(calls.length, 4);
});

test("subdivision metadata resolves the conference parent and prefers provider artwork", async () => {
  const fetchImpl = async (url) => url.includes("/teams/")
    ? response({ team: { ...utah, groups: { id: "100", isConference: false, parent: { id: "4" } } } })
    : response({ ...group("4"), logos: [{ href: "https://example.test/current-big12.png" }] });
  assert.equal((await getFieldConference({ ...game, homeAway: "home", selectedTeam: utah }, { fetchImpl })).logos[0],
    "https://example.test/current-big12.png");
});

test("current schedule metadata resolves conference membership when team metadata only identifies FBS", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push(url);
    if (url.endsWith("/teams/254/schedule")) {
      assert.equal(options.headers["user-agent"], "FootballScoreboard/0.3 (personal display)");
      return response({ team: { id: "254", groups: { id: "151", parent: { id: "80" } } } });
    }
    if (url.endsWith("/teams/254")) {
      return response({ team: { ...utah, groups: { id: "80", isConference: false, parent: { id: "90" } } } });
    }
    if (url.endsWith("/groups/90")) return response({ ...group("90", "Division I"), isConference: false });
    if (url.endsWith("/groups/151")) return response({
      id: "151", name: "American Conference", abbreviation: "American", shortName: "American", isConference: true,
    });
    throw new Error(`Unexpected URL: ${url}`);
  };
  const conference = await getFieldConference(game, { fetchImpl });
  assert.deepEqual(conference, {
    id: "151",
    name: "American",
    logos: [
      "https://a.espncdn.com/i/teamlogos/ncaa_conf/500/151.png",
      "https://a.espncdn.com/i/teamlogos/ncaa_conf/500-dark/151.png",
    ],
  });
  assert.ok(calls.includes("https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/254/schedule"));
  assert.ok(calls.includes("https://sports.core.api.espn.com/v2/sports/football/leagues/college-football/groups/151"));
  assert.ok(conference.logos.every((logo) => !logo.includes("/254.png")), "only conference CDN marks are used");
  const callCount = calls.length;
  assert.deepEqual(await getFieldConference(game, { fetchImpl }), conference);
  assert.equal(calls.length, callCount, "team, membership, and conference lookups are cached");
});

test("NFL, independents, absent affiliations and invalid groups never invent a conference mark", async () => {
  assert.equal(await getFieldConference({ ...game, league: "nfl" }, {
    fetchImpl: () => { throw new Error("NFL must not load college conferences"); },
  }), null);
  for (const groups of [undefined, { id: "4" }, { id: "../4" }]) {
    const conference = await getFieldConference(game, { fetchImpl: async (url) => url.includes("/teams/")
      ? response({ team: { ...utah, groups } }) : response({ ...group("4"), isConference: false }) });
    assert.equal(conference, null);
  }
  const independent = await getFieldConference(game, { fetchImpl: async (url) => url.includes("/teams/")
    ? response({ team: { ...utah, groups: { id: "18" } } })
    : response({ ...group("18", "FBS Independents"), abbreviation: "ind" }) });
  assert.deepEqual(independent.logos, []);
  assert.equal(await getFieldConference(game, { fetchImpl: async () => { throw new Error("Offline"); } }), null);
});

test("failed conference lookups back off and recover; a changed affiliation never inherits the old logo", async (t) => {
  let now = Date.now(), offline = false, conferenceId = "4", groupCalls = 0;
  t.mock.method(Date, "now", () => now);
  const fetchImpl = async (url) => {
    if (url.includes("/teams/")) return response({ team: { ...utah, groups: { id: conferenceId } } });
    groupCalls++;
    if (offline) throw new Error("Offline");
    return response(group(conferenceId));
  };
  const original = await getFieldConference(game, { fetchImpl });
  now += 24 * 60 * 60 * 1000 + 1;
  offline = true;
  assert.deepEqual(await getFieldConference(game, { fetchImpl }), original, "same conference survives an outage");
  await getFieldConference(game, { fetchImpl });
  assert.equal(groupCalls, 2, "failure is cached for a minute");
  now += 24 * 60 * 60 * 1000 + 1;
  conferenceId = "99";
  assert.equal(await getFieldConference(game, { fetchImpl }), null, "old conference art cannot cross affiliations");
  offline = false;
  now += 60_001;
  assert.equal((await getFieldConference(game, { fetchImpl })).id, "99");
});

test("the favorites feed paints the home opponent's current conference, not the selected away team's", async () => {
  const event = { id: "123", date: "2026-10-17T23:00Z", competitions: [{
    status: { type: { state: "post", detail: "Final" } },
    competitors: [{ homeAway: "away", team: away, score: "10" },
      { homeAway: "home", team: { ...utah, groups: { id: "9" } }, score: "20" }],
  }] };
  const result = await getScoreboard({ fetchImpl: async (url) => {
    if (url.includes("/schedule?")) return response({ events: [event] });
    if (url.includes("/summary?")) return response({ header: event });
    if (url.endsWith("/teams/254")) return response({ team: { ...utah, groups: { id: "4" } } });
    if (url.endsWith("/teams/8")) return response({ team: { ...away, groups: { id: "8" } } });
    const id = url.split("/").at(-1);
    return response(group(id, id === "4" ? "Big 12" : id === "8" ? "SEC" : "Pac-12"));
  } });
  assert.equal(result.spotlight.homeAway, "away");
  assert.equal(result.spotlight.fieldConference.name, "Big 12");
});
