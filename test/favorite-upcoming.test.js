import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { favoriteUpcomingGames, renderFavoriteUpcoming } from "../public/favorite-upcoming.js";
import { favoriteTeam, belongsTo, favoriteGameStatuses } from "../public/favorite-status.js";
import { kickoffCountdown } from "../public/game-timing.js";

const favorites = [
  { key: "nfl:dal", name: "Dallas Cowboys", logo: "https://example.com/dal.png" },
  { key: "college-football:8", name: "Arkansas Razorbacks" },
  { key: "nba:24", name: "San Antonio Spurs" },
  { key: "mens-college-basketball:8", name: "Arkansas Razorbacks" },
];
function game(team, id, kickoffAt, extra = {}) {
  const league = team.key.split(":")[0];
  return { id, league, kickoffAt, state: "scheduled", homeAway: "away",
    selectedTeam: { id: league === "nfl" ? "6" : team.key.split(":")[1], abbreviation: league === "nfl" ? "DAL" : "FAV" },
    opponent: { id: "999", name: "Opponent" }, ...extra };
}

test("one next scheduled game per favorite sorts chronologically across all four leagues", () => {
  const schedules = Object.fromEntries(favorites.map((team, index) => [team.key, { games: [
    game(team, "later", "2026-11-20T18:00:00Z"),
    game(team, "next", `2026-11-0${9 - index}T18:00:00Z`),
    game(team, "final", "2026-11-04T18:00:00Z", { state: "final" }),
    game(team, "cancelled", "2026-11-05T18:00:00Z", { state: "unknown", status: "Canceled" }),
  ] }]));
  const before = structuredClone(schedules);
  const rows = favoriteUpcomingGames(favorites, schedules);
  assert.deepEqual(rows.map(({ league }) => league), ["NCAAM", "NBA", "NCAAF", "NFL"]);
  assert.ok(rows.every(({ game }) => game.id === "next"));
  assert.deepEqual(schedules, before, "selection must not mutate cached schedules");
});

test("live games take priority per favorite and sort before future games across all four leagues", () => {
  for (const team of favorites) {
    const live = game(team, "live", null, { state: "live", status: "Halftime" });
    const schedules = Object.fromEntries(favorites.map((favorite) => [favorite.key, { games: [
      game(favorite, "next", "2026-11-07T18:00:00Z"),
    ] }]));
    schedules[team.key].games.push(live, game(team, "final", "2026-11-01T18:00:00Z", { state: "final" }));
    const before = structuredClone(schedules);
    const rows = favoriteUpcomingGames(favorites, schedules);
    assert.equal(rows.length, favorites.length);
    assert.equal(rows[0].team.key, team.key);
    assert.equal(rows[0].game.id, "live", "a live game wins even without a start timestamp");
    assert.ok(rows.slice(1).every(({ game }) => game.id === "next"));
    assert.deepEqual(schedules, before);
    schedules[team.key].games[1] = { ...live, state: "final" };
    assert.equal(favoriteUpcomingGames(favorites, schedules).find((row) => row.team.key === team.key).game.id, "next");
  }
});

test("TBD dates retain their day, unknown dates and missing games sort last, and ties retain favorite order", () => {
  const schedule = (team, kickoffAt, extra) => ({ games: [game(team, "next", kickoffAt, extra)] });
  const schedules = {
    [favorites[0].key]: schedule(favorites[0], "2026-11-07T00:00:00Z", { timeTbd: true }),
    [favorites[1].key]: schedule(favorites[1], "2026-11-07T18:00:00Z"),
    [favorites[2].key]: schedule(favorites[2], "2026-11-08T18:00:00Z"),
    [favorites[3].key]: schedule(favorites[3], null, { timeTbd: true }),
  };
  assert.deepEqual(favoriteUpcomingGames(favorites, schedules).map(({ team }) => team.key),
    [favorites[1].key, favorites[0].key, favorites[2].key, favorites[3].key]);
  schedules[favorites[0].key] = schedule(favorites[0], "2026-11-07T18:00:00Z");
  assert.equal(favoriteUpcomingGames(favorites, schedules)[0].team.key, favorites[0].key);
  schedules[favorites[0].key] = { games: [] };
  const rows = favoriteUpcomingGames(favorites, schedules);
  assert.equal(rows.at(-1).team.key, favorites[0].key);
  assert.equal(rows.at(-1).game, null);
  assert.equal(rows.at(-1).loaded, true);
});

