import test from "node:test";
import assert from "node:assert/strict";
import { createFavoriteHold, createWatchedGameHold, FAVORITE_HOLD_KEY, FAVORITE_PROMOTION_WINDOW_MS, selectFavoriteKey,
  WATCHED_GAME_FINAL_HOLD_MS, WATCHED_GAME_HOLD_KEY, WATCHED_GAME_PREVIEW_MS, watchedGameReturnUrl } from "../public/favorite-scheduler.js";

const favorites = ["arkansas", "texas-am", "cowboys"];
const game = (state, kickoffAt, timeTbd = false) => ({ state, kickoffAt, timeTbd });
const at = (iso) => Date.parse(iso);

function holdHarness() {
  let time = 1_000, nextId = 0;
  const timers = new Map(), data = new Map();
  return {
    now: () => time,
    setTimer: (fn, delay) => { const id = ++nextId; timers.set(id, { fn, at: time + delay }); return id; },
    clearTimer: (id) => timers.delete(id),
    storage: { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key) },
    advance(ms, runTimers = true) {
      time += ms;
      if (runTimers) for (const [id, timer] of [...timers]) if (timer.at <= time) { timers.delete(id); timer.fn(); }
    },
  };
}

test("a manually selected favorite stays pinned until an hour after its own fresh final", () => {
  const clock = holdHarness();
  let expirations = 0;
  const hold = createFavoriteHold({ favoriteKey: "nfl:dal", selected: true, ...clock, onExpire: () => expirations++ });
  const payload = (state, extra = {}) => ({ spotlight: { id: "123", league: "nfl", state }, ...extra });
  assert.equal(hold.active, true);
  hold.observe({ spotlight: null });
  hold.observe(payload("scheduled"));
  hold.observe(payload("live"));
  hold.observe(payload("final", { stale: true }));
  hold.observe({ spotlight: { id: "456", league: "nfl", state: "final" } });
  hold.observeGames([{ id: "123", league: "college-football", state: "final" }]);
  clock.advance(WATCHED_GAME_FINAL_HOLD_MS);
  assert.equal(hold.active, true);
  hold.observeGames([{ id: "123", league: "nfl", state: "final" }]);
  clock.advance(WATCHED_GAME_FINAL_HOLD_MS - 1);
  hold.observe(payload("final"));
  assert.equal(hold.active, true);
  clock.advance(1);
  assert.equal(hold.active, false);
  assert.equal(expirations, 1);
  assert.equal(clock.storage.getItem(FAVORITE_HOLD_KEY), null);
});

test("favorite holds survive reload, do not transfer to other favorites, and reset on a new selection", () => {
  const clock = holdHarness();
  let expirations = 0;
  const create = (favoriteKey, selected = false) => createFavoriteHold({ favoriteKey, selected, ...clock, onExpire: () => expirations++ });
  const first = create("nfl:dal", true);
  first.observe({ spotlight: { id: "123", league: "nfl", state: "final" } });
  clock.advance(30 * 60_000);
  first.stop();
  assert.equal(create("nfl:other").active, false);
  const restored = create("nfl:dal");
  restored.start();
  clock.advance(30 * 60_000);
  assert.equal(expirations, 1);
  const again = create("nfl:dal", true);
  assert.equal(again.active, true);
  clock.advance(WATCHED_GAME_FINAL_HOLD_MS);
  assert.equal(expirations, 1, "a new selection waits for a fresh game before starting the final timer");
});

test("selecting a favorite again replaces an existing final deadline", () => {
  const clock = holdHarness();
  let expirations = 0;
  const options = { favoriteKey: "nfl:dal", selected: true, ...clock, onExpire: () => expirations++ };
  const payload = { spotlight: { id: "123", league: "nfl", state: "final" } };
  const first = createFavoriteHold(options);
  first.observe(payload);
  clock.advance(30 * 60_000);
  first.stop();
  const again = createFavoriteHold(options);
  again.observe(payload);
  clock.advance(30 * 60_000);
  assert.equal(expirations, 0);
  clock.advance(30 * 60_000);
  assert.equal(expirations, 1);
});

