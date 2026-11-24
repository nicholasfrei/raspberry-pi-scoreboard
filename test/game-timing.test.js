import test from "node:test";
import assert from "node:assert/strict";
import { kickoffCountdown, halftimeCountdown, needsRapidRefresh, nextRefreshDelay, createRefreshLoop } from "../public/game-timing.js";
import { createScoreboardCache } from "../src/scoreboard-cache.js";

const kickoff = Date.parse("2026-10-31T23:45:00Z");
const game = { state: "scheduled", kickoffAt: new Date(kickoff).toISOString() };
const payload = (spotlight = game, nextGame = null) => ({ spotlight, nextGame });

test("halftime estimates from ESPN's end-of-half play, per league, and stops at zero", () => {
  const start = Date.parse("2026-10-30T01:45:53Z");
  for (const [league, minutes] of [["nfl", 13], ["college-football", 20]]) {
    const half = { state: "live", status: "Halftime", period: 2, league, halftimeStartedAt: new Date(start).toISOString() };
    assert.equal(halftimeCountdown(half, start), `${minutes}:00`);
    assert.equal(halftimeCountdown(half, start + 17_000), `${String(minutes - 1).padStart(2, "0")}:43`);
    assert.equal(halftimeCountdown(half, start + minutes * 60_000), "00:00");
    assert.equal(halftimeCountdown(half, start + (minutes + 5) * 60_000), "00:00");
    for (const change of [{ status: "End of 1st Quarter" }, { period: 3 }, { state: "final" },
      { halftimeStartedAt: null }, { halftimeStartedAt: "invalid" }]) {
      assert.equal(halftimeCountdown({ ...half, ...change }, start + 1000), null);
    }
    assert.equal(halftimeCountdown(half, start - 60_001), null);
  }
});

test("countdown starts at exactly 24 hours, ticks in HH:MM:SS, and clamps at zero", () => {
  for (const [remaining, expected] of [
    [86_400_001, null], [86_400_000, "24:00:00"], [86_399_000, "23:59:59"],
    [3_661_000, "01:01:01"], [60_000, "00:01:00"], [1, "00:00:01"],
    [0, "00:00:00"], [-600_000, "00:00:00"],
  ]) assert.equal(kickoffCountdown(game, kickoff - remaining), expected);
});

test("only confirmed, scheduled kickoffs get countdowns; live/final/exceptional/TBD dates do not", () => {
  for (const value of [null, { ...game, timeTbd: true }, { ...game, kickoffAt: null },
    { ...game, kickoffAt: "bad date" }, ...["live", "final", "unknown"].map((state) => ({ ...game, state }))]) {
    assert.equal(kickoffCountdown(value, kickoff - 1000), null);
  }
});

test("rapid refresh starts five minutes before kickoff, including a next game behind a final", () => {
  assert.equal(needsRapidRefresh(payload(), kickoff - 300_001), false);
  assert.equal(needsRapidRefresh(payload(), kickoff - 300_000), true);
  assert.equal(nextRefreshDelay(payload(), kickoff - 301_000), 1000);
  assert.equal(nextRefreshDelay(payload(), kickoff - 300_000), 10_000);
  assert.equal(nextRefreshDelay(payload({ state: "final" }, game), kickoff - 1), 10_000);
  assert.equal(nextRefreshDelay(payload(), kickoff + 3_600_000), 10_000, "overdue pregame keeps checking until provider confirms play");
  assert.equal(nextRefreshDelay(payload(), kickoff - 86_401_000), 1000, "wake at the 24-hour display boundary");
});

test("favorite game countdown boundaries wake the existing refresh loop without rapid polling", () => {
  const favorite = { state: "scheduled", kickoffAt: new Date(kickoff).toISOString() };
  assert.equal(nextRefreshDelay({ ...payload(null, null), favoriteGames: [favorite] }, kickoff - 86_401_000), 1000);
  assert.equal(nextRefreshDelay({ ...payload(null, null), favoriteGames: [favorite] }, kickoff - 300_000), 300_000);
});

test("all live periods and temporary delays stay fast; finals, canceled games and TBD stay normal", () => {
  for (const period of [1, 2, 3, 4, 5, 6, 8]) {
    assert.equal(nextRefreshDelay(payload({ ...game, state: "live", period }), kickoff + 24 * 3_600_000), 10_000);
  }
  for (const status of ["Halftime", "End of 3rd Quarter"]) {
    assert.equal(nextRefreshDelay(payload({ ...game, state: "live", status }), kickoff), 10_000);
  }
  for (const status of ["Delayed", "Suspended"]) {
    assert.equal(nextRefreshDelay(payload({ ...game, state: "unknown", status }), kickoff), 10_000);
  }
  for (const value of [null, { ...game, state: "final" }, { ...game, timeTbd: true },
    { ...game, state: "unknown", status: "Postponed" }, { ...game, state: "unknown", status: "Canceled" }]) {
     assert.equal(nextRefreshDelay(payload(value), kickoff), 300_000);
  }
});