test("matching isolates leagues and teams, including NFL aliases and opponent-oriented games", () => {
  const dal = game(favorites[0], "dal", "2026-11-07T18:00:00Z");
  const spurs = game(favorites[2], "spurs", "2026-11-07T18:00:00Z");
  const rows = favoriteUpcomingGames(favorites, {
    [favorites[0].key]: { games: [dal] },
    [favorites[1].key]: { games: [game(favorites[3], "wrong-league", "2026-11-07T18:00:00Z")] },
    [favorites[2].key]: { games: [{ ...spurs, selectedTeam: spurs.opponent, opponent: spurs.selectedTeam }] },
  });
  assert.equal(rows[0].game.id, "dal");
  assert.equal(rows[1].game.id, "spurs");
  assert.equal(rows[1].opponent.name, "Opponent");
  assert.equal(rows[1].home, true);
  assert.equal(rows.find(({ team }) => team.key === favorites[1].key).game, null);
  assert.equal(rows.find(({ team }) => team.key === favorites[3].key).loaded, false);
});

function element(tagName) {
  return { tagName, children: [], hidden: false, dataset: {}, scrollTop: 0, attributes: {}, listeners: {},
    replaceChildren(...children) { this.children = children; }, append(...children) { this.children.push(...children); },
    setAttribute(key, value) { this.attributes[key] = value; }, addEventListener(key, listener) { this.listeners[key] = listener; },
    classList: { contains() { return false; }, toggle() {}, add() {} }, style: { setProperty() {} } };
}
const document = { createElement: element };
function text(node) { return [node.textContent ?? "", ...node.children.map(text)].filter(Boolean).join(" "); }

test("rows render full favorite names, league, opponent, start times, empty and stale states safely", () => {
  const list = element();
  const rows = favoriteUpcomingGames(favorites, {
    [favorites[0].key]: { games: [game(favorites[0], "next", "2026-11-07T18:00:00Z")], stale: true },
    [favorites[1].key]: { games: [] },
    [favorites[2].key]: { stale: true },
  });
  renderFavoriteUpcoming(list, rows, { document, kickoffText: () => "SAT, NOV 7 · 12:00 PM" });
  assert.match(text(list), /Dallas Cowboys NFL @ Opponent SAT, NOV 7 · 12:00 PM Schedule delayed/);
  assert.match(text(list), /No live or upcoming game listed/);
  assert.match(text(list), /Schedule unavailable · retrying/);
  assert.match(text(list), /Loading schedule…/);
  renderFavoriteUpcoming(list, [], { document });
  assert.match(text(list), /Add favorite teams/);
});

test("live rows show LIVE and provider status instead of kickoff, and link to the live game", () => {
  const list = element();
  for (const status of ["2nd Quarter · 54.9", "Halftime", null]) {
    const live = game(favorites[2], "live", "2026-11-06T18:00:00Z", { state: "live", status });
    renderFavoriteUpcoming(list, favoriteUpcomingGames([favorites[2]], { [favorites[2].key]: { games: [live] } }),
      { document, kickoffText() { assert.fail("live games must not render kickoff text"); } });
    const link = list.children[0].children[0];
    assert.match(text(link), /LIVE/);
    if (status) assert.ok(text(link).includes(status));
    assert.match(link.attributes["aria-label"], /LIVE/);
    assert.equal(new URL(link.href, "http://localhost").searchParams.get("game"), "live");
  }
});