test("manual favorite holds work in memory without storage and resume expired timers", () => {
  const clock = holdHarness();
  let expirations = 0;
  const broken = { getItem() { throw Error(); }, setItem() { throw Error(); }, removeItem() { throw Error(); } };
  const inMemory = createFavoriteHold({ favoriteKey: "nfl:dal", selected: true, ...clock, storage: broken, onExpire: () => expirations++ });
  inMemory.observe({ spotlight: { id: "123", league: "nfl", state: "final" } });
  clock.advance(WATCHED_GAME_FINAL_HOLD_MS);
  assert.equal(expirations, 1);
  const first = createFavoriteHold({ favoriteKey: "nfl:dal", selected: true, ...clock, onExpire: () => expirations++ });
  first.observe({ spotlight: { id: "123", league: "nfl", state: "final" } });
  first.stop();
  clock.advance(WATCHED_GAME_FINAL_HOLD_MS + 1);
  const restored = createFavoriteHold({ favoriteKey: "nfl:dal", ...clock, onExpire: () => expirations++ });
  restored.start();
  clock.advance(0);
  assert.equal(expirations, 2);
});

test("a scores selection stays pinned for 60 minutes after its own fresh final", () => {
  const watched = { id: "123", league: "nfl" };
  const url = "http://localhost:4173/?league=nfl&game=123&team=nfl%3Adal&other=kept";
  const payload = (state, extra = {}) => ({ spotlight: { id: "123", league: "nfl", state }, ...extra });
  const clock = holdHarness();
  let expirations = 0;
  const hold = createWatchedGameHold({ watchedGame: watched, ...clock, onExpire: () => expirations++ });
  hold.start();
  for (const state of ["scheduled", "live", "unknown"]) {
    hold.observe(payload(state));
  }
  hold.observe(null);
  hold.observe(payload("final", { stale: true }));
  hold.observe({ spotlight: { id: "456", league: "nfl", state: "final" } });
  hold.observe({ spotlight: { id: "123", league: "college-football", state: "final" } });
  clock.advance(WATCHED_GAME_FINAL_HOLD_MS);
  assert.equal(expirations, 0);
  assert.equal(JSON.parse(clock.storage.getItem(WATCHED_GAME_HOLD_KEY)).mode, "watching");

  hold.observe(payload("final"));
  clock.advance(WATCHED_GAME_FINAL_HOLD_MS - 1);
  hold.observe(payload("final")); // Repeated polls must not restart the timer.
  assert.equal(expirations, 0);
  clock.advance(1);
  assert.equal(expirations, 1);
  assert.equal(clock.storage.getItem(WATCHED_GAME_HOLD_KEY), null);
  assert.equal(watchedGameReturnUrl(url), "http://localhost:4173/?other=kept");
});

test("a final hold survives reload and expires without another feed response", () => {
  const watchedGame = { id: "123", league: "nfl" }, clock = holdHarness();
  let expirations = 0;
  const create = (game = watchedGame) => createWatchedGameHold({ watchedGame: game, ...clock, onExpire: () => expirations++ });
  const first = create();
  first.observe({ spotlight: { ...watchedGame, state: "final" } });
  clock.advance(30 * 60_000);
  first.stop();
  const other = create({ id: "456", league: "nfl" });
  other.start();
  const restored = create();
  restored.start();
  clock.advance(30 * 60_000 - 1);
  assert.equal(expirations, 0);
  clock.advance(1);
  assert.equal(expirations, 1);
  other.stop();
});

test("a restored expired hold resumes immediately, and unavailable storage falls back to memory", () => {
  const watchedGame = { id: "123", league: "nfl" }, clock = holdHarness();
  let expirations = 0;
  const first = createWatchedGameHold({ watchedGame, ...clock, onExpire: () => expirations++ });
  first.observe({ spotlight: { ...watchedGame, state: "final" } });
  first.stop();
  clock.advance(WATCHED_GAME_FINAL_HOLD_MS + 1);
  const restored = createWatchedGameHold({ watchedGame, ...clock, onExpire: () => expirations++ });
  restored.start();
  clock.advance(0);
  assert.equal(expirations, 1);

  const broken = { getItem() { throw Error(); }, setItem() { throw Error(); }, removeItem() { throw Error(); } };
  const inMemory = createWatchedGameHold({ watchedGame, ...clock, storage: broken, onExpire: () => expirations++ });
  inMemory.observe({ spotlight: { ...watchedGame, state: "final" } });
  clock.advance(WATCHED_GAME_FINAL_HOLD_MS);
  assert.equal(expirations, 2);
});

