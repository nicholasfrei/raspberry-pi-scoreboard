import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { kickoffCountdown, nextRefreshDelay, needsRapidRefresh, COUNTDOWN_WINDOW_MS as DAY } from "../public/game-timing.js";
import { selectFavoriteKey } from "../public/favorite-scheduler.js";
import { selectScoreboard } from "../src/scoreboard.js";
import { createTeamSelection } from "../src/team-selection.js";
import { parseConfig } from "../src/config.js";
import { fork } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

const preferenceSource = await readFile(new URL("../public/countdown-settings.js", import.meta.url), "utf8");
const settingsSource = await readFile(new URL("../public/settings.js", import.meta.url), "utf8");
const kickoff = Date.parse("2026-11-14T18:00:00Z");
const game = { id: "next", league: "nfl", state: "scheduled", kickoffAt: new Date(kickoff).toISOString() };

function preference(saved = null, unavailable = false) {
  const listeners = new Map();
  const data = new Map([["scoreboard-countdown-days", saved]]);
  const window = {
    addEventListener(type, listener) { listeners.set(type, [...(listeners.get(type) ?? []), listener]); },
    dispatchEvent(event) { for (const listener of listeners.get(event.type) ?? []) listener(event); },
  };
  const context = { window, Event, localStorage: {
    getItem(key) { if (unavailable) throw new Error("Blocked"); return data.get(key) ?? null; },
    setItem(key, value) { if (unavailable) throw new Error("Blocked"); data.set(key, value); },
  } };
  runInNewContext(`${preferenceSource.replace(/^export /gm, "")}
    globalThis.preference = { COUNTDOWN_DAYS, COUNTDOWN_CHANGE_EVENT, getCountdownDays, setCountdownDays, normalizeCountdownDays };`, context);
  return { ...context.preference, window, data, localStorage: context.localStorage };
}

test("heads-up preference validates saved values, persists each option and survives reload", () => {
  for (const invalid of [null, "", "bad", "2", "-1", "Infinity", "0", "8"]) {
    assert.equal(preference(invalid).getCountdownDays(), 1);
  }
  for (const days of [1, 3, 5, 7]) {
    const pref = preference(String(days));
    assert.equal(pref.getCountdownDays(), days);
    let changes = 0;
    pref.window.addEventListener(pref.COUNTDOWN_CHANGE_EVENT, () => changes++);
    assert.equal(pref.setCountdownDays(days), true);
    assert.equal(pref.data.get("scoreboard-countdown-days"), String(days));
    assert.equal(preference(pref.data.get("scoreboard-countdown-days")).getCountdownDays(), days);
    assert.equal(changes, 1);
  }
});

test("blocked storage retains the preference in memory; cross-tab changes and clearing sync", () => {
  const blocked = preference("7", true);
  assert.equal(blocked.getCountdownDays(), 1);
  assert.equal(blocked.setCountdownDays(5), false);
  assert.equal(blocked.getCountdownDays(), 5);
  const pref = preference("3");
  pref.window.dispatchEvent({ type: "storage", key: "scoreboard-theme", newValue: "7" });
  assert.equal(pref.getCountdownDays(), 3);
  pref.window.dispatchEvent({ type: "storage", key: "scoreboard-countdown-days", newValue: "7" });
  assert.equal(pref.getCountdownDays(), 7);
  pref.window.dispatchEvent({ type: "storage", key: "scoreboard-countdown-days", newValue: "invalid" });
  assert.equal(pref.getCountdownDays(), 1);
  pref.setCountdownDays(5);
  pref.window.dispatchEvent({ type: "storage", key: null, newValue: null });
  assert.equal(pref.getCountdownDays(), 1);
});

function element() {
  const queries = new Map();
  return {
    children: [], dataset: {}, attributes: {}, events: {},
    setAttribute(key, value) { this.attributes[key] = value; },
    addEventListener(type, listener) { this.events[type] = listener; },
    append(...children) { this.children.push(...children); },
    querySelector(selector) { if (!queries.has(selector)) queries.set(selector, element()); return queries.get(selector); },
    querySelectorAll() { return []; },
    showModal() { this.open = true; }, close() { this.open = false; },
  };
}

