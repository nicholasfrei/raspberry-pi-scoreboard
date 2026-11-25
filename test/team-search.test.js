import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createTeamDirectory } from "../src/team-directory.js";
import { createTeamSelection } from "../src/team-selection.js";
import { parseConfig } from "../src/config.js";
import { bindFavoriteHold, filterTeams, restoreFavorites, hydrateFavoriteColors, renderTeamPicker, renderFavoriteToggle, teamSearchTabs, startTeamPicker } from "../public/team-picker.js";

const payload = (teams) => ({ sports: [{ leagues: [{ season: { year: 2026 }, teams: teams.map((team) => ({ team })) }] }] });
const nfl = { id: "6", abbreviation: "DAL", displayName: "Dallas Cowboys", name: "Cowboys", color: "002244", logos: [{ href: "https://example.com/dal.png" }] };
const college = { id: "251", abbreviation: "TEX", displayName: "Texas Longhorns", name: "Longhorns" };

test("search keeps device controls reachable while the catalog is loading or offline", async (t) => {
  const originals = new Map(["document", "location", "fetch"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  t.after(() => {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  const nodes = new Map();
  const node = (selector) => {
    if (!nodes.has(selector)) nodes.set(selector, {
      addEventListener(event, callback) { this[event] = callback; },
      showModal() { this.open = true; }, close() { this.open = false; },
    });
    return nodes.get(selector);
  };
  let fail;
  Object.assign(globalThis, {
    document: { querySelector: node }, location: { search: "" },
    fetch: () => new Promise((resolve, reject) => { fail = reject; }),
  });
  const loading = startTeamPicker();
  node("#team-search-open").click();
  assert.equal(node("#team-search").open, true);
  assert.equal(node("#favorites-edit").disabled, true);
  node("#team-search-close").click();
  assert.equal(node("#team-search").open, false);
  fail(new Error("Offline"));
  await loading;
  node("#team-search-open").click();
  assert.equal(node("#team-search").open, true);
  assert.match(node("#team-search-status").textContent, /Settings and Exit are available/);
});

test("team picker exposes football and basketball search tabs and hides the search field", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /role="group" aria-label="Choose league or division"/);
  assert.match(html, /data-league="nfl" aria-pressed="true">NFL/);
  assert.match(html, /data-league="fbs" aria-pressed="false">NCAAF · FBS/);
  assert.match(html, /data-league="fcs" aria-pressed="false">NCAAF · FCS/);
  assert.match(html, /data-league="nba" aria-pressed="false">NBA/);
  assert.match(html, /data-league="ncaam" aria-pressed="false">NCAAM · FBS/);
  assert.match(html, /data-league="ncaaw" aria-pressed="false">NCAAW · FBS/);
  assert.match(html, /<label class="team-search-label"[^>]*hidden>/);
  assert.match(html, /<input id="team-search-input"[^>]*hidden/);
  assert.doesNotMatch(html, /<select id="team-search-league"/);
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.team-search-label\[hidden\], \.team-search input\[hidden\]\s*\{ display: none; \}/);
  assert.match(css, /\.team-search-leagues\s*\{[^}]*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
  assert.deepEqual(Object.keys(teamSearchTabs), ["nfl", "fbs", "fcs", "nba", "ncaam", "ncaaw"]);
  assert.deepEqual(teamSearchTabs.nba, { label: "NBA", query: "league=nba" });
  assert.deepEqual(teamSearchTabs.ncaam, { label: "NCAAM · FBS", query: "league=mens-college-basketball&division=fbs" });
  assert.deepEqual(teamSearchTabs.ncaaw, { label: "NCAAW · FBS", query: "league=womens-college-basketball&division=fbs" });
});

const refs = (...ids) => ({ count: ids.length, items: ids.map((id) => ({ $ref: `http://sports.core.api.espn.com/v2/sports/football/leagues/college-football/seasons/2026/teams/${id}?lang=en` })) });

test("NBA and NCAAM teams load through their searchable tabs and remain resolvable", async () => {
  const calls = [];
  const nba = { id: "13", abbreviation: "LAL", displayName: "Los Angeles Lakers", name: "Lakers" };
  const fcs = { id: "2000", displayName: "FCS School", name: "Wildcats" };
  const directory = createTeamDirectory({ fetchImpl: async (url) => {
    calls.push(url);
    if (url.includes("/groups/80/")) return { ok: true, json: async () => refs("251") };
    const entries = url.includes("/nba/") ? [nba] : [college, fcs];
    return { ok: true, json: async () => payload(entries) };
  } });
  const [nbaTeams, basketballTeams] = await Promise.all([
    directory.list("nba"), directory.list("mens-college-basketball", "fbs"),
  ]);
  assert.deepEqual(nbaTeams.map((team) => team.key), ["nba:lal"]);
  assert.deepEqual(basketballTeams.map((team) => team.key), ["mens-college-basketball:251"]);
  assert.equal((await directory.find(basketballTeams[0].key)).name, "Texas Longhorns");
  assert.ok(calls.some((url) => url.includes("/basketball/mens-college-basketball/teams")));
  await assert.rejects(directory.list("mens-college-basketball", "fcs"), /requires college/);
  assert.deepEqual(restoreFavorites(JSON.stringify([...nbaTeams, ...basketballTeams]), { teams: [] }), [...nbaTeams, ...basketballTeams]);
});

test("college tabs use season-specific ESPN groups without changing favorite keys or lookups", async () => {
  const calls = [];
  const fcs = { id: "2000", displayName: "Abilene Christian Wildcats", name: "Wildcats" };
  const other = { id: "9999", displayName: "Other School", name: "School" };
  const directory = createTeamDirectory({ fetchImpl: async (url) => {
    calls.push(url);
    if (url.includes("/groups/80/")) return { ok: true, json: async () => refs("251", "3144") };
    if (url.includes("/groups/81/")) return { ok: true, json: async () => refs("2000") };
    return { ok: true, json: async () => payload([fcs, college, other]) };
  } });
  const [fbsTeams, fcsTeams, repeat] = await Promise.all([
    directory.list("college-football", "fbs"), directory.list("college-football", "fcs"), directory.list("college-football", "fbs"),
  ]);
  assert.deepEqual(fbsTeams.map((team) => team.key), ["college-football:251"]);
  assert.deepEqual(fcsTeams.map((team) => team.key), ["college-football:2000"]);
  assert.deepEqual(repeat, fbsTeams);
  assert.equal(calls.length, 3, "site catalog and each group are loaded once");
  assert.ok(calls.includes("https://sports.core.api.espn.com/v2/sports/football/leagues/college-football/seasons/2026/types/2/groups/80/teams?limit=1000"));
  assert.equal((await directory.find("college-football:9999")).name, "Other School", "existing favorites outside the tabs still resolve");
  assert.equal((await directory.list("college-football")).length, 3, "the existing API can still list all college teams");
  await assert.rejects(directory.list("nfl", "fbs"), /requires college/);
  await assert.rejects(directory.list("college-football", "unknown"), /Unknown/);
});

test("division failures and truncated group responses retry without poisoning the college directory", async () => {
  let groupCalls = 0;
  const directory = createTeamDirectory({ fetchImpl: async (url) => {
    if (!url.includes("/groups/")) return { ok: true, json: async () => payload([college]) };
    groupCalls++;
    if (groupCalls === 1) return { ok: false, status: 503 };
    if (groupCalls === 2) return { ok: true, json: async () => ({ ...refs("251"), count: 2 }) };
    if (groupCalls === 3) return { ok: true, json: async () => ({ count: 1, items: [{ $ref: "bad" }] }) };
    return { ok: true, json: async () => refs("251") };
  } });
  await assert.rejects(directory.list("college-football", "fbs"), /503/);
  await assert.rejects(directory.list("college-football", "fbs"), /unavailable/);
  await assert.rejects(directory.list("college-football", "fbs"), /unavailable/);
  assert.equal((await directory.list("college-football", "fbs"))[0].key, "college-football:251");
  assert.equal((await directory.find("college-football:251")).name, "Texas Longhorns");
});

test("each league directory loads independently without waiting for the other league", async () => {
  const calls = [];
  const directory = createTeamDirectory({ fetchImpl: async (url) => {
    calls.push(url);
    if (url.includes("college-football")) throw new Error("NCAAF unavailable");
    return { ok: true, json: async () => payload([nfl]) };
  } });
  assert.equal((await directory.list("nfl"))[0].key, "nfl:dal");
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes("/nfl/"));
  await assert.rejects(directory.list("college-football"), /NCAAF unavailable/);
  assert.equal((await directory.list("nfl")).length, 1);
  assert.equal(calls.length, 2);
});

test("directory loads both leagues once, retains NFL abbreviations and separates identical IDs", async () => {
  const calls = [];
  const directory = createTeamDirectory({ fetchImpl: async (url) => {
    calls.push(url);
    return { ok: true, json: async () => payload(url.includes("/nfl/") ? [nfl] : [college, { ...college, id: "6" }]) };
  } });
  const [teams, duplicate] = await Promise.all([directory.list(), directory.list()]);
  assert.deepEqual(teams, duplicate);
  assert.equal(teams.find((team) => team.key === "nfl:dal").color, "#002244");
  assert.equal(calls.length, 2);
  assert.ok(calls.every((url) => url.endsWith("?limit=1000")));
  assert.equal((await directory.find("nfl:6")).key, "nfl:dal");
  assert.equal((await directory.find("college-football:6")).key, "college-football:6");
  assert.equal(await directory.find("nfl:unknown"), undefined);
  assert.equal(await directory.find("https://evil.test"), undefined);
  assert.ok((await directory.list("nba")).every((team) => team.league === "nba"));
  assert.ok(calls.some((url) => url.includes("/basketball/nba/teams?limit=1000")));
});

test("failed or malformed directories retry instead of caching failure", async () => {
  let calls = 0;
  const directory = createTeamDirectory({ fetchImpl: async () => {
    calls++;
    if (calls === 1) return { ok: false, status: 503 };
    return { ok: true, json: async () => calls === 2 ? {} : payload([nfl]) };
  } });
  await assert.rejects(directory.list("nfl"), /503/);
  await assert.rejects(directory.list("nfl"), /unavailable/);
  assert.equal((await directory.list("nfl")).length, 1);
  assert.equal(calls, 3);
});

test("new directory teams get isolated scoreboard caches with the configured timezone", async () => {
  const directory = createTeamDirectory({ fetchImpl: async (url) => ({ ok: true,
    json: async () => payload(url.includes("/nfl/") ? [nfl] : [college]),
  }) });
  const calls = [];
  const registry = createTeamSelection(parseConfig({ teamUrl: "https://www.espn.com/nfl/team/_/name/phi", timeZone: "America/Denver" }), {
    directory, load: async ({ config }) => { calls.push(config); return { league: config.league }; },
  });
  const [one, two] = await Promise.all([registry.resolve("nfl:dal"), registry.resolve("nfl:6")]);
  assert.equal(one, two);
  assert.equal((await one()).league, "nfl");
  assert.equal((await two()).league, "nfl");
  assert.equal((await (await registry.resolve("college-football:251"))()).league, "college-football");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].timeZone, "America/Denver");
  assert.equal(await registry.resolve("nfl:unknown"), undefined);
});

