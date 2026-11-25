import test from "node:test";
import assert from "node:assert/strict";
import { browseGames, createGameBrowser, gameDate, isValidGameDate } from "../src/game-browser.js";
import { startTeamPicker } from "../public/team-picker.js";
import { readFile } from "node:fs/promises";

test("Scores opens Favorites without an active-league override", async () => {
  const [dashboard, app] = await Promise.all([
    "../public/index.html", "../public/app.js",
  ].map((path) => readFile(new URL(path, import.meta.url), "utf8")));
  assert.match(dashboard, /<a id="browse-games"[^>]*href="\/games\?view=favorites">Scores<\/a>/);
  assert.doesNotMatch(app, /browse\.href\s*=/);
});

test("scores navigation has no decorative arrows and uses a compact, single-title header", async () => {
  const [dashboard, page, script, styles] = await Promise.all([
    "../public/index.html", "../public/games.html", "../public/games.js", "../public/styles.css",
  ].map((path) => readFile(new URL(path, import.meta.url), "utf8")));
  assert.doesNotMatch(dashboard, /id="back-favorites"/);
  assert.match(dashboard, /id="team-picker"/);
  assert.doesNotMatch(page + script, /↗|←|game-card-arrow|AROUND THE LEAGUE/);
  assert.equal((page.match(/id="games-title"/g) ?? []).length, 1);
  assert.match(page, /<h1 id="games-title">/);
  assert.match(page, /<h1 id="games-title">College football scores<\/h1>/);
  assert.match(page, /id="games-week-toggle"[^>]*aria-controls="games-week-menu" aria-expanded="false"/);
  assert.match(page, /id="games-week-options"[^>]*role="group" aria-label="Scores weeks"/);
  assert.match(styles, /\.games-heading\s*\{[^}]*gap: 12px;/);
  assert.match(styles, /\.team-menu\.games-week-menu\s*\{/);
  assert.match(styles, /\.games-week-options button\[aria-pressed="true"\]\s*\{/);
  assert.doesNotMatch(script, /timeZoneName/);
  assert.match(page, /<footer class="games-footer">[\s\S]*id="games-status" role="status"/);
  assert.doesNotMatch(page.match(/<header class="games-heading">[\s\S]*?<\/header>/)?.[0], /Updated|games-status/);
});

function event(id, date, ranks = [null, null], state = "pre") {
  return { id, date, name: `Game ${id}`, competitions: [{ date,
    status: { type: { state, detail: state === "pre" ? "Scheduled" : "Live" } },
    competitors: ["home", "away"].map((homeAway, i) => ({ homeAway, score: "7",
      curatedRank: { current: ranks[i] }, team: { id: String(i + 1), displayName: `Team ${i + 1}`, location: "City", name: "Team" } })),
  }] };
}

test("college shows either ranked competitor, excludes sentinels, and sorts all states by kickoff", () => {
  const payload = { events: [event("3", "2026-10-31T23:00Z", [1, 2]),
    event("1", "2026-10-31T16:00Z", [99, 25], "in"),
    event("2", "2026-10-31T19:00Z", [null, 99]), { id: "broken" }] };
  assert.deepEqual(browseGames(payload, "college-football").map((game) => game.id), ["1", "3"]);
  assert.deepEqual(browseGames(payload, "nfl").map((game) => game.id), ["1", "2", "3"]);
});

test("NCAAM shows ranked matchups while NBA shows the full date slate", () => {
  const payload = { events: [event("3", "2026-11-06T23:00Z", [1, 99]),
    event("1", "2026-11-06T16:00Z", [99, 25]), event("2", "2026-11-06T19:00Z", [null, 99])] };
  assert.deepEqual(browseGames(payload, "mens-college-basketball").map((game) => game.id), ["1", "3"]);
  assert.deepEqual(browseGames(payload, "nba").map((game) => game.id), ["1", "2", "3"]);
});

test("basketball dates follow the scoreboard timezone, validate calendar days, and cache by date", async () => {
  let time = Date.parse("2026-11-07T05:30:00Z"); // November 6 in Chicago.
  const calls = [];
  const browser = createGameBrowser({ now: () => time, timeZone: "America/Chicago", fetchImpl: async (url) => {
    calls.push(new URL(url));
    return { ok: true, json: async () => ({ events: [], season: { year: 2027 } }) };
  } });
  assert.equal(gameDate(time, "America/Chicago"), "20261106");
  assert.equal(isValidGameDate("20260229"), false);
  assert.equal(isValidGameDate("20240229"), true);
  assert.equal(isValidGameDate("20261106x"), false);
  const current = await browser.list("nba");
  assert.equal(current.date, "20261106");
  assert.equal(current.currentDate, "20261106");
  assert.equal(calls[0].searchParams.get("dates"), "20261106");
  await browser.list("nba", null, { date: "20261105" });
  assert.equal(calls[1].searchParams.get("dates"), "20261105");
  time = Date.parse("2026-11-07T06:30:00Z"); // Chicago date has advanced.
  assert.equal((await browser.list("nba")).date, "20261107");
  assert.equal(calls.length, 3, "today's cache cannot cross midnight");
  assert.throws(() => browser.list("nba", null, { date: "20260229" }), /Invalid game date/);
  assert.throws(() => browser.list("nfl", null, { date: "20261106" }), /Invalid game date/);
});

test("favorite status slate includes unranked college games without per-team feeds", async () => {
  let calls = 0, now = 0;
  const browser = createGameBrowser({ now: () => now, fetchImpl: async (url) => {
    calls++;
    assert.match(url, /college-football\/scoreboard\?limit=1000$/);
    return { ok: true, json: async () => ({ events: [event("unranked", "2026-10-31T16:00Z")] }) };
  } });
  const options = { includeUnranked: true, ttlMs: 5 * 60_000 };
  const slate = await browser.list("college-football", null, options);
  assert.deepEqual(slate.games.map((game) => game.id), ["unranked"]);
  assert.equal(calls, 1);
  now = 4 * 60_000;
  await browser.list("college-football", null, options);
  assert.equal(calls, 1, "favorite status uses a five-minute shared server cache");
  now = 5 * 60_000 + 1;
  await browser.list("college-football", null, options);
  assert.equal(calls, 2);
  assert.throws(() => browser.list("nfl", null, { includeUnranked: true }), /Unranked games/);
  assert.throws(() => browser.list("college-football", 4, { includeUnranked: true }), /Unranked games/);
});

test("list feeds are league-isolated, deduplicated and fall back to stale scores", async () => {
  let time = 0, calls = [], offline = false;
  const browser = createGameBrowser({ now: () => time, fetchImpl: async (url) => {
    calls.push(url);
    if (offline) throw new Error("Offline");
    return { ok: true, json: async () => ({ events: [event("1", "2026-10-31T16:00Z", [1, null])] }) };
  } });
  const [a, b] = await Promise.all([browser.list("nfl"), browser.list("nfl")]);
  assert.equal(calls.length, 1);
  assert.deepEqual(a, b);
  await browser.list("college-football");
  assert.equal(calls.length, 2);
  assert.ok(calls.every((url) => !url.includes("groups=80")), "do not use the truncated broad FBS slate");
  offline = true;
  time = 16_000;
  const stale = await browser.list("nfl");
  assert.equal(stale.stale, true);
  assert.equal(stale.games[0].id, "1");
  assert.equal(stale.refreshedAt, a.refreshedAt);
});

test("scores can load a selected regular-season week and reject out-of-range weeks", async () => {
  const calls = [];
  const browser = createGameBrowser({ now: () => Date.parse("2026-11-02T18:00:00Z"), fetchImpl: async (url) => {
    calls.push(new URL(url));
    return { ok: true, json: async () => ({ events: [], season: { year: 2026, type: 2 }, week: { number: 17 } }) };
  } });
  const payload = await browser.list("nfl", 17);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].searchParams.has("season"), false);
  assert.equal(calls[0].searchParams.has("dates"), false);
  assert.equal(calls[0].searchParams.get("seasontype"), "2");
  assert.equal(calls[0].searchParams.get("week"), "17");
  assert.equal(payload.week, 17);
  assert.equal(payload.season, 2026);
  assert.deepEqual(payload.games, []);
  assert.throws(() => browser.list("nfl", 19), /Invalid game week/);
  assert.throws(() => browser.list("college-football", 17), /Invalid game week/);
});