test("NFL and NCAAF interruptions retain the current matchup, status and link until play resumes or finishes", () => {
  for (const team of favorites.slice(0, 2)) {
    for (const status of ["Delayed", "Suspended", "Weather delay"]) {
      const current = game(team, "current", null, { state: "unknown", status });
      const next = game(team, "next-week", "2026-11-14T18:00:00Z");
      const scheduledFavorite = favorites.find((favorite) => favorite.key !== team.key);
      const teams = [scheduledFavorite, team];
      const schedules = {
        [team.key]: { games: [next, current], stale: true },
        [scheduledFavorite.key]: { games: [game(scheduledFavorite, "scheduled", "2026-11-07T18:00:00Z")] },
      };
      const before = structuredClone(schedules);
      const rows = favoriteUpcomingGames(teams, schedules);
      assert.equal(rows[0].game.id, "current", "interruptions precede scheduled games even without a kickoff timestamp");
      const rotation = favoriteGameStatuses([team], [{ league: current.league, games: schedules[team.key].games }]);
      assert.equal(rotation[team.key].id, rows[0].game.id);
      const list = element();
      renderFavoriteUpcoming(list, [rows[0]], { document,
        kickoffText() { assert.fail("an interruption must show its status rather than its kickoff"); } });
      const link = list.children[0].children[0];
      assert.ok(text(link).includes(status));
      assert.ok(link.attributes["aria-label"].includes(status));
      assert.doesNotMatch(text(link), /LIVE/, "an interruption is not active play");
      assert.equal(new URL(link.href, "http://localhost").searchParams.get("game"), "current");
      assert.deepEqual(schedules, before, "cached provider state stays unchanged");

      current.state = "live";
      current.status = "3rd Quarter";
      assert.equal(favoriteUpcomingGames(teams, schedules)[0].game.id, "current");
      current.state = "final";
      assert.equal(favoriteUpcomingGames(teams, schedules).find((row) => row.team.key === team.key).game.id, "next-week");
      for (const status of ["Postponed", "Canceled", "Cancelled", "Status unavailable"]) {
        current.state = "unknown";
        current.status = status;
        assert.equal(favoriteUpcomingGames(teams, schedules).find((row) => row.team.key === team.key).game.id, "next-week");
      }
    }
  }
});

test("upcoming rows are full-card links to the exact game; missing schedules are not interactive", () => {
  const list = element();
  const schedules = Object.fromEntries(favorites.map((team, index) => [team.key, {
    games: [game(team, `next/${index}`, "2026-11-07T18:00:00Z")], stale: index === 0,
  }]));
  renderFavoriteUpcoming(list, favoriteUpcomingGames(favorites, schedules), { document, kickoffText: () => "SAT, NOV 7 · 12:00 PM" });
  for (const [index, item] of list.children.entries()) {
    const link = item.children[0];
    assert.equal(link.tagName, "a");
    const url = new URL(link.href, "http://localhost");
    assert.equal(url.pathname, "/");
    assert.equal(url.searchParams.get("league"), favorites[index].key.split(":")[0]);
    assert.equal(url.searchParams.get("game"), `next/${index}`);
    assert.equal(url.searchParams.get("team"), favorites[index].key, "retain the favorite even when it is away");
    assert.equal(url.searchParams.has("previewUntil"), false, "rendering must not start a preview timer");
    assert.match(link.attributes["aria-label"], /Open .* at Opponent, SAT, NOV 7/);
    assert.match(text(link), /Opponent SAT, NOV 7/);
  }
  renderFavoriteUpcoming(list, favoriteUpcomingGames(favorites, {
    [favorites[0].key]: { games: [] }, [favorites[1].key]: { stale: true },
  }), { document, kickoffText: () => "" });
  for (const item of list.children) {
    assert.equal(item.children[0].tagName, "div");
    assert.equal(item.children[0].href, undefined);
    assert.deepEqual(item.children[0].listeners, {});
  }
});

const source = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
function panelFixture(storage = new Map(), { replay = false } = {}) {
  let fieldRenders = 0;
  const nodes = new Map();
  const node = (selector) => {
    if (!nodes.has(selector)) nodes.set(selector, element());
    return nodes.get(selector);
  };
  node("#favorite-upcoming").hidden = true;
  const functions = source.slice(source.indexOf("const PLAY_VIEW_KEY"), source.indexOf('\ndocument.querySelector("#drive-current").addEventListener'));
  const countdown = source.slice(source.indexOf("function updateCountdown()"), source.indexOf("function setFeedState("));
  const state = runInNewContext(`let driveGameId, selectedDriveId, renderedDriveId, renderedLastPlayId;
    let favoriteTeams = [], favoriteSchedulesByKey = {}, lastPayload = null, displayedGame = null;
    ${functions}
    ${countdown}
    replayMode = ${replay};
    ({ renderDrives(game) { displayedGame = game; renderDrives(game); }, renderUpcomingFavorites, updateCountdown, set(favorites, schedules, payload) {
      favoriteTeams = favorites; favoriteSchedulesByKey = schedules; lastPayload = payload;
    } })`, {
    document: { ...document, querySelector: node }, favoriteUpcomingGames, renderFavoriteUpcoming, favoriteTeam, belongsTo,
    kickoffCountdown, kickoffText: (game) => game.kickoffAt, reducedMotion: { matches: true },
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    ballPlacement: { update() {} }, renderFieldDrive() { fieldRenders++; }, driveSummaryLabel: () => "",
    playDownDistance: () => "", scoringPlayColor: () => null, updateBallMarkers() {},
    elements: { gameClock: { textContent: "" } },
  });
  return { ...state, node, get fieldRenders() { return fieldRenders; } };
}

