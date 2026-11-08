import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { WATCHED_GAME_HOLD_KEY, WATCHED_GAME_PREVIEW_MS } from "../public/favorite-scheduler.js";
import { favoriteTeam, belongsTo } from "../public/favorite-status.js";
import { bindThemeLogo, uiLogoCandidates } from "../public/team-logos.js";

const source = (await readFile(new URL("../public/games.js", import.meta.url), "utf8")
).replace(/^import .*;\n/gm, "");
const styles = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");

test("Scores retains the matching favorite for home and away teams without borrowing another league's identity", () => {
  let remembered = "nba:sa", saved = [{ key: "nba:sa" }, { key: "college-football:251" }];
  const favoriteKey = runInNewContext(`${source.slice(0, source.indexOf("const query ="))}; matchupFavoriteKey`, {
    favoriteTeam, belongsTo, localStorage: { getItem: (key) => key === "scoreboard-favorite" ? remembered : JSON.stringify(saved) },
  });
  const matchup = { league: "college-football", selectedTeam: { id: "142" }, opponent: { id: "251" } };
  assert.equal(favoriteKey(matchup), "college-football:251", "find an away favorite even when another league is selected");
  assert.equal(favoriteKey({ league: "nba", selectedTeam: { id: "23", abbreviation: "SAC" },
    opponent: { id: "24", abbreviation: "SA" } }), "nba:sa", "NBA aliases retain the away Spurs");
  saved.push({ key: "college-football:142" });
  remembered = "college-football:142";
  assert.equal(favoriteKey(matchup), remembered, "the active favorite breaks ties when both teams are favorites");
  assert.equal(favoriteKey({ ...matchup, league: "mens-college-basketball" }), undefined,
    "matching numeric team IDs in another sport must not select a football favorite");
  saved = null;
  assert.equal(favoriteKey(matchup), remembered, "a remembered favorite still works without a saved roster");
});

function node() {
  return {
    children: [], attributes: {}, listeners: {}, dataset: {},
    classList: { add() {}, remove() {}, toggle() {} },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, callback) { this.listeners[name] = callback; },
    querySelector(selector) { return selector === '[aria-pressed="true"]'
      ? this.children.find((child) => child.attributes["aria-pressed"] === "true") : null; },
    focus() { this.focused = true; },
    scrollIntoView() { this.scrolled = true; },
  };
}

function setup(search = "?league=nfl") {
  const nodes = Object.fromEntries(["#games-title", "#games-list", "#games-status", "#games-feed-dot", "#games-refresh",
    ".games-week-control", "#games-week-toggle", "#games-week-value", "#games-week-menu",
    "#games-week-options", "#games-week", "#games-dates", "#games-date-days",
    "#games-dates-prev", "#games-dates-next"].map((selector) => [selector, node()]));
  nodes["#games-week-menu"].hidden = true;
  nodes[".games-week-control"].contains = (target) => [nodes[".games-week-control"], nodes["#games-week-toggle"],
    nodes["#games-week-value"], nodes["#games-week-menu"], nodes["#games-week-options"],
    ...nodes["#games-week-options"].children].includes(target);
  const location = { pathname: "/games", search };
  const requests = [];
  const removedStorageKeys = [];
  const sessionStorage = { removeItem: (key) => removedStorageKeys.push(key) };
  const document = {
    hidden: false, listeners: {},
    querySelector: (selector) => nodes[selector],
    querySelectorAll: () => [],
    createElement: node,
    createDocumentFragment: node,
    addEventListener(name, callback) { this.listeners[name] = callback; },
  };
  const history = { replaceState(_state, _title, url) { location.search = new URL(url, "http://localhost").search; } };
  const fetch = (url, options) => new Promise((resolve, reject) => requests.push({ url, options, resolve, reject }));
  runInNewContext(source, { URL, URLSearchParams, Intl, Date, Number, Boolean, AbortController, AbortSignal,
    bindThemeLogo, uiLogoCandidates,
    WATCHED_GAME_HOLD_KEY, WATCHED_GAME_PREVIEW_MS, favoriteTeam, belongsTo, sessionStorage, document, location, history, fetch, window: { setInterval() {} } });
  return { nodes, location, requests, document, removedStorageKeys };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));
const response = (week, games = []) => ({ ok: true, json: async () => ({ games, week, season: 2026,
  refreshedAt: "2026-11-02T18:00:00Z" }) });
const options = (nodes) => nodes["#games-week-options"].children;
const choose = (nodes, value) => options(nodes).find((option) => option.value === value).listeners.click();