test("Settings offers accessible 1/3/5/7-day buttons, saves selections and reports storage failures", () => {
  for (const unavailable of [false, true]) {
    const pref = preference(null, unavailable);
    const body = element(), open = element();
    const document = { body, documentElement: { dataset: { theme: "github-dimmed" } }, createElement: element,
      querySelectorAll: (selector) => selector === "[data-open-settings]" ? [open] : [] };
    runInNewContext(settingsSource.replace(/^import .*;\n/gm, ""), { ...pref, document });
    const settings = body.children[0];
    open.events.click();
    assert.equal(settings.open, true);
    const buttons = settings.querySelector(".countdown-options").children;
    assert.deepEqual(buttons.map((button) => button.textContent), ["1 day", "3 days", "5 days", "7 days"]);
    assert.deepEqual(buttons.map((button) => button.attributes["aria-pressed"]), ["true", "false", "false", "false"]);
    for (let index = 0; index < buttons.length; index++) {
      buttons[index].events.click();
      assert.equal(pref.getCountdownDays(), [1, 3, 5, 7][index]);
      assert.equal(buttons[index].attributes["aria-pressed"], "true");
      assert.equal(buttons.filter((button) => button.attributes["aria-pressed"] === "true").length, 1);
      assert.match(settings.querySelector(".settings-status").textContent, unavailable ? /cannot save/ : /saved/);
    }
  }
});

test("every heads-up window starts exactly on its boundary and uses total hours, not days wrapping", () => {
  for (const days of [1, 3, 5, 7]) {
    const boundary = kickoff - days * DAY;
    assert.equal(kickoffCountdown(game, boundary - 1, days), null);
    assert.equal(kickoffCountdown(game, boundary, days), `${days * 24}:00:00`);
    assert.equal(kickoffCountdown(game, kickoff, days), "00:00:00");
    assert.equal(kickoffCountdown(game, kickoff + 1000, days), "00:00:00");
    for (const changed of [{ timeTbd: true }, { state: "live" }, { state: "final" }, { state: "unknown" }]) {
      assert.equal(kickoffCountdown({ ...game, ...changed }, boundary, days), null);
    }
    for (const payload of [{ spotlight: game }, { spotlight: { state: "final" }, nextGame: game }, { favoriteGames: [game] }]) {
      assert.equal(nextRefreshDelay({ ...payload, countdownDays: days }, boundary - 1000), 1000);
      assert.equal(nextRefreshDelay({ ...payload, countdownDays: days }, boundary), 300_000);
      assert.equal(needsRapidRefresh(payload, boundary), false, "longer countdowns must not enable live polling");
    }
  }
});

test("favorite promotion follows each configured window but live games always win", () => {
  const favorites = ["primary", "next", "live"];
  for (const countdownDays of [1, 3, 5, 7]) {
    const boundary = kickoff - countdownDays * DAY;
    const gamesByFavorite = { next: game };
    assert.equal(selectFavoriteKey({ favorites, gamesByFavorite, now: boundary - 1, countdownDays }), "primary");
    assert.equal(selectFavoriteKey({ favorites, gamesByFavorite, now: boundary, countdownDays }), "next");
    assert.equal(selectFavoriteKey({ favorites, gamesByFavorite: { ...gamesByFavorite, live: { state: "live" } },
      now: boundary, countdownDays }), "live");
  }
});

function scheduleEvent(id, state, date) {
  return { id, date, competitions: [{ status: { type: { state, completed: state === "post" } }, competitors: [
    { team: { id: "8", displayName: "Team" }, homeAway: "home" },
    { team: { id: "9", displayName: "Opponent" }, homeAway: "away" },
  ] }] };
}

