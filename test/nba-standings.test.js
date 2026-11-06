import test from "node:test";
import assert from "node:assert/strict";
import { getNbaConferenceStandings } from "../src/nba-standings.js";

function conference(name, prefix, isConference = true) {
  return { name, isConference, standings: { entries: Array.from({ length: 15 }, (_, index) => ({
    team: { id: String(prefix + index + 1) },
    stats: [{ name: "playoffSeed", value: index + 1 }],
  })).reverse() } };
}

function payload({ season = 2027, children = [conference("Eastern Conference", 100), conference("Western Conference", 200)] } = {}) {
  return { season: { year: season }, children };
}

test("NBA conference places use ESPN's position field, not entry order", async () => {
  const result = await getNbaConferenceStandings(2027, async (url) => {
    assert.match(url, /\/basketball\/nba\/standings\?season=2027/);
    return { ok: true, json: async () => payload() };
  });
  assert.equal(result.get("205"), "5th in Western Conference");
  assert.equal(result.get("211"), "11th in Western Conference");
  assert.equal(result.get("115"), "15th in Eastern Conference");
});

test("invalid seasons, incomplete conferences, and duplicate teams do not produce places", async () => {
  const invalid = [
    payload({ season: 2026 }),
    payload({ children: [conference("Central Division", 200)] }),
    payload({ children: [conference("Western Conference", 200, false)] }),
    payload({ children: [{ ...conference("Western Conference", 200), standings: { entries: Array(14).fill({ team: { id: "201" }, stats: [{ name: "playoffSeed", value: 1 }] }) } }] }),
    payload({ children: [{ ...conference("Western Conference", 200), standings: { entries: Array.from({ length: 15 }, (_, i) => ({ team: { id: String(i === 14 ? 214 : 201 + i) }, stats: [{ name: "playoffSeed", value: i === 14 ? 1 : i + 1 }] })) } }] }),
  ];
  for (const data of invalid) {
    const result = await getNbaConferenceStandings(2027, async () => ({ ok: true, json: async () => data }));
    assert.equal(result.size, 0);
  }
});

test("NBA standings outages preserve cached data without mixing seasons", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  let available = true;
  const fetchImpl = async () => ({ ok: available, json: async () => payload() });
  assert.equal((await getNbaConferenceStandings(2027, fetchImpl)).get("201"), "1st in Western Conference");
  available = false;
  now += 61_000;
  assert.equal((await getNbaConferenceStandings(2027, fetchImpl)).get("201"), "1st in Western Conference");
  assert.equal((await getNbaConferenceStandings(2028, fetchImpl)).size, 0);
});