test("countdowns replace plays in every league; live/final/halftime default to play-by-play with a toggle", () => {
  for (const team of favorites) {
    const panel = panelFixture();
    const next = game(team, "next", new Date(Date.now() + 60_000).toISOString());
    panel.set([team], { [team.key]: { games: [next] } });
    panel.renderDrives(next);
    assert.equal(panel.node("#final-view-toggle").hidden, true);
    assert.equal(panel.node("#favorite-upcoming").hidden, false);
    assert.equal(panel.node("#drive-content").hidden, true);
    assert.equal(panel.node("#plays-heading").textContent, "FAVORITES UPCOMING");
    assert.equal(panel.node("#drive-history").hidden, true);
    for (const state of ["live", "final"]) {
      panel.renderDrives({ ...next, state, status: "Halftime", period: 2 });
      assert.equal(panel.node("#favorite-upcoming").hidden, true);
      assert.equal(panel.node("#drive-content").hidden, false);
      assert.notEqual(panel.node("#plays-heading").textContent, "FAVORITES UPCOMING");
      assert.equal(panel.node("#final-view-toggle").hidden, false);
    }
  }
});

test("selected future games keep favorites upcoming outside the countdown window in every league", () => {
  const kickoffAt = new Date(Date.now() + 3 * 24 * 60 * 60_000).toISOString();
  const schedules = Object.fromEntries(favorites.map((team) => [team.key, {
    games: [game(team, "favorite-next", kickoffAt)],
  }]));
  for (const team of favorites) {
    for (const start of [{ kickoffAt }, { kickoffAt, timeTbd: true }, { kickoffAt: null }, { kickoffAt: "invalid" }]) {
      const panel = panelFixture();
      const selected = game(team, "selected-future", kickoffAt, {
        ...start, selectedTeam: { id: "unrelated", name: "Not a favorite" },
        sport: ["nba", "mens-college-basketball"].includes(team.key.split(":")[0]) ? "basketball" : "football",
      });
      assert.equal(kickoffCountdown(selected), null);
      panel.set(favorites, schedules, { spotlight: selected });
      panel.renderDrives(selected);
      assert.equal(panel.node("#favorite-upcoming").hidden, false);
      assert.equal(panel.node("#drive-content").hidden, true);
      assert.equal(panel.node("#final-view-toggle").hidden, true);
      assert.equal(panel.node("#plays-heading").textContent, "FAVORITES UPCOMING");
      assert.equal(panel.node(".play-panel").attributes["aria-label"], "Favorites upcoming games");
      assert.equal(panel.node("#favorite-upcoming-list").children.length, favorites.length);
      for (const favorite of favorites) assert.ok(text(panel.node("#favorite-upcoming-list")).includes(favorite.name));
      assert.doesNotMatch(text(panel.node("#favorite-upcoming-list")), /Not a favorite/);
      const renders = panel.fieldRenders;
      panel.updateCountdown();
      assert.equal(panel.node("#kickoff-countdown").hidden, true, "the countdown still only appears within 24 hours");
      assert.equal(panel.node("#favorite-upcoming").hidden, false);
      assert.equal(panel.fieldRenders, renders, "countdown ticks do not redraw the future game");
    }
  }
});

