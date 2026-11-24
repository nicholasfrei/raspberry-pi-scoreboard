import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { selectFavoriteKey, watchedGameReturnUrl } from "../public/favorite-scheduler.js";
import { favoriteGameStatuses, statusFromFavoriteSchedule } from "../public/favorite-status.js";
import { getCountdownDays } from "../public/countdown-settings.js";

const source = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const selectionCode = source.slice(source.indexOf("let refreshing = false;"), source.indexOf("async function refreshScoreboard()"));
const restoreSelection = source.match(/^  if \(!watchedGame && watchParams\.get\("team"\) === activeTeamKey\).*$/m)?.[0];
assert.ok(restoreSelection, "automatic game identity is restored after choosing the active favorite");
const teams = ["8", "245", "251"].map((id) => ({ key: `college-football:${id}` }));
const [arkansas, am, texas] = teams.map((team) => team.key);
const now = Date.parse("2026-11-07T23:00:00Z");
const game = (team, id, state, kickoffAt) => ({
  id, league: "college-football", selectedTeam: { id: team.split(":")[1] }, opponent: { id: "1" },
  state, kickoffAt, timeTbd: false,
});

function page(url, schedules) {
  const navigations = [];
  const location = { href: url, search: new URL(url).search, replace: (href) => navigations.push(href) };
  const context = {
    URL, URLSearchParams, Date: class extends Date { static now() { return now; } }, AbortSignal,
    location, history: { replaceState(_state, _title, href) { location.href = href; location.search = new URL(href).search; } },
    favoriteGameStatuses, statusFromFavoriteSchedule, selectFavoriteKey, getCountdownDays,
    favoriteTeams: teams, favoriteStatuses: {}, favoriteStatusTimes: {}, favoriteSchedulesByKey: {},
    favoriteStatusDeadlines: {}, favoriteRosterVersion: 0, favoriteStatusesReady: false,
    favoriteStatusRunningVersion: null, favoriteStatusTimer: null, favoriteNavigationPending: false, lastPayload: null,
    renderUpcomingFavorites() {}, setTimeout() { return 1; }, clearTimeout() {},
    fetch: async (url) => ({ ok: true, json: async () => ({ league: "college-football",
      games: schedules[new URL(url, location.href).searchParams.get("team")],
      refreshedAt: new Date(now).toISOString(), nextRefreshAt: now + 60_000 }) }),
  };
  runInNewContext(`${selectionCode}
    activeTeamKey = watchParams.get("team");
    ${restoreSelection}
    globalThis.app = {
      async schedules() {
        favoriteStatusDeadlines = {};
        await refreshFavoriteStatuses();
      },
      scoreboard(spotlight, stale = false) {
        lastPayload = { spotlight, stale, refreshedAt: new Date(Date.now()).toISOString() };
        updateFavoriteStatusFromPayload(lastPayload);
        maybeAutoSelectFavorite();
      },
      status() { return favoriteStatuses[activeTeamKey]; },
    };`, context);
  return { ...context.app, navigations, location };
}

test("automatic football selection survives reload and both response orders without cycling previous finals", async () => {
  for (const scoreboardFirst of [true, false]) {
    const oldAm = game(am, "am-past", "final", "2026-11-07T20:00:00Z");
    const oldTexas = game(texas, "texas-past", "final", "2026-11-07T17:00:00Z");
    const nextTexas = game(texas, "texas-next", "scheduled", "2026-11-10T18:00:00Z");
    const schedules = {
      [arkansas]: [game(arkansas, "ark-past", "final", "2026-11-07T17:00:00Z")],
      [am]: [oldAm, game(am, "am-next", "scheduled", "2026-11-14T18:00:00Z")],
      [texas]: [oldTexas, nextTexas],
    };
    const first = page(`http://localhost:4173/?team=${encodeURIComponent(am)}`, schedules);
    first.scoreboard(oldAm);
    await first.schedules();
    assert.equal(first.navigations.length, 1);
    const destination = new URL(first.navigations[0]);
    assert.equal(destination.searchParams.get("team"), texas);
    assert.equal(destination.searchParams.get("autoGame"), "texas-next");

    for (let reload = 0; reload < 3; reload++) {
      const next = page(destination.href, schedules);
      if (scoreboardFirst) next.scoreboard(oldTexas);
      await next.schedules();
      next.scoreboard(oldTexas);
      await next.schedules();
      assert.equal(next.status().id, "texas-next");
      assert.equal(next.navigations.length, 0, "the previous final cannot advance the selected upcoming game");

      next.scoreboard({ ...nextTexas, state: "live" }, true);
      assert.equal(new URL(next.location.href).searchParams.get("autoGame"), "texas-next", "stale data cannot release the selection");
      next.scoreboard({ ...nextTexas, state: "live" });
      assert.equal(new URL(next.location.href).searchParams.has("autoGame"), false, "normal tracking resumes when the spotlight catches up");
      next.scoreboard({ ...nextTexas, state: "final" });
      assert.equal(next.navigations.length, 1, "the selected game's own final can advance normally");
      assert.equal(new URL(next.navigations[0]).searchParams.get("team"), am);
    }
  }
});

test("a gap selection yields to a live favorite without losing its identity to an old final", async () => {
  const schedules = {
    [arkansas]: [game(arkansas, "ark-live", "live", "2026-11-07T21:00:00Z")],
    [am]: [game(am, "am-next", "scheduled", "2026-11-14T18:00:00Z")],
    [texas]: [game(texas, "texas-next", "scheduled", "2026-11-10T18:00:00Z")],
  };
  const next = page(`http://localhost:4173/?team=${encodeURIComponent(texas)}&autoGame=texas-next`, schedules);
  await next.schedules();
  assert.equal(next.navigations.length, 1);
  assert.equal(new URL(next.navigations[0]).searchParams.get("team"), arkansas);
  assert.equal(new URL(next.navigations[0]).searchParams.get("autoGame"), "ark-live");
});

test("returning from a watched game removes automatic favorite identity", () => {
  assert.equal(watchedGameReturnUrl("http://localhost:4173/?team=nfl:dal&autoGame=old&game=123&league=nfl&other=kept"),
    "http://localhost:4173/?other=kept");
});