test("server spotlight replaces finals at the chosen boundary, preserving live/interrupted priority", () => {
  const final = scheduleEvent("final", "post", new Date(kickoff - 14 * DAY).toISOString());
  const next = scheduleEvent("next", "pre", game.kickoffAt);
  for (const countdownDays of [1, 3, 5, 7]) {
    const boundary = kickoff - countdownDays * DAY;
    const options = { countdownDays };
    assert.equal(selectScoreboard({ events: [final, next] }, new Date(boundary - 1), options).spotlight.id, "final");
    assert.equal(selectScoreboard({ events: [final, next] }, new Date(boundary), options).spotlight.id, "next");
    const live = scheduleEvent("live", "in", new Date(boundary).toISOString());
    assert.equal(selectScoreboard({ events: [final, next, live] }, new Date(boundary), options).spotlight.id, "live");
    live.competitions[0].status.type = { name: "STATUS_DELAYED", detail: "Delayed" };
    assert.equal(selectScoreboard({ events: [final, next, live] }, new Date(boundary), options).spotlight.id, "live");
  }
});

test("scoreboard caches isolate countdown preferences for configured and directory teams", async () => {
  const calls = [];
  const registry = createTeamSelection(parseConfig({ teamUrl: "https://www.espn.com/nfl/team/_/name/dal/dallas-cowboys" }), {
    load: async ({ config, countdownDays = 1 }) => { calls.push(`${config.teamKey}:${countdownDays}`); return { countdownDays }; },
    directory: { find: async (key) => key === "nba:2" ? { key, league: "nba", id: "2", teamKey: "2" } : null },
  });
  for (const team of [undefined, "nba:2"]) {
    for (const days of [1, 3, 5, 7]) {
      const loader = await registry.resolve(team, { countdownDays: days });
      assert.equal((await loader()).countdownDays, days);
      assert.equal(await registry.resolve(team, { countdownDays: days }), loader);
      await loader();
    }
    const fallback = await registry.resolve(team, { countdownDays: "invalid" });
    assert.equal((await fallback()).countdownDays, 1);
  }
  assert.equal(calls.length, 8, "repeat requests reuse only their own preference's cached payload");
});

test("HTTP countdown preference reaches feed selection without leaking between browsers", { timeout: 15_000 }, async (t) => {
  const reservation = createServer();
  reservation.listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  const preload = `
    const day = 86_400_000;
    const team = { id: '6', displayName: 'Dallas Cowboys', abbreviation: 'DAL' };
    const event = (id, state, date) => ({ id, date, competitions: [{
      status: { type: { state, completed: state === 'post', detail: state === 'post' ? 'Final' : 'Scheduled' } },
      competitors: [{ homeAway: 'home', team, score: '14' },
        { homeAway: 'away', team: { id: '1', displayName: 'Opponent' }, score: '7' }]
    }] });
    const final = event('123', 'post', new Date(Date.now() - 7 * day).toISOString());
    const next = event('124', 'pre', new Date(Date.now() + 2 * day).toISOString());
    globalThis.fetch = async (url) => ({ ok: true, json: async () =>
      String(url).includes('/schedule?') ? { team, events: [final, next] }
      : String(url).includes('/summary?') ? { header: String(url).includes('124') ? next : final }
      : { team }
    });
  `;
  const child = fork(fileURLToPath(new URL("../server.js", import.meta.url)), [], {
    cwd: new URL("../", import.meta.url),
    execArgv: ["--import", `data:text/javascript,${encodeURIComponent(preload)}`],
    env: { ...process.env, PORT: String(port), SCOREBOARD_CONFIG: fileURLToPath(new URL("./fixtures/static-assets-config.json", import.meta.url)) },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  t.after(async () => { const exited = once(child, "exit"); child.kill(); await exited; });
  await once(child.stdout, "data");
  for (const [value, expected, days] of [[null, "123", 1], ["3", "124", 3], ["1", "123", 1],
    ["5", "124", 5], ["7", "124", 7], ["invalid", "123", 1], [null, "123", 1]]) {
    const response = await fetch(`http://127.0.0.1:${port}/api/scoreboard${value === null ? "" : `?countdownDays=${value}`}`);
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.spotlight.id, expected);
    assert.equal(payload.countdownDays, days);
  }
});