const teams = [
  { key: "nfl:dal", name: "Dallas Cowboys", mascot: "Cowboys", abbreviation: "DAL" },
  { key: "college-football:251", name: "Texas Longhorns", mascot: "Longhorns", abbreviation: "TEX" },
];
test("favorite storage preserves additions, deletions and the empty list, rejecting corrupt data", () => {
  const catalog = { teams };
  assert.deepEqual(restoreFavorites(JSON.stringify([teams[1]]), catalog), [teams[1]]);
  assert.deepEqual(restoreFavorites("[]", catalog), []);
  assert.deepEqual(restoreFavorites(JSON.stringify([teams[0], teams[0]]), catalog), [teams[0]]);
  for (const saved of [null, "broken", "{}", '[null]', JSON.stringify([{ ...teams[0], logo: "javascript:alert(1)" }])]) {
    assert.deepEqual(restoreFavorites(saved, catalog), teams);
  }
});

test("search matches names, mascots and abbreviations case-insensitively with league filters", () => {
  assert.deepEqual(filterTeams(teams, " DALLAS cow "), [teams[0]]);
  assert.deepEqual(filterTeams(teams, "tex", "college-football"), [teams[1]]);
  assert.deepEqual(filterTeams(teams, "", "nfl"), [teams[0]]);
  assert.deepEqual(filterTeams(teams, "tex", "nfl"), []);
  assert.deepEqual(filterTeams(teams, "not a team"), []);
});