test("basketball tabs use a current-date strip and request explicit selected dates", async () => {
  const { nodes, location, requests } = setup("?league=nba");
  assert.equal(nodes[".games-week-control"].hidden, true);
  assert.equal(nodes["#games-dates"].hidden, false);
  requests[0].resolve({ ok: true, json: async () => ({ games: [], date: "20261106", currentDate: "20261106",
    timeZone: "America/Chicago", refreshedAt: "2026-11-06T18:00:00Z" }) });
  await settle();
  const days = nodes["#games-date-days"].children;
  assert.equal(days.length, 7);
  assert.equal(days[3].attributes["aria-label"], "Friday, November 6, 2026, today");
  assert.equal(days[3].attributes["aria-pressed"], "true");
  assert.equal(location.search, "?league=nba");
  days[4].listeners.click();
  assert.equal(requests[1].url, "/api/games?league=nba&date=20261107");
  assert.equal(location.search, "?league=nba&date=20261107");
  assert.equal(requests[1].options.signal.aborted, false);
  nodes["#games-dates-next"].listeners.click();
  assert.equal(requests[1].options.signal.aborted, true);
  assert.equal(requests[2].url, "/api/games?league=nba&date=20261114");
  nodes["#games-dates-prev"].listeners.click();
  assert.equal(requests[3].url, "/api/games?league=nba&date=20261107");
});

test("a selected NCAAM date survives refresh and empty slates still show the chosen day", async () => {
  const { nodes, location, requests } = setup("?league=mens-college-basketball&date=20261106&week=3");
  assert.equal(requests[0].url, "/api/games?league=mens-college-basketball&date=20261106");
  assert.equal(location.search, "?league=mens-college-basketball&date=20261106");
  requests[0].resolve({ ok: true, json: async () => ({ games: [], date: "20261106", currentDate: "20261107",
    timeZone: "America/Chicago", refreshedAt: "2026-11-07T18:00:00Z" }) });
  await settle();
  assert.equal(nodes["#games-date-days"].children[3].attributes["aria-pressed"], "true");
  assert.equal(nodes["#games-list"].children[0].children[0].textContent, "Friday, Nov 6, 2026");
  assert.match(nodes["#games-status"].textContent, /No NCAAM Top 25 games on this date/);
  nodes["#games-refresh"].listeners.click();
  assert.equal(requests[1].url, "/api/games?league=mens-college-basketball&date=20261106");
});

