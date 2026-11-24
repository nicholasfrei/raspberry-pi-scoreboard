import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { createFavoriteHold, createWatchedGameHold, FAVORITE_HOLD_KEY, selectFavoriteKey,
  watchedGameReturnUrl, WATCHED_GAME_HOLD_KEY, WATCHED_GAME_PREVIEW_MS,
  WATCHED_GAME_FINAL_HOLD_MS } from "../public/favorite-scheduler.js";
import { favoriteGameStatuses, statusFromFavoriteSchedule, favoriteTeam, belongsTo, isInterruptedGame } from "../public/favorite-status.js";
import { selectedFavorite } from "../public/team-picker.js";
import { bindThemeLogo, uiLogoCandidates } from "../public/team-logos.js";
import { COUNTDOWN_CHANGE_EVENT, getCountdownDays } from "../public/countdown-settings.js";

const gamesSource = (await readFile(new URL("../public/games.js", import.meta.url), "utf8"))
  .replace(/^import .*;\n/gm, "");
const appSource = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const upcomingSource = (await readFile(new URL("../public/favorite-upcoming.js", import.meta.url), "utf8"))
  .replace(/^import .*;\n/gm, "").replace(/^export /gm, "");
// Execute the real Scores renderer/click handlers, dashboard controller,
// startup wiring, and return navigation. Only rendering and poll cadence are stubbed.
const controllerStart = appSource.indexOf("let refreshing = false;");
// Match the function name without depending on its parameter list.
const controllerEnd = appSource.indexOf("async function startDriveDemo(");
assert.ok(controllerStart >= 0 && controllerEnd > controllerStart, "dashboard controller source boundaries must exist in order");
const controller = appSource.slice(controllerStart, controllerEnd);
const startup = appSource.slice(appSource.lastIndexOf("  let holdStorage;"), appSource.lastIndexOf("\n}"));
assert.ok(startup.includes("watchedGameHold.start()") && controller.includes("async function refreshScoreboard()"));
const settle = () => new Promise((resolve) => setImmediate(resolve));
const origin = "http://localhost:4173";

function node() {
  return {
    children: [], listeners: {}, attributes: {}, dataset: {},
    classList: { add() {}, remove() {}, toggle() {} },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute(key, value) { this.attributes[key] = value; },
    addEventListener(key, listener) { this.listeners[key] = listener; },
    focus() {}, scrollIntoView() {},
  };
}

function environment() {
  const nodes = new Map();
  const document = {
    hidden: false, addEventListener() {}, querySelectorAll: () => [],
    createElement: node, createDocumentFragment: node,
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, node());
      return nodes.get(selector);
    },
  };
  return { document, window: { listeners: {}, setInterval() {}, addEventListener(name, listener) { this.listeners[name] = listener; } } };
}

function clockHarness() {
  let time = Date.parse("2026-11-06T18:00:00Z"), nextId = 0;
  const timers = new Map(), data = new Map();
  const now = () => time;
  const setTimer = (fn, delay) => { const id = ++nextId; timers.set(id, { fn, at: time + delay }); return id; };
  const clearTimer = (id) => timers.delete(id);
  return {
    now, setTimer, clearTimer,
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [time])); }
      static now() { return time; }
    },
    storage: { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key) },
    advance(ms) {
      time += ms;
      for (const [id, timer] of [...timers]) if (timers.has(id) && timer.at <= time) { timers.delete(id); timer.fn(); }
    },
    unload() { timers.clear(); },
  };
}

function fixture(league, state, clock, id = "123", teamId = "1") {
  return { id, league, state, status: state, name: "Away at Home", homeAway: "home", timeTbd: false,
    kickoffAt: new Date(clock.now() + (state === "live" ? -60_000 : 2 * WATCHED_GAME_PREVIEW_MS)).toISOString(),
    selectedTeam: { id: teamId, shortName: "Home" }, opponent: { id: "99", shortName: "Away" } };
}