test("a preview deadline survives reload and expires even without a game response", () => {
  const clock = holdHarness(), watchedGame = { id: "123", league: "nba" };
  let expirations = 0;
  const options = { watchedGame, ...clock, onExpire: () => expirations++ };
  const first = createWatchedGameHold({ ...options, previewDeadline: clock.now() + WATCHED_GAME_PREVIEW_MS });
  first.start();
  clock.advance(30 * 60_000);
  first.stop();
  const restored = createWatchedGameHold(options);
  restored.start();
  restored.observe({ spotlight: { ...watchedGame, state: "scheduled" } });
  clock.advance(30 * 60_000 - 1);
  assert.equal(expirations, 0);
  clock.advance(1);
  assert.equal(expirations, 1);
  assert.equal(clock.storage.getItem(WATCHED_GAME_HOLD_KEY), null);
});

test("direct scheduled links start a preview once, ignoring stale and mismatched games", () => {
  const clock = holdHarness(), watchedGame = { id: "123", league: "nba" };
  let expirations = 0;
  const hold = createWatchedGameHold({ watchedGame, ...clock, onExpire: () => expirations++ });
  hold.start();
  hold.observe({ spotlight: { ...watchedGame, state: "scheduled" }, stale: true });
  hold.observe({ spotlight: { ...watchedGame, id: "456", state: "scheduled" } });
  hold.observe({ spotlight: { ...watchedGame, league: "nfl", state: "scheduled" } });
  assert.equal(clock.storage.getItem(WATCHED_GAME_HOLD_KEY), null);
  hold.observe({ spotlight: { ...watchedGame, state: "scheduled" } });
  clock.advance(30 * 60_000);
  hold.observe({ spotlight: { ...watchedGame, state: "scheduled" } });
  hold.observe({ spotlight: { ...watchedGame, state: "live" }, stale: true });
  hold.observe({ spotlight: { ...watchedGame, id: "456", state: "live" } });
  hold.observe({ spotlight: { ...watchedGame, league: "nfl", state: "live" } });
  hold.observe({ spotlight: { ...watchedGame, state: "unknown", status: "Postponed" } });
  clock.advance(30 * 60_000);
  assert.equal(expirations, 1);
});

test("a confirmed start cancels the preview across reloads and later scheduled or delayed responses", () => {
  const clock = holdHarness(), watchedGame = { id: "123", league: "nba" };
  let expirations = 0;
  const options = { watchedGame, ...clock, previewDeadline: clock.now() + WATCHED_GAME_PREVIEW_MS, onExpire: () => expirations++ };
  const first = createWatchedGameHold(options);
  first.start();
  clock.advance(30 * 60_000);
  first.observe({ spotlight: { ...watchedGame, state: "live" } });
  first.stop();
  const restored = createWatchedGameHold(options);
  restored.start();
  restored.observe({ spotlight: { ...watchedGame, state: "scheduled" } });
  restored.observe({ spotlight: { ...watchedGame, state: "unknown", status: "Suspended" } });
  clock.advance(3 * WATCHED_GAME_PREVIEW_MS);
  assert.equal(expirations, 0);
  restored.observe({ spotlight: { ...watchedGame, state: "final" } });
  clock.advance(WATCHED_GAME_FINAL_HOLD_MS - 1);
  assert.equal(expirations, 0);
  clock.advance(1);
  assert.equal(expirations, 1);
});

test("a final received within the preview starts the post-final hour even when live polls were missed", () => {
  const clock = holdHarness(), watchedGame = { id: "123", league: "nfl" };
  let expirations = 0;
  const hold = createWatchedGameHold({ watchedGame, ...clock, previewDeadline: clock.now() + WATCHED_GAME_PREVIEW_MS,
    onExpire: () => expirations++ });
  hold.start();
  clock.advance(30 * 60_000);
  hold.observe({ spotlight: { ...watchedGame, state: "final" } });
  clock.advance(30 * 60_000);
  hold.observe({ spotlight: { ...watchedGame, state: "final" } });
  assert.equal(expirations, 0);
  clock.advance(30 * 60_000);
  assert.equal(expirations, 1);
});