test("the hidden basketball week control stays hidden despite its flex layout rule", () => {
  assert.match(styles, /\.games-week-control\[hidden\]\s*\{\s*display:\s*none;/);
});

test("NCAAF uses the college football heading while NFL keeps its football heading", () => {
  assert.equal(setup("?league=college-football").nodes["#games-title"].textContent, "College football scores");
  assert.equal(setup("?league=nfl").nodes["#games-title"].textContent, "Football scores");
});

test("switching weeks aborts the old request and ignores its late response and cleanup", async () => {
  const { nodes, location, requests } = setup("?league=nfl&season=2025");
  assert.equal(options(nodes).length, 19, "week choices are available before the initial request completes");
  assert.equal(location.search, "?league=nfl", "old season links no longer imply historical browsing");
  choose(nodes, "5");
  assert.equal(requests.length, 2, "the latest week starts immediately");
  assert.equal(requests[0].options.signal.aborted, true);
  assert.equal(requests[1].options.signal.aborted, false);
  assert.equal(requests[1].url, "/api/games?league=nfl&week=5");
  assert.equal(location.search, "?league=nfl&week=5");
  requests[0].resolve(response(8));
  await settle();
  assert.equal(nodes["#games-status"].textContent, "Loading scores…");
  assert.equal(nodes["#games-list"].attributes["aria-busy"], "true");
  assert.equal(nodes["#games-refresh"].disabled, true);
  requests[1].resolve(response(5));
  await settle();
  assert.match(nodes["#games-status"].textContent, /Week 5/);
  assert.equal(nodes["#games-list"].attributes["aria-busy"], "false");
  assert.equal(nodes["#games-refresh"].disabled, false);
});

test("the current slate shows its week number without turning into a fixed week selection", async () => {
  const { nodes, location, requests } = setup();
  assert.equal(options(nodes)[0].textContent, "Current week", "use a placeholder until the feed loads");
  requests[0].resolve(response(8));
  await settle();
  assert.equal(options(nodes).length, 18, "the current week appears only once among the numbered weeks");
  assert.deepEqual(options(nodes).slice(6, 9).map((option) => option.textContent),
    ["Week 7", "Week 8 (current)", "Week 9"]);
  assert.equal(options(nodes)[7].value, "current");
  assert.equal(options(nodes)[7].attributes["aria-pressed"], "true");
  assert.equal(nodes["#games-week-value"].textContent, "Week 8 (current)");
  assert.equal(location.search, "?league=nfl");

  choose(nodes, "7");
  requests[1].resolve(response(7));
  await settle();
  assert.equal(options(nodes)[7].textContent, "Week 8 (current)", "a selected week's response is not the current week");
  assert.equal(options(nodes)[6].attributes["aria-pressed"], "true");
  assert.equal(nodes["#games-week-value"].textContent, "Week 7");

  choose(nodes, "current");
  assert.equal(requests[2].url, "/api/games?league=nfl");
  assert.equal(location.search, "?league=nfl");
  requests[2].resolve(response(9));
  await settle();
  assert.deepEqual(options(nodes).slice(6, 10).map((option) => option.textContent),
    ["Week 7", "Week 8", "Week 9 (current)", "Week 10"]);
  assert.equal(options(nodes)[7].value, "8", "last week's slot becomes a fixed week choice");
  assert.equal(options(nodes)[8].value, "current", "the current slot follows the live slate");
  assert.equal(nodes["#games-week-value"].textContent, "Week 9 (current)");
});

test("a feed without a valid week keeps the current choice honest", async () => {
  const { nodes, requests } = setup();
  requests[0].resolve(response(null));
  await settle();
  assert.equal(options(nodes)[0].textContent, "Current week");
});

test("a current slate outside the regular-season choices stays accessible", async () => {
  const { nodes, requests } = setup();
  requests[0].resolve(response(19));
  await settle();
  assert.equal(options(nodes)[0].textContent, "Week 19 (current)");
  assert.equal(options(nodes).length, 19);
  assert.equal(nodes["#games-week-value"].textContent, "Week 19 (current)");
});

test("the week menu opens at the selected week and supports keyboard, dismissal, and scrolling", async () => {
  const { nodes, requests, document } = setup();
  requests[0].resolve(response(8));
  await settle();
  const toggle = nodes["#games-week-toggle"];
  const menu = nodes["#games-week-menu"];
  const choices = nodes["#games-week-options"];
  toggle.listeners.click();
  assert.equal(menu.hidden, false);
  assert.equal(toggle.attributes["aria-expanded"], "true");
  assert.equal(options(nodes)[7].focused, true);
  assert.equal(options(nodes)[7].scrolled, true);

  let prevented = false;
  choices.listeners.keydown({ key: "ArrowDown", target: options(nodes)[7], preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(options(nodes)[8].focused, true);
  choices.listeners.keydown({ key: "Home", target: options(nodes)[8], preventDefault() {} });
  assert.equal(options(nodes)[0].focused, true);
  document.listeners.keydown({ key: "Escape", preventDefault() {} });
  assert.equal(menu.hidden, true);
  assert.equal(toggle.attributes["aria-expanded"], "false");
  assert.equal(toggle.focused, true);

  toggle.listeners.click();
  document.listeners.click({ target: nodes["#games-list"] });
  assert.equal(menu.hidden, true, "clicking outside closes the menu");
  toggle.listeners.click();
  document.listeners.focusin({ target: nodes["#games-refresh"] });
  assert.equal(menu.hidden, true, "tabbing away closes the menu");
});

test("a failed new week cannot leave the previous week's scores on screen", async () => {
  const { nodes, requests } = setup();
  requests[0].resolve(response(8, [{ id: "1", name: "Away at Home", state: "final", status: "Final",
    kickoffAt: "2026-10-25T18:00:00Z", homeAway: "home",
    selectedTeam: { shortName: "Home", score: "7" }, opponent: { shortName: "Away", score: "3" } }]));
  await settle();
  const fragment = nodes["#games-list"].children[0];
  assert.equal(fragment.children[0].children[1].children.length, 1, "the old week rendered a game card");
  choose(nodes, "5");
  assert.equal(nodes["#games-list"].children.length, 0);
  requests[1].reject(new Error("Offline"));
  await settle();
  assert.equal(nodes["#games-list"].children.length, 0);
  assert.match(nodes["#games-status"].textContent, /Scores unavailable/);
  assert.equal(nodes["#games-refresh"].disabled, false);
});

test("selecting a scores card starts a new hold even when watching the same game again", async () => {
  const { nodes, requests, removedStorageKeys } = setup();
  requests[0].resolve(response(8, [{ id: "1", name: "Away at Home", state: "final", status: "Final",
    kickoffAt: "2026-10-25T18:00:00Z", homeAway: "home",
    selectedTeam: { shortName: "Home", score: "7" }, opponent: { shortName: "Away", score: "3" } }]));
  await settle();
  const card = nodes["#games-list"].children[0].children[0].children[1].children[0];
  assert.equal(card.href, "/?league=nfl&game=1");
  card.listeners.click();
  assert.deepEqual(removedStorageKeys, [WATCHED_GAME_HOLD_KEY]);
});