async function scoresCard(league, game, clock) {
  const env = environment();
  env.document.querySelector("#games-week-menu").hidden = true;
  const location = { pathname: "/games", search: `?league=${league}` };
  runInNewContext(gamesSource, { ...env, URL, URLSearchParams, Intl, AbortController, AbortSignal,
    bindThemeLogo, uiLogoCandidates,
    Date: clock.Date, location, sessionStorage: clock.storage, WATCHED_GAME_HOLD_KEY, WATCHED_GAME_PREVIEW_MS, favoriteTeam, belongsTo,
    history: { replaceState(_state, _title, url) { location.search = new URL(url, origin).search; } },
    fetch: async () => ({ ok: true, json: async () => ({ games: [game], week: 10, season: 2026,
      date: "20261106", currentDate: "20261106", refreshedAt: new Date(clock.now()).toISOString() }) }),
  });
  await settle();
  return env.document.querySelector("#games-list").children[0].children[0].children[1].children[0];
}

const favorites = [{ key: "nfl:10" }, { key: "nba:20" }];
async function dashboard(href, clock, remembered) {
  const env = environment(), navigations = [], requests = [];
  const url = new URL(href, origin);
  const location = { href: url.href, search: url.search, replace: (href) => navigations.push(href) };
  const schedules = {
    "nfl:10": [fixture("nfl", "scheduled", clock, "100", "10")],
    "nba:20": [fixture("nba", "live", clock, "200", "20")],
  };
  let payload, feedState;
  const timerOptions = { now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer };
  const context = { ...env, URL, URLSearchParams, AbortSignal, Date: clock.Date,
    location, sessionStorage: clock.storage,
    history: { replaceState(_state, _title, href) { location.href = href; location.search = new URL(href).search; } },
    createFavoriteHold: (options) => createFavoriteHold({ ...options, ...timerOptions }),
    createWatchedGameHold: (options) => createWatchedGameHold({ ...options, ...timerOptions }),
    FAVORITE_HOLD_KEY, WATCHED_GAME_HOLD_KEY, watchedGameReturnUrl, selectFavoriteKey,
    favoriteGameStatuses, statusFromFavoriteSchedule, COUNTDOWN_CHANGE_EVENT, getCountdownDays,
    favoriteTeams: [], favoriteStatuses: {}, favoriteStatusTimes: {}, favoriteSchedulesByKey: {},
    favoriteStatusDeadlines: {}, favoriteRosterVersion: 0, favoriteStatusesReady: false,
    favoriteStatusRunningVersion: null, favoriteStatusTimer: null, favoriteNavigationPending: false, lastPayload: null,
    setTimeout: clock.setTimer, clearTimeout: clock.clearTimer,
    // Use real favorite restoration; skip the unrelated picker controls.
    async startTeamPicker({ temporary, onFavoritesChange }) {
      onFavoritesChange(favorites);
      const key = selectedFavorite({ teams: favorites, defaultKey: favorites[0].key }, url.searchParams.get("team"), remembered.key);
      if (!temporary) remembered.key = key;
      return key;
    },
    createRefreshLoop: ({ refresh }) => ({ start() {}, refreshNow: refresh }),
    renderUpcomingFavorites() {}, updateCountdown() {}, updateBrand() {}, updateGame() {}, updateHighlights() {},
    updatePossession() {}, hideHighlight() {}, lastGameState: null,
    setFeedState(state) { feedState = state; },
    ballPositionTracker: { observe: (value) => value, reset() {} }, ballPlacement: { reset() {} }, highlightTracker: { observe() {} },
    elements: Object.fromEntries(["refreshButton", "panel", "feedLabel", "gameClock", "gameStatusText", "gameStatus", "gameDetail"].map((key) => [key, node()])),
    async fetch(path) {
      requests.push(path);
      const request = new URL(path, origin);
      if (request.pathname === "/api/favorite-games") {
        const key = request.searchParams.get("team");
        return { ok: true, json: async () => ({ league: key.split(":")[0], games: schedules[key],
          refreshedAt: new Date(clock.now()).toISOString(), nextRefreshAt: clock.now() + 60_000 }) };
      }
      if (!payload) throw new Error("Offline");
      return { ok: true, json: async () => ({ ...payload, refreshedAt: new Date(clock.now()).toISOString() }) };
    },
  };
  const app = await runInNewContext(`${controller}\n(async () => {\n${startup}\nreturn { refresh: refreshScoreboard };\n})()`, context);
  await settle();
  return { navigations, requests, location, online: () => env.window.listeners.online(),
    async feed(spotlight, stale = false) { payload = spotlight ? { spotlight, stale } : null; await app.refresh(); return feedState; },
  };
}

