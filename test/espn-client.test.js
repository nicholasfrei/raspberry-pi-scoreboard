import test from "node:test";
import assert from "node:assert/strict";
import { createEspnClient, getEspnClient } from "../src/espn-client.js";

const url = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=123";
const response = (data) => ({ ok: true, json: async () => data });

test("shared raw requests deduplicate in flight, isolate consumers and expire from fetch start", async () => {
  let time = 0, calls = 0, release;
  const client = createEspnClient({ now: () => time, fetchImpl: async () => {
    calls++;
    await new Promise((resolve) => { release = resolve; });
    return response({ nested: { score: calls } });
  } });
  const first = client.request(url), concurrent = client.request(url);
  await Promise.resolve();
  assert.equal(calls, 1);
  time = 7_000;
  release();
  const [a, b] = await Promise.all([first, concurrent]);
  assert.equal(a.expiresAt, 9_000);
  a.data.nested.score = 99;
  assert.equal(b.data.nested.score, 1);
  time = 8_999;
  assert.equal((await client.request(url)).data.nested.score, 1);
  time = 9_000;
  const next = client.request(url);
  await Promise.resolve();
  assert.equal(calls, 2);
  release();
  await next;
});

test("a shorter freshness policy cannot inherit another consumer's long TTL", async () => {
  let time = 0, calls = 0;
  const client = createEspnClient({ now: () => time, fetchImpl: async () => response({ calls: ++calls }) });
  await client.request(url, { ttlMs: 60_000 });
  time = 15_000;
  await client.request(url, { ttlMs: 10_000 });
  assert.equal(calls, 2);
});

test("outages back off per resource, share the retry deadline, cap at a minute and reset after recovery", async () => {
  let time = 0, calls = 0, offline = true;
  const client = createEspnClient({ now: () => time, random: () => 0, fetchImpl: async () => {
    calls++;
    if (offline) throw new Error("offline");
    return response({ score: 7 });
  } });
  for (const delay of [5_000, 10_000, 20_000, 40_000, 60_000, 60_000]) {
    await assert.rejects(client.request(url), (error) => error.retryAt === time + delay);
    const before = calls;
    await assert.rejects(client.request(url), /offline/);
    assert.equal(calls, before);
    time += delay;
  }
  offline = false;
  assert.equal((await client.request(url)).data.score, 7);
  time += 10_000;
  offline = true;
  await assert.rejects(client.request(url), (error) => error.retryAt === time + 5_000);
  offline = false;
  assert.equal((await client.request(`${url}4`)).data.score, 7, "a failed game cannot block another game");
});

test("HTTP errors, invalid JSON and invalid shapes back off instead of poisoning successful raw data", async () => {
  for (const fail of [() => ({ ok: false, status: 503 }),
    () => ({ ok: true, json: async () => { throw new SyntaxError("invalid JSON"); } }),
    () => response({ wrong: true })]) {
    let time = 0, calls = 0, broken = false;
    const client = createEspnClient({ now: () => time, random: () => 0, fetchImpl: async () => {
      calls++;
      return broken ? fail() : response({ score: 7 });
    } });
    const options = { validate(data) { if (!Number.isFinite(data.score)) throw new Error("Invalid score"); } };
    await client.request(url, options);
    time = 10_000;
    broken = true;
    await assert.rejects(client.request(url, options));
    await assert.rejects(client.request(url, options));
    assert.equal(calls, 2, "expired raw data is never quietly returned as fresh");
    time += 5_000;
    broken = false;
    assert.equal((await client.request(url, options)).data.score, 7);
  }
});

test("raw feed caches expire at countdown and pregame boundaries", async () => {
  const kickoff = Date.parse("2026-11-08T18:00:00Z");
  for (const boundary of [kickoff - 24 * 60 * 60_000, kickoff - 5 * 60_000]) {
    let time = boundary - 1000, calls = 0;
    const client = createEspnClient({ now: () => time, fetchImpl: async () => {
      calls++;
      return response({ events: [{ date: new Date(kickoff).toISOString(), competitions: [{ status: { type: { state: "pre" } } }] }] });
    } });
    assert.equal((await client.request(url)).expiresAt, boundary);
    time = boundary;
    await client.request(url);
    assert.equal(calls, 2);
  }
});

test("cache keys preserve seasons/leagues, canonicalize query order and bound retained resources", async () => {
  let calls = 0;
  const fetchImpl = async () => response({ calls: ++calls });
  const client = createEspnClient({ fetchImpl, maxEntries: 2 });
  await client.request(`${url}&season=2026`);
  await client.request(url.replace("event=123", "season=2026&event=123"));
  assert.equal(calls, 1);
  await client.request(`${url}&season=2027`);
  await client.request(url.replace("/nfl/", "/college-football/"));
  await client.request(`${url}&season=2026`);
  assert.equal(calls, 4, "evicted resources reload, without borrowing a different league or season");
  const clock = () => 0;
  assert.equal(getEspnClient(fetchImpl, clock), getEspnClient(fetchImpl, clock));
  assert.notEqual(getEspnClient(fetchImpl, clock), getEspnClient(fetchImpl, () => 0));
});
