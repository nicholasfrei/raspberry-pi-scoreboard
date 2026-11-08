import test from "node:test";
import assert from "node:assert/strict";
import { bindThemeLogo, uiLogoCandidates } from "../public/team-logos.js";
import { favoriteUpcomingGames, renderFavoriteUpcoming } from "../public/favorite-upcoming.js";
import { hydrateFavoriteColors, restoreFavorites } from "../public/team-picker.js";
import { teamBrand } from "../src/branding.js";
import { getTeamChoice } from "../src/espn.js";
import { createTeamDirectory } from "../src/team-directory.js";
import { createTeamSelection } from "../src/team-selection.js";

const themes = ["espn-white", "github-dimmed", "github-dark", "catppuccin-frappe", "catppuccin-macchiato", "catppuccin-mocha"];
const teams = [
  { id: "245", name: "Aggies", displayName: "Texas A&M Aggies", abbreviation: "TA&M", color: "500000" },
  { id: "251", name: "Longhorns", displayName: "Texas Longhorns", abbreviation: "TEX", color: "BF5700" },
].map((team) => ({ ...team, logos: [
  { href: `https://a.espncdn.com/i/teamlogos/ncaa/500/${team.id}.png`, rel: ["full", "default"] },
  { href: `https://a.espncdn.com/i/teamlogos/ncaa/500-dark/${team.id}.png`, rel: ["full", "dark"] },
] }));

function browser(theme = "github-dimmed") {
  let notify, observers = 0;
  const images = [];
  const element = (tag) => {
    const node = { tag, children: [], attributes: {}, dataset: {}, listeners: {}, hidden: false,
      append(...children) { this.children.push(...children); }, replaceChildren() { this.children = []; },
      setAttribute(key, value) { this.attributes[key] = value; },
      addEventListener(key, callback) { this.listeners[key] = callback; },
    };
    if (tag === "img") images.push(node);
    return node;
  };
  const document = {
    documentElement: { dataset: { theme } }, createElement: element,
    querySelectorAll: () => images.filter((image) => Object.hasOwn(image.attributes, "data-theme-logo")),
    defaultView: { MutationObserver: class {
      constructor(callback) { notify = callback; observers++; }
      observe(root, options) { assert.deepEqual(options.attributeFilter, ["data-theme"]); }
    } },
  };
  return { document, element, images, get observers() { return observers; },
    theme(value) { document.documentElement.dataset.theme = value; notify(); } };
}

test("Texas and Texas A&M UI logos switch for all six themes without touching color-first branding", () => {
  const view = browser();
  const brands = teams.map((team) => teamBrand(team));
  const originals = structuredClone(brands);
  for (const brand of brands) bindThemeLogo(view.element("img"), brand, { document: view.document });
  const field = view.element("img");
  field.src = brands[0].defaultLogo; // Unregistered field artwork must not be changed.
  for (const theme of themes) {
    view.theme(theme);
    brands.forEach((brand, index) => assert.equal(view.images[index].src,
      theme === "espn-white" ? brand.defaultLogo : brand.darkLogo));
    assert.equal(field.src, brands[0].defaultLogo);
    assert.deepEqual(brands, originals);
  }
  assert.equal(view.observers, 1, "one observer covers every UI surface");
});

test("saved White theme is used on initial render; fallback exhaustion recovers on theme switch", () => {
  const view = browser("espn-white"), brand = teamBrand(teams[0]);
  const image = view.element("img");
  let unavailable = false;
  bindThemeLogo(image, brand, { document: view.document,
    onUnavailable: () => { unavailable = true; }, onAvailable: () => { unavailable = false; } });
  assert.equal(image.src, brand.defaultLogo);
  image.listeners.error();
  assert.equal(image.src, brand.darkLogo);
  image.listeners.error();
  assert.equal(image.hidden, true);
  assert.equal(unavailable, true);
  view.theme("catppuccin-mocha");
  assert.equal(image.src, brand.darkLogo);
  assert.equal(image.hidden, false);
  assert.equal(unavailable, false);
  image.listeners.error();
  assert.equal(image.src, brand.defaultLogo);
  view.theme("github-dark");
  assert.equal(image.src, brand.defaultLogo, "another dark theme does not retry a failed dark URL");
  assert.deepEqual(uiLogoCandidates({ logo: "only.png" }, "espn-white"), ["only.png"]);
  assert.deepEqual(uiLogoCandidates({}), []);
});

test("upcoming favorites use their own schedule logo variants on either side of a matchup", () => {
  const view = browser();
  const [aggies, texas] = teams.map((team) => ({ ...team, ...teamBrand(team) }));
  const favorite = { key: "college-football:245", name: "Texas A&M Aggies", logo: aggies.defaultLogo };
  for (const swapped of [false, true]) {
    const game = { id: "matchup", league: "college-football", state: "scheduled", kickoffAt: "2026-11-27T18:00:00Z",
      selectedTeam: swapped ? texas : aggies, opponent: swapped ? aggies : texas, homeAway: "home" };
    const rows = favoriteUpcomingGames([favorite], { [favorite.key]: { games: [game] } });
    const list = view.element("ul");
    renderFavoriteUpcoming(list, rows, { document: view.document, kickoffText: () => "Friday" });
    const logo = list.children[0].children[0].children[0].children[0];
    assert.equal(logo.src, aggies.darkLogo);
    view.theme("espn-white");
    assert.equal(logo.src, aggies.defaultLogo);
    view.theme("github-dimmed");
  }
});

test("provider variants survive the directory, configured catalog, and old saved favorites", async () => {
  const fetchImpl = async () => ({ ok: true, json: async () => ({ team: teams[0], sports: [{ leagues: [{ teams: teams.map((team) => ({ team })) }] }] }) });
  const directory = createTeamDirectory({ fetchImpl });
  const listed = await directory.list("college-football");
  for (const raw of teams) {
    const team = listed.find((team) => team.id === raw.id);
    assert.equal(team.defaultLogo, raw.logos[0].href);
    assert.equal(team.darkLogo, raw.logos[1].href);
  }
  const config = { league: "college-football", teamKey: "245", teamUrl: "https://www.espn.com/college-football/team/_/id/245/texas-am-aggies" };
  const catalog = await createTeamSelection({ ...config, favorites: [config] }, {
    lookup: (config) => getTeamChoice(config, { fetchImpl }),
  }).getCatalog();
  const saved = { key: "college-football:245", name: "My Aggies", mascot: "Aggies", color: "#500000", logo: teams[0].logos[0].href };
  const restored = restoreFavorites(JSON.stringify([saved]), catalog);
  assert.equal(restored[0].name, "My Aggies");
  assert.equal(restored[0].darkLogo, teams[0].logos[1].href);
  const old = [{ ...saved }];
  assert.equal(await hydrateFavoriteColors(old, { includeLogos: true, fetchImpl: async () => ({ ok: true, json: async () => ({ teams: listed }) }) }), true);
  assert.equal(old[0].darkLogo, teams[0].logos[1].href);
  assert.equal(await hydrateFavoriteColors(old, { includeLogos: true, fetchImpl: () => assert.fail("Already hydrated") }), false);
});