test("polling is start-to-start, shares manual refreshes, retries failures, and stops cleanly", async () => {
  let now = kickoff - 300_000;
  let scheduled;
  let cleared;
  let calls = 0;
  let complete;
  let current = payload();
  const loop = createRefreshLoop({
    now: () => now, getPayload: () => current,
    setTimer: (fn, delay) => { scheduled = { fn, delay }; return 42; },
    clearTimer: (id) => { cleared = id; },
    refresh: async () => { calls++; await new Promise((resolve) => { complete = resolve; }); },
  });
  const first = loop.start();
  await Promise.resolve();
  assert.equal(loop.refreshNow(), first);
  assert.equal(calls, 1);
  now += 2000;
  complete();
  await first;
  assert.equal(scheduled.delay, 8_000, "request duration does not add to the 10-second interval");
  now += 8_000;
  const second = scheduled.fn();
  await Promise.resolve();
  assert.equal(calls, 2);
  // An outage that leaves the last payload unchanged must preserve rapid polling.
  complete();
  await second;
  assert.equal(scheduled.delay, 10_000);
  current = payload({ ...game, state: "final" });
  const final = loop.refreshNow();
  await Promise.resolve();
  complete();
  await final;
   assert.equal(scheduled.delay, 300_000);
  loop.stop();
  assert.equal(cleared, 42);
});

test("server respects a short live freshness window and preserves stale data on errors", async () => {
  let now = kickoff - 330_000;
  let calls = 0;
  let fail = false;
  const load = createScoreboardCache(async () => {
    calls++;
    if (fail) throw new Error("ESPN offline");
    return payload();
  }, { now: () => now });
  await load();
  now += 15_000;
  await load();
  assert.equal(calls, 1, "normal requests share the 20-second cache");
  now += 15_000;
  await load();
  now += 15_000;
  await load();
  assert.equal(calls, 3, "each pregame poll fetches new upstream data");
  fail = true;
  now += 15_000;
  const stale = await load();
  assert.equal(calls, 4);
  assert.equal(stale.stale, true);
  assert.equal(stale.warning, "ESPN offline");
});

test("server cache expires at the countdown boundary and deduplicates concurrent upstream work", async () => {
  let now = kickoff - 86_401_000;
  let calls = 0;
  const load = createScoreboardCache(async () => { calls++; return payload(); }, { now: () => now });
  await Promise.all([load(), load(), load()]);
  assert.equal(calls, 1);
  now += 1000;
  await load();
  assert.equal(calls, 2);
  const offline = createScoreboardCache(async () => { throw new Error("No feed"); });
  await assert.rejects(offline(), /No feed/);
});

test("a rejected refresh schedules a retry and stopping an in-flight request prevents rescheduling", async () => {
  let delay;
  let finish;
  let fail = true;
  const loop = createRefreshLoop({
    now: () => kickoff,
    random: () => 0,
    getPayload: () => payload({ ...game, state: "live" }),
    setTimer: (_, value) => { delay = value; }, clearTimer: () => {},
    refresh: async () => {
      if (fail) throw new Error("Network unavailable");
      await new Promise((resolve) => { finish = resolve; });
    },
  });
  await assert.rejects(loop.start(), /Network unavailable/);
  assert.equal(delay, 5_000);
  fail = false;
  delay = undefined;
  const pending = loop.refreshNow();
  await Promise.resolve();
  loop.stop();
  finish();
  await pending;
  assert.equal(delay, undefined);
});

test("startup and stale HTTP-200 failures retry promptly with capped backoff, then restore normal cadence", async () => {
  let now = 0, delay, ok = false;
  const loop = createRefreshLoop({ now: () => now, random: () => 0, getPayload: () => null,
    setTimer: (_fn, value) => { delay = value; }, clearTimer() {},
    refresh: async () => ({ ok, stale: !ok }),
  });
  for (const expected of [5_000, 10_000, 20_000, 40_000, 60_000, 60_000]) {
    await loop.start();
    assert.equal(delay, expected);
    now += delay;
  }
  ok = true;
  await loop.refreshNow();
  assert.equal(delay, 300_000);
  ok = false;
  await loop.refreshNow();
  assert.equal(delay, 5_000, "recovery clears the failure count");
  loop.stop();
});

test("slow healthy refreshes get a recovery pause, never an immediate catch-up loop", async () => {
  let now = 0, delay;
  const loop = createRefreshLoop({ now: () => now, getPayload: () => payload({ state: "live" }),
    setTimer: (_fn, value) => { delay = value; }, clearTimer() {},
    refresh: async () => { now += 12_000; return { ok: true }; },
  });
  await loop.start();
  assert.equal(delay, 1_000);
  loop.stop();
});

test("client recovery respects server retry deadlines while bounding clock skew and jitter", async () => {
  let delay, retryAt = 40_000;
  const loop = createRefreshLoop({ now: () => 0, random: () => 1, getPayload: () => null,
    setTimer: (_fn, value) => { delay = value; }, clearTimer() {}, refresh: async () => ({ ok: false, retryAt }),
  });
  await loop.start();
  assert.equal(delay, 40_000);
  retryAt = 3_600_000;
  await loop.refreshNow();
  assert.equal(delay, 60_000);
  loop.stop();
});

test("live server results expire ahead of the ten-second poll and cooldown retains the original stale timestamp", async () => {
  let now = 0, calls = 0, offline = false;
  const load = createScoreboardCache(async () => {
    calls++;
    if (offline) throw new Error("offline");
    return payload({ state: "live" });
  }, { now: () => now, random: () => 0 });
  const first = await load();
  now = 8_999;
  assert.equal((await load()).refreshedAt, first.refreshedAt);
  assert.equal(calls, 1);
  now = 10_000;
  await load();
  assert.equal(calls, 2);
  now = 20_000;
  offline = true;
  const stale = await load();
  assert.equal(stale.retryAt, 25_000);
  assert.equal(stale.refreshedAt, new Date(10_000).toISOString());
  await load();
  assert.equal(calls, 3, "manual refreshes share server cooldown");
  now = 25_000;
  offline = false;
  assert.equal((await load()).stale, false);
});