test("live and final games toggle favorites and plays in every league, preserving the choice across refreshes and reloads", () => {
  for (const [team, state] of favorites.flatMap((team) => ["live", "final"].map((state) => [team, state]))) {
    const storage = new Map(), panel = panelFixture(storage);
    const final = game(team, "current", "2026-11-01T18:00:00Z", { state,
      sport: team.key.includes("basketball") || team.key.startsWith("nba:") ? "basketball" : "football",
      plays: [{ id: "last", text: "End of game.", period: 4, clock: "0:00" }] });
    const next = game(team, "next", new Date(Date.now() + 60_000).toISOString());
    const schedules = { [team.key]: { games: [final, next] } };
    panel.set([team], schedules);
    panel.renderDrives(final);
    const button = panel.node("#final-view-toggle");
    assert.equal(button.hidden, false);
    assert.equal(button.textContent, "Upcoming Games");
    assert.match(text(panel.node("#recent-plays")), /End of game/);
    button.listeners.click();
    assert.equal(button.textContent, "Play-by-Play");
    assert.equal(panel.node("#drive-content").hidden, true);
    assert.equal(panel.node("#favorite-upcoming").hidden, false);
    assert.equal(panel.node("#plays-heading").textContent, "FAVORITES UPCOMING");
    assert.match(text(panel.node("#favorite-upcoming-list")), /Opponent/);
    const renders = panel.fieldRenders;
    for (let tick = 0; tick < 5; tick++) panel.updateCountdown();
    assert.equal(panel.fieldRenders, renders, "the countdown tick must not redraw the final view every second");
    panel.renderDrives(final);
    panel.renderUpcomingFavorites();
    assert.equal(panel.node("#favorite-upcoming").hidden, false, "score and schedule refreshes preserve the choice");

    const reloaded = panelFixture(storage);
    reloaded.set([team], schedules);
    reloaded.renderDrives({ ...final, id: "different-final" });
    assert.equal(reloaded.node("#favorite-upcoming").hidden, false, "the preference survives reload and a different final game");
    reloaded.renderDrives({ ...final, state: "live" });
    assert.equal(reloaded.node("#favorite-upcoming").hidden, false, "live games retain the upcoming preference too");
    assert.equal(reloaded.node("#final-view-toggle").hidden, false);
    reloaded.renderDrives({ ...final, state: "live", status: "Halftime" });
    assert.equal(reloaded.node("#favorite-upcoming").hidden, false);
    reloaded.renderDrives(next);
    assert.equal(reloaded.node("#favorite-upcoming").hidden, false);
    assert.equal(reloaded.node("#final-view-toggle").hidden, true);
    reloaded.renderDrives(final);
    assert.equal(reloaded.node("#final-view-toggle").textContent, "Play-by-Play");
    reloaded.node("#final-view-toggle").listeners.click();
    assert.equal(reloaded.node("#drive-content").hidden, false);
    assert.equal(reloaded.node("#favorite-upcoming").hidden, true);
    assert.match(text(reloaded.node("#recent-plays")), /End of game/);
    reloaded.updateCountdown();
    const again = panelFixture(storage);
    again.renderDrives(final);
    assert.equal(again.node("#favorite-upcoming").hidden, true, "switching back persists too");
  }
});

test("panel preferences tolerate unavailable storage and ignore clicks outside live/final games", () => {
  const panel = panelFixture({ get() { throw Error("blocked"); }, set() { throw Error("blocked"); } });
  const final = game(favorites[0], "final", "2026-11-01T18:00:00Z", { state: "final" });
  panel.renderDrives(final);
  panel.node("#final-view-toggle").listeners.click();
  panel.renderDrives(final);
  assert.equal(panel.node("#favorite-upcoming").hidden, false);
  for (const state of ["scheduled", "unknown"]) {
    panel.renderDrives({ ...final, state });
    panel.node("#final-view-toggle").listeners.click();
  }
  panel.renderDrives(final);
  assert.equal(panel.node("#favorite-upcoming").hidden, false);
  panel.renderDrives({ ...final, state: "live" });
  panel.node("#final-view-toggle").listeners.click();
  assert.equal(panel.node("#favorite-upcoming").hidden, true);
});

test("replays always show plays across steps and reloads without changing the dashboard's upcoming preference", () => {
  for (const team of favorites) {
    const storage = new Map([["scoreboard-final-play-view", "upcoming"]]);
    for (let reload = 0; reload < 2; reload++) {
      const panel = panelFixture(storage, { replay: true });
      for (const state of ["live", "final", "live"]) {
        panel.renderDrives(game(team, "recorded", "2026-11-01T18:00:00Z", { state,
          plays: [{ id: state, text: `Recorded ${state} play`, period: 1, clock: "15:00" }] }));
        panel.updateCountdown();
        assert.equal(panel.node("#favorite-upcoming").hidden, true);
        assert.equal(panel.node("#drive-content").hidden, false);
        assert.equal(panel.node("#final-view-toggle").hidden, true);
        assert.match(text(panel.node("#recent-plays")), new RegExp(`Recorded ${state} play`));
        panel.node("#final-view-toggle").listeners.click();
        assert.equal(panel.node("#favorite-upcoming").hidden, true);
        assert.equal(storage.get("scoreboard-final-play-view"), "upcoming");
      }
    }
    const dashboard = panelFixture(storage);
    dashboard.renderDrives(game(team, "current", "2026-11-07T18:00:00Z", { state: "live" }));
    assert.equal(dashboard.node("#favorite-upcoming").hidden, false);
    assert.equal(dashboard.node("#final-view-toggle").hidden, false);
  }
});