test("restoring connectivity immediately retries the scoreboard and favorite schedules", async () => {
  const clock = clockHarness();
  const page = await dashboard(`${origin}/?league=nfl&game=123`, clock, { key: "nfl:10" });
  const before = page.requests.length;
  page.online();
  await settle();
  assert.ok(page.requests.slice(before).some((url) => url.startsWith("/api/game?")));
  assert.ok(page.requests.slice(before).some((url) => url.startsWith("/api/favorite-games?")));
  clock.unload();
});

async function assertFavoriteReturn(page, clock, remembered) {
  assert.equal(page.navigations.length, 1);
  assert.equal(page.navigations[0], `${origin}/`, "temporary selection and preview metadata are removed");
  assert.equal(clock.storage.getItem(WATCHED_GAME_HOLD_KEY), null);
  assert.equal(remembered.key, "nfl:10", "Scores selections never overwrite the remembered favorite");
  clock.unload();
  const returned = await dashboard(page.navigations[0], clock, remembered);
  assert.equal(returned.navigations.length, 1, "returning resumes automatic favorite selection");
  const target = new URL(returned.navigations[0]);
  assert.equal(target.searchParams.get("team"), "nba:20", "the live favorite outranks the remembered upcoming favorite");
  assert.equal(target.searchParams.get("autoGame"), "200");
  clock.unload();
  const active = await dashboard(target.href, clock, remembered);
  assert.equal(active.navigations.length, 0, "the selected favorite settles without another redirect");
  assert.equal(remembered.key, "nba:20");
  clock.unload();
}