test("watching fetches the exact event summary, not a team's selected schedule game", async () => {
  const game = event("123", "2026-10-31T16:00Z", [2, null], "in");
  const calls = [];
  const browser = createGameBrowser({ timeZone: "America/New_York", fetchImpl: async (url) => {
    calls.push(url);
    if (/\/teams\/[12]$/.test(url)) return { ok: true, json: async () => ({ team: {
      ...game.competitions[0].competitors.find((competitor) => url.endsWith(`/teams/${competitor.team.id}`)).team,
      groups: { id: "4" },
    } }) };
    if (url.endsWith("/groups/4")) return { ok: true, json: async () => ({ id: "4", isConference: true, shortName: "Big 12" }) };
    return { ok: true, json: async () => ({ header: { ...game, season: { year: 2026 } } }) };
  } });
  const payload = await browser.watch("college-football", "123");
  assert.equal(calls.length, 4);
  assert.match(calls[0], /college-football\/summary\?event=123$/);
  assert.equal(payload.spotlight.fieldConference.name, "Big 12");
  assert.equal(payload.spotlight.id, "123");
  assert.equal(payload.spotlight.state, "live");
  assert.equal(payload.team.id, "1");
  assert.equal(payload.nextGame, null);
  assert.equal(payload.timeZone, "America/New_York");
  assert.ok(Array.isArray(payload.spotlight.drives));
});