test("a late live response cannot extend a preview whose timer was throttled", () => {
  const clock = holdHarness(), watchedGame = { id: "123", league: "nba" };
  let expirations = 0;
  const hold = createWatchedGameHold({ watchedGame, ...clock, previewDeadline: clock.now() + WATCHED_GAME_PREVIEW_MS,
    onExpire: () => expirations++ });
  hold.start();
  clock.advance(WATCHED_GAME_PREVIEW_MS, false);
  hold.observe({ spotlight: { ...watchedGame, state: "live" } });
  clock.advance(0);
  assert.equal(expirations, 1);
});

test("preview expiry works without storage and ignores invalid deadline metadata", () => {
  const clock = holdHarness(), watchedGame = { id: "123", league: "nba" };
  const storage = { getItem() { throw Error(); }, setItem() { throw Error(); }, removeItem() { throw Error(); } };
  let expirations = 0;
  const hold = createWatchedGameHold({ watchedGame, ...clock, storage, previewDeadline: clock.now() + WATCHED_GAME_PREVIEW_MS,
    onExpire: () => expirations++ });
  hold.start();
  clock.advance(WATCHED_GAME_PREVIEW_MS);
  assert.equal(expirations, 1);
  const invalid = createWatchedGameHold({ watchedGame, ...clock, previewDeadline: NaN, onExpire: () => expirations++ });
  invalid.start();
  clock.advance(WATCHED_GAME_PREVIEW_MS);
  assert.equal(expirations, 1);
  invalid.observe({ spotlight: { ...watchedGame, state: "scheduled" } });
  clock.advance(WATCHED_GAME_PREVIEW_MS);
  assert.equal(expirations, 2);
});

test("legacy final deadlines still restore as final holds rather than previews", () => {
  const clock = holdHarness(), watchedGame = { id: "123", league: "nfl" };
  let expirations = 0;
  clock.storage.setItem(WATCHED_GAME_HOLD_KEY, JSON.stringify({ ...watchedGame, deadline: clock.now() + 60_000 }));
  const hold = createWatchedGameHold({ watchedGame, ...clock, onExpire: () => expirations++ });
  hold.start();
  hold.observe({ spotlight: { ...watchedGame, state: "live" } });
  clock.advance(60_000);
  assert.equal(expirations, 1);
});

test("an upcoming game becomes eligible exactly 24 hours before kickoff", () => {
  const kickoffAt = "2026-11-07T18:00:00.000Z";
  const gamesByFavorite = { "texas-am": game("scheduled", kickoffAt) };
  assert.equal(selectFavoriteKey({ favorites, gamesByFavorite, now: at(kickoffAt) - FAVORITE_PROMOTION_WINDOW_MS - 1 }), "arkansas");
  assert.equal(selectFavoriteKey({ favorites, gamesByFavorite, now: at(kickoffAt) - FAVORITE_PROMOTION_WINDOW_MS }), "texas-am");
});

test("among eligible upcoming games, the earliest kickoff wins over favorite order", () => {
  assert.equal(selectFavoriteKey({
    favorites,
    gamesByFavorite: {
      arkansas: game("scheduled", "2026-11-08T20:00:00Z"),
      "texas-am": game("scheduled", "2026-11-08T18:00:00Z"),
    },
    now: at("2026-11-08T00:00:00Z"),
  }), "texas-am");
});

test("favorite order breaks ties for games with the same kickoff", () => {
  assert.equal(selectFavoriteKey({
    favorites,
    gamesByFavorite: {
      "texas-am": game("scheduled", "2026-11-08T18:00:00Z"),
      arkansas: game("scheduled", "2026-11-08T18:00:00Z"),
    },
    now: at("2026-11-08T00:00:00Z"),
  }), "arkansas");
});

