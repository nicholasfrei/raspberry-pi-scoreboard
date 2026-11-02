import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../public/games.js", import.meta.url), "utf8");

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
  const nodes = Object.fromEntries(["#games-list", "#games-status", "#games-feed-dot", "#games-refresh",
    ".games-week-control", "#games-week-toggle", "#games-week-value", "#games-week-menu",
    "#games-week-options", "#games-week"].map((selector) => [selector, node()]));
  nodes["#games-week-menu"].hidden = true;
  nodes[".games-week-control"].contains = (target) => [nodes[".games-week-control"], nodes["#games-week-toggle"],
    nodes["#games-week-value"], nodes["#games-week-menu"], nodes["#games-week-options"],
    ...nodes["#games-week-options"].children].includes(target);
  const location = { pathname: "/games", search };
  const requests = [];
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
    document, location, history, fetch, window: { setInterval() {} } });
  return { nodes, location, requests, document };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));
const response = (week, games = []) => ({ ok: true, json: async () => ({ games, week, season: 2026,
  refreshedAt: "2026-11-02T18:00:00Z" }) });
const options = (nodes) => nodes["#games-week-options"].children;
const choose = (nodes, value) => options(nodes).find((option) => option.value === value).listeners.click();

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