test("team search results omit the league suffix while favorites retain it", async () => {
  const source = await readFile(new URL("../public/team-picker.js", import.meta.url), "utf8");
  const resultsRenderer = source.slice(source.indexOf("const showResults ="), source.indexOf("const loadLeague ="));
  assert.match(resultsRenderer, /label\.textContent = team\.name;/);
  assert.doesNotMatch(resultsRenderer, /teamSearchTabs\[activeLeague\]\.label/);
  const container = element();
  renderTeamPicker(container, { teams }, teams[0].key, { document: { createElement: element } });
  assert.equal(container.children[0].children[1].textContent, "· NFL");
  assert.equal(container.children[1].children[1].textContent, "· NCAAF");
});

function element() {
  return { children: [], events: {}, attributes: {}, dataset: {},
    style: { setProperty(key, value) { this[key] = value; } },
    append(child) { this.children.push(child); }, replaceChildren() { this.children = []; },
    setAttribute(key, value) { this.attributes[key] = value; },
    removeAttribute(key) { delete this.attributes[key]; },
    addEventListener(name, callback, options = false) {
      const capture = typeof options === "boolean" ? options : options.capture;
      this.events[capture ? `${name}Capture` : name] = callback;
    },
  };
}

test("the collapsed favorite shows only the selected team and keeps its button appearance", () => {
  const toggle = element();
  const favorite = { ...teams[1], logo: "https://example.com/texas.png" };
  renderFavoriteToggle(toggle, [teams[0], favorite], favorite.key, { document: { createElement: element } });
  assert.equal(toggle.hidden, false);
  assert.equal(toggle.children.length, 2);
  assert.equal(toggle.children[0].src, favorite.logo);
  assert.equal(toggle.children[1].textContent, "Longhorns");
  assert.equal(toggle.attributes["aria-current"], "page");
  renderFavoriteToggle(toggle, [teams[0]], teams[0].key, { document: { createElement: element }, temporary: true });
  assert.equal(toggle.attributes["aria-current"], undefined, "watching an unrelated game does not mark a favorite current");
  renderFavoriteToggle(toggle, [], null, { document: { createElement: element } });
  assert.equal(toggle.hidden, true);
});