test("a live game stays selected over a later upcoming game", () => {
  assert.equal(selectFavoriteKey({
    favorites,
    gamesByFavorite: {
      arkansas: game("live", "2026-11-08T15:00:00Z"),
      "texas-am": game("scheduled", "2026-11-08T18:00:00Z"),
    },
    now: at("2026-11-08T16:30:00Z"),
  }), "arkansas");
});

test("a live favorite outranks post-final gap advancement, even with unknown kickoff", () => {
  for (const live of [game("live", "2026-11-07T21:00:00Z"), game("live", null, true)]) {
    assert.equal(selectFavoriteKey({ favorites, currentKey: "texas-am", now: at("2026-11-07T23:00:00Z"), gamesByFavorite: {
      arkansas: live,
      "texas-am": game("final", "2026-11-07T20:00:00Z"),
      cowboys: game("scheduled", "2026-11-09T01:00:00Z"),
    } }), "arkansas");
  }
});

test("an advanced upcoming favorite stays selected across a gap but yields to eligible games", () => {
  const gamesByFavorite = {
    arkansas: game("final", "2026-11-07T17:00:00Z"),
    "texas-am": game("final", "2026-11-07T20:00:00Z"),
    cowboys: game("scheduled", "2026-11-09T01:00:00Z"),
  };
  const options = { favorites, currentKey: "cowboys", now: at("2026-11-07T23:00:00Z"), gamesByFavorite };
  assert.equal(selectFavoriteKey(options), "cowboys");
  gamesByFavorite.arkansas = game("scheduled", "2026-11-08T18:00:00Z");
  assert.equal(selectFavoriteKey(options), "arkansas");
  gamesByFavorite.arkansas = game("live", null, true);
  assert.equal(selectFavoriteKey(options), "arkansas");
  gamesByFavorite.arkansas = game("final", "2026-11-07T17:00:00Z");
  gamesByFavorite.cowboys = game("final", "2026-11-09T01:00:00Z");
  assert.equal(selectFavoriteKey(options), "arkansas");
});

test("among simultaneous live games, earliest kickoff wins and ties preserve favorite order", () => {
  const now = at("2026-11-08T20:00:00Z");
  assert.equal(selectFavoriteKey({ favorites, now, gamesByFavorite: {
    arkansas: game("live", "2026-11-08T17:00:00Z"),
    "texas-am": game("live", "2026-11-08T16:00:00Z"),
  } }), "texas-am");
  assert.equal(selectFavoriteKey({ favorites, now, gamesByFavorite: {
    arkansas: game("live", "2026-11-08T16:00:00Z"),
    "texas-am": game("live", "2026-11-08T16:00:00Z"),
  } }), "arkansas");
});

test("live remains eligible with missing or TBD kickoff metadata", () => {
  assert.equal(selectFavoriteKey({ favorites, gamesByFavorite: {
    "texas-am": game("live", null, true),
  }, now: at("2026-11-08T16:00:00Z") }), "texas-am");
});

test("TBD, invalid, and missing scheduled kickoff times are safely ignored", () => {
  for (const scheduled of [
    game("scheduled", "2026-11-08T18:00:00Z", true),
    game("scheduled", "not a date"),
    game("scheduled", null),
  ]) {
    assert.equal(selectFavoriteKey({ favorites, gamesByFavorite: { "texas-am": scheduled },
      now: at("2026-11-08T00:00:00Z") }), "arkansas");
  }
});

test("final and unknown games do not stay in rotation; the next eligible game takes over", () => {
  assert.equal(selectFavoriteKey({ favorites, now: at("2026-11-08T16:00:00Z"), gamesByFavorite: {
    arkansas: game("final", "2026-11-08T15:00:00Z"),
    "texas-am": game("scheduled", "2026-11-08T18:00:00Z"),
    cowboys: game("unknown", "2026-11-08T20:00:00Z"),
  } }), "texas-am");
});

test("when every configured game is final, selection returns to the first favorite", () => {
  assert.equal(selectFavoriteKey({ favorites, now: at("2026-11-08T23:00:00Z"), gamesByFavorite: {
    arkansas: game("final", "2026-11-08T15:00:00Z"),
    "texas-am": game("final", "2026-11-08T18:00:00Z"),
    cowboys: game("final", "2026-11-08T20:00:00Z"),
  } }), "arkansas");
});