test("a dashboard game includes its own matchup predictor even without a next game", async () => {
  const game = event("401856733", "2026-10-31T16:00Z", [2, null]);
  const browser = createGameBrowser({ fetchImpl: async () => ({ ok: true, json: async () => ({
    header: game, predictor: { homeTeam: { id: "1", gameProjection: "26" },
      awayTeam: { id: "2", gameProjection: "74" } },
  }) }) });
  const payload = await browser.watch("college-football", game.id);
  assert.equal(payload.nextGame, null);
  assert.deepEqual(payload.spotlight.matchupPredictor, {
    selectedTeam: 26, opponent: 74, source: "ESPN Analytics",
  });
});

test("bad leagues, game IDs and mismatched summaries never load an unrelated game", async () => {
  const browser = createGameBrowser({ fetchImpl: async () => ({ ok: true, json: async () => ({ header: { id: "999" } }) }) });
  assert.throws(() => browser.list("mlb"));
  assert.throws(() => browser.watch("nfl", "../123"));
  await assert.rejects(browser.watch("nfl", "123"), /Mismatched game/);
});

for (const league of ["nfl", "college-football", "nba", "mens-college-basketball", "womens-college-basketball"]) {
  test(`${league}: a watched game advances its footer schedule on the first fresh final`, async () => {
    let time = Date.parse("2026-11-07T18:00Z");
    const current = event("200", "2026-11-07T17:00Z", [1, 2], "in");
    const next = event("201", "2026-11-14T17:00Z", [1, 2]);
    const browser = createGameBrowser({ now: () => time, fetchImpl: async (url) => {
      if (url.includes("/schedule?")) return { ok: true, json: async () => ({ events: [current, next] }) };
      const id = new URL(url).searchParams.get("event");
      if (id) return { ok: true, json: async () => ({ header: id === current.id ? current : next }) };
      return { ok: false, status: 503 };
    } });
    const live = await browser.watch(league, current.id);
    assert.equal(live.spotlight.state, "live");
    assert.equal(live.nextGame, null);
    current.competitions[0].status.type.state = "post";
    time += 16000;
    const final = await browser.watch(league, current.id);
    assert.equal(final.spotlight.state, "final");
    assert.equal(final.nextGame.id, next.id);
  });

  test(`${league}: completed Scores games load the selected team's next unplayed matchup, including away favorites`, async () => {
    const previous = event("100", "2026-10-24T16:00Z", [2, 3], "post");
    const latest = event("101", "2026-10-31T16:00Z", [2, 3], "post");
    const next = event("102", "2026-11-07T16:00Z", [2, 3]);
    const later = event("103", "2026-11-14T16:00Z", [2, 3]);
    for (const entry of [previous, latest, next, later]) {
      entry.season = { year: 2026 };
      entry.competitions[0].competitors[1].team.abbreviation = "AWY";
    }
    const calls = [];
    let time = Date.parse("2026-11-02T18:00:00Z");
    let scheduleFails = false, summaryFails = false, noNext = false;
    const browser = createGameBrowser({ now: () => time, fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes("/schedule?")) {
        assert.match(url, /teams\/[12]\/schedule\?season=2026$/);
        return { ok: !scheduleFails, json: async () => ({ events: noNext ? [latest, previous] : [later, latest, next, previous] }) };
      }
      const id = new URL(url).searchParams.get("event");
      const header = [previous, latest, next].find((entry) => entry.id === id);
      if (header) return { ok: !(id === next.id && summaryFails), json: async () => ({ header,
        predictor: { homeTeam: { id: "1", gameProjection: "65" }, awayTeam: { id: "2", gameProjection: "35" } } }) };
      return { ok: false, status: 503 };
    } });
    for (const id of [previous.id, latest.id]) {
      const result = await browser.watch(league, id, { teamKey: `${league}:awy` });
      assert.equal(result.spotlight.selectedTeam.id, "2");
      assert.equal(result.nextGame.id, next.id);
      assert.equal(result.nextGame.selectedTeam.id, "2");
      assert.equal(result.nextGame.matchupPredictor.selectedTeam, 35);
    }
    const count = calls.filter((url) => url.includes("/schedule?")).length;
    const future = await browser.watch(league, next.id, { teamKey: `${league}:2` });
    assert.equal(future.spotlight.matchupPredictor.selectedTeam, 35);
    assert.equal(calls.filter((url) => url.includes("/schedule?")).length, count,
      "future game predictions must not load or substitute a later game");
    summaryFails = true;
    time += 70_000;
    const missingOdds = await browser.watch(league, previous.id, { teamKey: `${league}:2` });
    assert.equal(missingOdds.nextGame.id, next.id);
    assert.equal(missingOdds.nextGame.matchupPredictor, undefined);
    assert.equal(missingOdds.nextGameDetailsUnavailable, true);
    scheduleFails = true;
    time += 70_000;
    const unavailable = await browser.watch(league, latest.id, { teamKey: `${league}:2` });
    assert.equal(unavailable.nextGame, null);
    assert.equal(unavailable.nextGameDetailsUnavailable, true);
    scheduleFails = false;
    noNext = true;
    time += 70_000;
    const ended = await browser.watch(league, previous.id, { teamKey: "other-league:2" });
    assert.equal(ended.spotlight.selectedTeam.id, "1", "a different league's favorite cannot select the away team");
    assert.equal(ended.nextGame, null);
  });
}