test("favorite tint stays with the button's team, including an away favorite and unrelated previews", () => {
  const toggle = element();
  const spurs = { key: "nba:sa", name: "San Antonio Spurs", mascot: "Spurs", color: "#000000" };
  const kings = { key: "nba:sac", name: "Sacramento Kings", mascot: "Kings", color: "#5A2D81" };
  const aggies = { key: "college-football:245", name: "Texas A&M Aggies", mascot: "Aggies", color: "#500000" };
  renderFavoriteToggle(toggle, [aggies, spurs, kings], spurs.key, { document: { createElement: element } });
  assert.equal(toggle.children[0].textContent, "Spurs");
  assert.equal(toggle.style["--favorite-color"], spurs.color, "use San Antonio's primary, not Sacramento's home color");
  renderFavoriteToggle(toggle, [aggies, spurs], spurs.key, { document: { createElement: element }, temporary: true });
  assert.equal(toggle.style["--favorite-color"], spurs.color);
  renderFavoriteToggle(toggle, [aggies, spurs], kings.key, { document: { createElement: element }, temporary: true });
  assert.equal(toggle.children[0].textContent, "Aggies");
  assert.equal(toggle.style["--favorite-color"], aggies.color, "fallback identity and tint must agree");
  for (const color of [undefined, "purple", "#123; color:red"]) {
    renderFavoriteToggle(toggle, [{ ...spurs, color }], spurs.key, { document: { createElement: element } });
    assert.equal(toggle.style["--favorite-color"], "var(--panel)", "missing/invalid colors reset to neutral, never the matchup");
  }
  renderFavoriteToggle(toggle, [], null, { document: { createElement: element } });
  assert.equal(toggle.style["--favorite-color"], "var(--panel)");
});