for (const league of ["nfl", "college-football", "nba", "mens-college-basketball", "womens-college-basketball"]) {
  test(`${league}: upcoming row opens the exact game with a new preview hold`, async () => {
    for (const activation of ["click", "auxclick"]) {
      const clock = clockHarness(), remembered = { key: "nfl:10" };
      const game = fixture(league, "scheduled", clock);
      clock.storage.setItem(WATCHED_GAME_HOLD_KEY, JSON.stringify({ id: game.id, league, mode: "watching" }));
      const env = environment();
      const list = node();
      const render = runInNewContext(`${upcomingSource}\n({ favoriteUpcomingGames, renderFavoriteUpcoming })`, {
        bindThemeLogo, uiLogoCandidates,
        ...env, Date: clock.Date, sessionStorage: clock.storage, favoriteTeam, belongsTo, isInterruptedGame,
        WATCHED_GAME_HOLD_KEY, WATCHED_GAME_PREVIEW_MS,
      });
      const team = { key: `${league}:1`, name: "Home" };
      render.renderFavoriteUpcoming(list, render.favoriteUpcomingGames([team], { [team.key]: { games: [game] } }),
        { document: env.document, kickoffText: () => "Tomorrow" });
      const link = list.children[0].children[0];
      clock.advance(5 * 60_000);
      link.listeners[activation]({ button: activation === "auxclick" ? 1 : 0 });
      assert.equal(clock.storage.getItem(WATCHED_GAME_HOLD_KEY), null, "reselecting clears any old hold");
      const target = new URL(link.href, origin);
      assert.equal(target.searchParams.get("league"), league);
      assert.equal(target.searchParams.get("game"), game.id);
      assert.equal(target.searchParams.get("previewUntil"), String(clock.now() + WATCHED_GAME_PREVIEW_MS));
      const page = await dashboard(link.href, clock, remembered);
      await page.feed(game);
      assert.ok(page.requests.includes(`/api/game?league=${league}&id=${game.id}&team=${encodeURIComponent(team.key)}`));
      assert.equal(page.navigations.length, 0, "automatic rotation must not interrupt the selection");
      clock.advance(WATCHED_GAME_PREVIEW_MS);
      await assertFavoriteReturn(page, clock, remembered);
    }
  });

  test(`${league}: Scores preview expires from click time across reload, then selects the live favorite`, async () => {
    const clock = clockHarness(), remembered = { key: "nfl:10" };
    const game = fixture(league, "scheduled", clock);
    const card = await scoresCard(league, game, clock);
    clock.advance(5 * 60_000); // Rendering the card must not start the hour.
    card.listeners.click();
    const deadline = clock.now() + WATCHED_GAME_PREVIEW_MS;
    assert.equal(new URL(card.href, origin).searchParams.get("previewUntil"), String(deadline));
    clock.advance(10 * 60_000); // Neither slow navigation nor a slow feed resets it.
    let page = await dashboard(card.href, clock, remembered);
    assert.equal(await page.feed(game), "fresh");
    assert.ok(page.requests.includes(`/api/game?league=${league}&id=123&team=${encodeURIComponent(remembered.key)}`));
    clock.advance(20 * 60_000);
    assert.equal(page.navigations.length, 0, "live favorites cannot interrupt the preview");
    clock.unload();
    page = await dashboard(card.href, clock, remembered);
    assert.equal(await page.feed(null), "error");
    clock.advance(deadline - clock.now() - 1);
    assert.equal(page.navigations.length, 0);
    clock.advance(1);
    await assertFavoriteReturn(page, clock, remembered);
  });

  test(`${league}: kickoff during the preview survives reload and returns one hour after final`, async () => {
    const clock = clockHarness(), remembered = { key: "nfl:10" };
    const game = fixture(league, "scheduled", clock);
    const card = await scoresCard(league, game, clock);
    card.listeners.click();
    let page = await dashboard(card.href, clock, remembered);
    await page.feed(game);
    clock.advance(30 * 60_000);
    await page.feed({ ...game, state: "live" });
    clock.unload();
    page = await dashboard(card.href, clock, remembered);
    clock.advance(3 * WATCHED_GAME_PREVIEW_MS);
    assert.equal(page.navigations.length, 0, "confirmed live mode survives beyond the original preview deadline");
    await page.feed({ ...game, state: "final" }, true);
    clock.advance(WATCHED_GAME_FINAL_HOLD_MS);
    assert.equal(page.navigations.length, 0, "stale final data cannot start the postgame timer");
    await page.feed({ ...game, state: "final" });
    clock.advance(WATCHED_GAME_FINAL_HOLD_MS - 1);
    await page.feed({ ...game, state: "final" });
    assert.equal(page.navigations.length, 0);
    clock.advance(1);
    await assertFavoriteReturn(page, clock, remembered);
  });

  test(`${league}: stale live data and postponement cannot prolong a preview; selecting again resets it`, async () => {
    const clock = clockHarness(), remembered = { key: "nfl:10" };
    const game = fixture(league, "scheduled", clock);
    const card = await scoresCard(league, game, clock);
    card.listeners.click();
    let page = await dashboard(card.href, clock, remembered);
    await page.feed(game);
    clock.advance(30 * 60_000);
    clock.unload();
    const again = await scoresCard(league, game, clock);
    again.listeners.click();
    page = await dashboard(again.href, clock, remembered);
    await page.feed({ ...game, state: "live" }, true);
    await page.feed({ ...game, state: "unknown", status: "Postponed" });
    clock.advance(30 * 60_000);
    assert.equal(page.navigations.length, 0, "reselection grants a new hour");
    clock.advance(30 * 60_000);
    await assertFavoriteReturn(page, clock, remembered);
  });

  test(`${league}: selecting live or final games retains post-final expiry`, async () => {
    for (const state of ["live", "final"]) {
      const clock = clockHarness(), remembered = { key: "nfl:10" };
      const game = fixture(league, state, clock);
      const card = await scoresCard(league, game, clock);
      card.listeners.click();
      assert.equal(new URL(card.href, origin).searchParams.has("previewUntil"), false);
      const page = await dashboard(card.href, clock, remembered);
      await page.feed(game);
      if (state === "live") {
        clock.advance(2 * WATCHED_GAME_PREVIEW_MS);
        assert.equal(page.navigations.length, 0);
        await page.feed({ ...game, state: "final" });
      }
      clock.advance(WATCHED_GAME_FINAL_HOLD_MS - 1);
      assert.equal(page.navigations.length, 0);
      clock.advance(1);
      await assertFavoriteReturn(page, clock, remembered);
    }
  });
}