test("a failed first load retries after backoff, and an empty valid slate is not a feed error", async () => {
  let calls = 0, time = 0;
  const browser = createGameBrowser({ now: () => time, fetchImpl: async () => ({ ok: true,
    json: async () => ++calls === 1 ? {} : { events: [] },
  }) });
  await assert.rejects(browser.list("nfl"), /Missing game list/);
  await assert.rejects(browser.list("nfl"), /Missing game list/);
  assert.equal(calls, 1, "repeated clients do not hammer an invalid feed during backoff");
  time = 7_000;
  assert.deepEqual((await browser.list("nfl")).games, []);
  assert.equal(calls, 2);
});

for (const [search, generic] of [
  ["?league=nfl&game=123", true],
  ["?league=nfl&game=123&team=college-football:251&source=scores", true],
  ["?league=nfl&game=123&team=college-football:251", false],
]) test(`temporary watching preserves favorites and shows the correct picker: ${search}`, async () => {
  const originals = new Map(["document", "location", "localStorage", "fetch"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const writes = [];
  function node() {
    return { children: [], attributes: {}, listeners: {}, dataset: {},
      style: { setProperty(key, value) { this[key] = value; } },
      replaceChildren() { this.children = []; }, append(child) { this.children.push(child); },
      setAttribute(key, value) { this.attributes[key] = value; },
      removeAttribute(key) { delete this.attributes[key]; },
      addEventListener(key, listener) { (this.listeners[key] ??= []).push(listener); },
      querySelectorAll() { return []; },
    };
  }
  const nodes = new Map();
  const document = { querySelector: (selector) => {
    if (!nodes.has(selector)) nodes.set(selector, node());
    return nodes.get(selector);
  }, createElement: node, addEventListener() {} };
  const teams = [{ key: "nfl:dal", name: "Dallas Cowboys", mascot: "Cowboys" },
    { key: "college-football:251", name: "Texas Longhorns", mascot: "Longhorns" }];
  try {
    Object.assign(globalThis, { document, location: { search },
      localStorage: { getItem: (key) => key === "scoreboard-favorite" ? "college-football:251" : JSON.stringify(teams),
        setItem: (...args) => writes.push(args) },
      fetch: async () => ({ ok: true, json: async () => ({ defaultKey: "nfl:dal", teams }) }),
    });
    assert.equal(await startTeamPicker({ temporary: true }), "college-football:251");
    assert.deepEqual(writes, [], "opening a temporary game must never persist selection or favorites");
    assert.equal(nodes.get("#team-picker-toggle").children[0].textContent, generic ? "Favorites" : "Longhorns");
    assert.equal(nodes.get("#team-picker-toggle").attributes["data-generic"], String(generic));
    assert.equal(nodes.get("#team-picker-toggle").attributes["aria-current"], undefined);
    const links = nodes.get("#team-picker").children.map((item) => item.children.find((child) => child.className === "favorite-team"));
    assert.ok(links.every((link) => !link.attributes["aria-current"]));
    assert.equal(links[0].href, "/?team=nfl%3Adal&manual=1", "favorite navigation must drop the temporary game and start a manual hold");
    links[0].listeners.click[0]({});
    assert.deepEqual(writes, [["scoreboard-favorite", "nfl:dal"]]);
  } finally {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