test("Scores uses a neutral Favorites label without a stale team logo, then restores favorite identity", async () => {
  const toggle = element();
  const favorite = { ...teams[1], color: "#BF5700", logo: "https://example.com/texas.png" };
  renderFavoriteToggle(toggle, [favorite], favorite.key, { document: { createElement: element } });
  renderFavoriteToggle(toggle, [favorite], favorite.key, { document: { createElement: element }, temporary: true, generic: true });
  assert.equal(toggle.children.length, 1, "no team logo remains");
  assert.equal(toggle.children[0].textContent, "Favorites");
  assert.equal(toggle.style["--favorite-color"], "var(--panel)");
  assert.equal(toggle.attributes["aria-current"], undefined);
  assert.equal(toggle.attributes["data-generic"], "true");
  assert.equal(toggle.attributes["aria-label"], "Choose favorite team");
  renderFavoriteToggle(toggle, [favorite], favorite.key, { document: { createElement: element } });
  assert.equal(toggle.children[1].textContent, "Longhorns");
  assert.equal(toggle.style["--favorite-color"], favorite.color);
  assert.equal(toggle.attributes["data-generic"], "false");
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.match(css, /#team-picker-toggle\[data-generic="true"\]\s*\{[^}]*border-color: var\(--panel-border\); background: var\(--control\)/);
  assert.match(css, /#team-picker-toggle\[data-generic="true"\]:hover, #team-picker-toggle\[data-generic="true"\]\[aria-expanded="true"\]\s*\{ background: var\(--control-hover\)/);
});

test("every favorite row keeps its own tint regardless of selection or preview navigation", () => {
  const favorites = [
    { ...teams[0], color: "#002244" },
    { ...teams[1], color: "#BF5700" },
    { key: "nba:sa", name: "San Antonio Spurs", mascot: "Spurs", color: "#000000" },
    { key: "nba:sac", name: "Sacramento Kings", mascot: "Kings", color: "invalid" },
  ];
  const container = element();
  for (const activeKey of [favorites[0].key, favorites[1].key, null]) {
    renderTeamPicker(container, { teams: favorites }, activeKey, { document: { createElement: element } });
    for (const [index, link] of container.children.entries()) {
      assert.equal(link.dataset.favoriteKey, favorites[index].key);
      assert.equal(link.style["--favorite-color"], index === 3 ? "var(--panel)" : favorites[index].color);
      assert.equal(link.attributes["aria-current"], favorites[index].key === activeKey ? "page" : undefined);
    }
  }
});

test("favorite tint styles are shared by the dropdown and toggle without gray selected/hover overrides", async () => {
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  const themes = await readFile(new URL("../public/themes.css", import.meta.url), "utf8");
  assert.match(css, /#team-picker-toggle, \.team-picker \.favorite-team\s*\{[^}]*background: color-mix\(in srgb, var\(--favorite-color, var\(--panel\)\) 32%, var\(--panel\)\)/);
  assert.match(css, /#team-picker-toggle:hover, #team-picker-toggle\[aria-expanded="true"\], \.team-picker \.favorite-team:hover\s*\{[^}]*background: color-mix/);
  assert.doesNotMatch(css, /\.favorite-team\[aria-current="page"\]\s*\{[^}]*background:/);
  for (const rule of themes.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/favorite-team/.test(rule[1])) assert.doesNotMatch(rule[2], /background:/);
  }
});

test("older stored favorites pick up their own colors without changing selection or order", async () => {
  const spurs = { key: "nba:sa", name: "San Antonio Spurs", mascot: "Spurs" };
  const aggies = { key: "college-football:245", name: "Texas A&M Aggies", mascot: "Aggies" };
  const restored = restoreFavorites(JSON.stringify([spurs, aggies]), { teams: [{ ...aggies, color: "#500000" }] });
  assert.equal(restored[1].color, "#500000", "configured favorite color upgrades saved metadata");
  const calls = [];
  assert.equal(await hydrateFavoriteColors(restored, { fetchImpl: async (url) => {
    calls.push(url);
    return { ok: true, json: async () => ({ teams: [
      { key: "nba:sac", color: "#5A2D81" }, { ...spurs, color: "#000000" },
    ] }) };
  } }), true);
  assert.deepEqual(calls, ["/api/teams/search?league=nba"]);
  assert.deepEqual(restored.map((team) => [team.key, team.color]), [[spurs.key, "#000000"], [aggies.key, "#500000"]]);
  assert.equal(await hydrateFavoriteColors(restored, { fetchImpl: () => { throw new Error("Already hydrated"); } }), false);
  const missing = [{ ...spurs }];
  assert.equal(await hydrateFavoriteColors(missing, { fetchImpl: async () => { throw new Error("Offline"); } }), false);
  assert.equal(missing[0].color, undefined);
});

test("hold waits 1.5s, suppresses navigation, and cancels on swipes and released pointers", () => {
  const link = element();
  let pending, held = 0, prevented = 0, stopped = 0;
  bindFavoriteHold(link, () => held++, {
    setTimer(callback, delay) { assert.equal(delay, 1500); pending = callback; return 1; },
    clearTimer() { pending = undefined; },
  });
  const down = { button: 0, clientX: 20, clientY: 20 };
  link.events.pointerdown(down);
  assert.equal(held, 0);
  pending();
  assert.equal(held, 1);
  link.events.clickCapture({ preventDefault() { prevented++; }, stopImmediatePropagation() { stopped++; } });
  assert.equal(prevented, 1); assert.equal(stopped, 1);
  for (const name of ["pointerup", "pointercancel", "pointerleave", "blur"]) {
    link.events.pointerdown(down); link.events[name]({}); assert.equal(pending, undefined);
  }
  link.events.pointerdown(down);
  link.events.pointermove({ clientX: 40, clientY: 20 });
  assert.equal(pending, undefined);
  link.events.pointerdown({ ...down, button: 2 });
  assert.equal(pending, undefined);
});

test("touch hold survives Chromium pointer cancellation and small finger jitter", () => {
  const link = element();
  let pending, held = 0, prevented = 0;
  bindFavoriteHold(link, () => held++, {
    setTimer(callback, delay) { assert.equal(delay, 1500); pending = callback; return 1; },
    clearTimer() { pending = undefined; },
  });
  const touch = { identifier: 7, clientX: 100, clientY: 100 };
  link.events.pointerdown({ pointerType: "touch", button: 0, ...touch });
  assert.equal(pending, undefined, "touch lifecycle owns the timer, not duplicate pointer events");
  link.events.touchstart({ touches: [touch] });
  const originalTimer = pending;
  link.events.pointercancel({ pointerType: "touch" });
  link.events.pointerleave({ pointerType: "touch" });
  link.events.touchmove({ touches: [{ ...touch, clientX: 112, clientY: 105 }] });
  link.events.contextmenu({ preventDefault() { prevented++; } });
  link.events.dragstart({ preventDefault() { prevented++; } });
  assert.equal(pending, originalTimer);
  pending();
  assert.equal(held, 1);
  link.events.touchend();
  link.events.clickCapture({ preventDefault() { prevented++; }, stopImmediatePropagation() {} });
  assert.equal(prevented, 3, "native menu, drag and post-hold navigation are prevented");
});

test("touch release, cancellation, a real swipe and multi-touch cancel editing", () => {
  const link = element();
  let pending;
  bindFavoriteHold(link, () => assert.fail("must not enter edit mode"), {
    setTimer(callback) { pending = callback; return 1; }, clearTimer() { pending = undefined; },
  });
  const touch = { identifier: 1, clientX: 30, clientY: 20 };
  for (const end of ["touchend", "touchcancel"]) {
    link.events.touchstart({ touches: [touch] });
    link.events[end]();
    assert.equal(pending, undefined);
  }
  link.events.touchstart({ touches: [touch] });
  link.events.touchmove({ touches: [{ ...touch, clientX: 60 }] });
  assert.equal(pending, undefined);
  link.events.touchstart({ touches: [touch] });
  link.events.touchstart({ touches: [touch, { ...touch, identifier: 2 }] });
  assert.equal(pending, undefined);
});

test("editing can toggle without replacing the pressed link or navigating on release", () => {
  const container = element();
  let editing = false, prevented = false, remembered = false;
  renderTeamPicker(container, { teams: [teams[0]] }, teams[0].key, {
    document: { createElement: element }, onRemove() {}, onEdit() {},
    isEditing: () => editing, remember() { remembered = true; },
  });
  const [handle, link] = container.children[0].children;
  assert.equal(link.draggable, false);
  assert.equal(handle.hidden, true);
  editing = true;
  link.events.click({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(remembered, false);
  assert.equal(container.children[0].children[1], link);
});

test("team search uses readable display-sized type and a viewport-bounded scroll area", async () => {
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.team-search\s*\{[^}]*width: min\(960px,[^}]*font-size: clamp\(18px, 1\.35dvw, 26px\)/);
  assert.match(css, /\.team-search\[open\]\s*\{[^}]*display: flex;[^}]*flex-direction: column/);
  assert.match(css, /\.team-search button\s*\{[^}]*min-height: 56px;[^}]*font: inherit/);
  assert.match(css, /\.team-search-results\s*\{[^}]*min-height: 0;[^}]*overflow-y: auto/);
});

test("favorite remove buttons stay inline with team names and have touch-sized targets", async () => {
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.favorite-item\s*\{[^}]*display: flex;[^}]*align-items: center/);
  const removeRule = css.match(/\.favorite-remove\s*\{([^}]*)\}/)[1];
  assert.match(removeRule, /display: grid;[^}]*flex: none;[^}]*place-items: center/);
  assert.match(removeRule, /width: 44px; height: 44px/);
  assert.doesNotMatch(removeRule, /position: absolute|top:|right:/);
  assert.doesNotMatch(css, /\.favorite-item:has\(\.favorite-remove:not\(\[hidden\]\)\)/);
});

test("editable favorites expose labeled X buttons, block navigation and keep a single favorite visible", () => {
  const container = element();
  let removed;
  renderTeamPicker(container, { teams: [teams[0]] }, teams[0].key, {
    document: { createElement: element }, editing: true, onEdit() {}, onRemove(key) { removed = key; },
  });
  assert.equal(container.hidden, false);
  const [handle, link, remove] = container.children[0].children;
  assert.equal(handle.hidden, false);
  assert.equal(handle.attributes["aria-label"], "Drag to reorder Dallas Cowboys");
  assert.equal(remove.hidden, false);
  assert.match(remove.innerHTML, /<svg[^>]*aria-hidden="true"/);
  assert.equal(remove.attributes["aria-label"], "Remove Dallas Cowboys from favorites");
  remove.events.click(); assert.equal(removed, teams[0].key);
  let prevented = false;
  link.events.click({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(link.attributes["aria-current"], "page");
  renderTeamPicker(container, { teams: [] }, null, { document: { createElement: element }, onRemove() {} });
  assert.equal(container.hidden, true);
});