test("fresh active payload replaces cached game state without erasing other favorites or later matchups", () => {
  const panel = panelFixture();
  const scheduled = game(favorites[0], "current", new Date(Date.now() + 60_000).toISOString());
  const next = game(favorites[0], "next", "2026-12-01T18:00:00Z");
  panel.set(favorites, { [favorites[0].key]: { games: [scheduled, next], refreshedAt: "2026-11-06T18:00:00Z" } },
    { spotlight: { ...scheduled, state: "live" }, refreshedAt: "2026-11-06T18:01:00Z" });
  panel.renderDrives(scheduled);
  assert.match(text(panel.node("#favorite-upcoming-list")), /LIVE/);
  assert.doesNotMatch(text(panel.node("#favorite-upcoming-list")), /2026-12-01T18:00:00Z/);
  assert.equal(panel.node("#favorite-upcoming-list").children.length, 4);
  assert.match(text(panel.node("#favorite-upcoming-list")), /Loading schedule/);
  panel.set(favorites, { [favorites[0].key]: { games: [scheduled, next], refreshedAt: "2026-11-06T18:00:00Z" } },
    { spotlight: { ...scheduled, state: "final" }, refreshedAt: "2026-11-06T18:02:00Z" });
  panel.renderUpcomingFavorites();
  assert.doesNotMatch(text(panel.node("#favorite-upcoming-list")), /LIVE/);
  assert.match(text(panel.node("#favorite-upcoming-list")), /2026-12-01T18:00:00Z/);
});

test("schedule refresh works for a single favorite and watched games, preserving stale listings", async () => {
  const requests = [];
  let response;
  let renders = 0;
  const functions = source.slice(source.indexOf("function setFavoriteTeams("), source.indexOf("\nasync function refreshScoreboard("));
  const refresh = runInNewContext(`let favoriteTeams = [], favoriteRosterVersion = 0, favoriteStatuses = {},
    favoriteSchedulesByKey = {}, favoriteStatusTimes = {}, favoriteStatusDeadlines = {}, favoriteStatusesReady = false,
    favoriteStatusTimer = null, favoriteStatusRunningVersion = null, lastPayload = null, activeTeamKey = null;
    const watchedGame = { id: 'watched', league: 'nba' };
    ${functions}
    ({ setFavoriteTeams, refreshFavoriteStatuses,
      get schedules() { return favoriteSchedulesByKey; },
      due(key) { favoriteStatusDeadlines[key] = 0; } })`, {
    fetch: async (url) => { requests.push(url); if (response instanceof Error) throw response;
      return { ok: true, json: async () => response }; },
    AbortSignal, setTimeout: () => 1, clearTimeout() {},
    renderUpcomingFavorites() { renders++; }, maybeAutoSelectFavorite() {}, updateFavoriteStatusFromPayload() {},
    statusFromFavoriteSchedule: () => null, favoriteHold: null,
  });
  const team = favorites[2];
  const next = game(team, "next", "2026-12-01T18:00:00Z");
  refresh.setFavoriteTeams([team]);
  response = { games: [next], refreshedAt: "2026-11-06T18:00:00Z", nextRefreshAt: Date.now() + 60_000 };
  await refresh.refreshFavoriteStatuses();
  assert.deepEqual(requests, ["/api/favorite-games?team=nba%3A24"]);
  assert.equal(refresh.schedules[team.key].games[0].id, "next");
  response = new Error("Offline");
  refresh.due(team.key);
  await refresh.refreshFavoriteStatuses();
  assert.equal(refresh.schedules[team.key].stale, true);
  assert.equal(refresh.schedules[team.key].games[0].id, "next");
  refresh.setFavoriteTeams([]);
  assert.equal(Object.keys(refresh.schedules).length, 0);
  assert.ok(renders >= 4, "loading, successful, stale and removed favorites rerender immediately");
});