test("after a non-primary game finishes, continue to the next kickoff even across a 24-hour gap", () => {
  const now = at("2026-11-07T23:00:00Z");
  assert.equal(selectFavoriteKey({ favorites, currentKey: "texas-am", now, gamesByFavorite: {
    arkansas: game("final", "2026-11-07T17:00:00Z"),
    "texas-am": game("final", "2026-11-07T20:00:00Z"),
    cowboys: game("scheduled", "2026-11-09T01:00:00Z"),
  } }), "cowboys", "the Cowboys view can show its pregame details until the countdown window begins");
  assert.equal(selectFavoriteKey({ favorites, currentKey: "arkansas", now, gamesByFavorite: {
    arkansas: game("final", "2026-11-07T17:00:00Z"),
    "texas-am": game("scheduled", "2026-11-09T20:00:00Z"),
    cowboys: game("scheduled", "2026-11-10T01:00:00Z"),
  } }), "arkansas", "do not promote the next week early before the rotation starts");
});

test("without an eligible game, selection safely falls back to the top favorite", () => {
  assert.equal(selectFavoriteKey({ favorites, now: at("2026-11-08T00:00:00Z"), gamesByFavorite: {
    arkansas: game("scheduled", "2026-11-10T18:00:00Z"),
  } }), "arkansas");
});

test("manual mode preserves the configured current favorite and repairs a removed one", () => {
  assert.equal(selectFavoriteKey({ favorites, currentKey: "cowboys", autoCycle: false,
    gamesByFavorite: { arkansas: game("live") }, now: 0 }), "cowboys");
  assert.equal(selectFavoriteKey({ favorites: ["arkansas", "cowboys"], currentKey: "removed", autoCycle: false }), "arkansas");
});

test("favorite objects, duplicate keys, Date now, and empty input are handled safely", () => {
  const now = new Date("2026-11-08T00:00:00Z");
  assert.equal(selectFavoriteKey({ favorites: [{ key: "arkansas" }, { key: "texas-am" }, { key: "arkansas" }],
    gamesByFavorite: { "texas-am": game("scheduled", "2026-11-08T18:00:00Z") }, now }), "texas-am");
  assert.equal(selectFavoriteKey({ favorites: [] }), undefined);
});

test("Arkansas, Texas A&M, then Cowboys advance through a same-day slate", () => {
  const gamesByFavorite = {
    arkansas: game("scheduled", "2026-11-07T17:00:00Z"),
    "texas-am": game("scheduled", "2026-11-07T20:30:00Z"),
    cowboys: game("scheduled", "2026-11-08T01:20:00Z"),
  };
  const choose = (iso) => selectFavoriteKey({ favorites, gamesByFavorite, now: at(iso) });

  assert.equal(choose("2026-11-06T16:59:59Z"), "arkansas", "no game is in its promotion window; show the top favorite");
  assert.equal(choose("2026-11-06T17:00:00Z"), "arkansas", "Arkansas enters its 24-hour window");

  gamesByFavorite.arkansas = game("live", "2026-11-07T17:00:00Z");
  assert.equal(choose("2026-11-07T18:00:00Z"), "arkansas", "keep Arkansas through live play despite the next game's window");

  gamesByFavorite.arkansas = game("final", "2026-11-07T17:00:00Z");
  assert.equal(choose("2026-11-07T18:30:00Z"), "texas-am", "move to the next eligible kickoff after Arkansas goes final");

  gamesByFavorite["texas-am"] = game("live", "2026-11-07T20:30:00Z");
  assert.equal(choose("2026-11-07T21:30:00Z"), "texas-am", "keep A&M through live play");

  gamesByFavorite["texas-am"] = game("final", "2026-11-07T20:30:00Z");
  assert.equal(choose("2026-11-08T00:00:00Z"), "cowboys", "then promote Dallas, whose kickoff is within 24 hours");

  gamesByFavorite.cowboys = game("final", "2026-11-08T01:20:00Z");
  assert.equal(choose("2026-11-08T04:00:00Z"), "arkansas", "return to the top after the entire configured slate finishes");
});
