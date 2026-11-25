import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const start = source.indexOf("function updateGameCategory(game) {");
const categorySource = source.slice(start, source.indexOf("\nfunction updateGame(", start));

test("college basketball header identifies men's and women's games and clears on league changes", () => {
  const nodes = new Map([
    ["#game-category", { textContent: "", hidden: true }],
    ["#game-category-divider", { hidden: true }],
  ]);
  const updateGameCategory = runInNewContext(`${categorySource}; updateGameCategory`, {
    document: { querySelector: (selector) => nodes.get(selector) },
  });
  for (const [league, expected] of [
    ["mens-college-basketball", "Men's BBall"],
    ["womens-college-basketball", "Women's BBall"],
    ["nba", ""],
    ["mens-college-basketball", "Men's BBall"],
    ["nfl", ""],
    ["college-football", ""],
    ["womens-college-basketball", "Women's BBall"],
    [null, ""],
  ]) {
    updateGameCategory(league ? { league } : null);
    assert.equal(nodes.get("#game-category").textContent, expected);
    assert.equal(nodes.get("#game-category").hidden, !expected);
    assert.equal(nodes.get("#game-category-divider").hidden, !expected);
  }
  assert.match(source, /function updateGame\(game, nextGame, demo = false\) \{\s*displayedGame = game;\s*updateGameCategory\(game\);/);
});

test("basketball category sits immediately before the TV channel and starts hidden", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /<span id="game-category" hidden><\/span>\s*<span id="game-category-divider" class="meta-divider" aria-hidden="true" hidden>·<\/span>\s*<span id="game-broadcast"/);
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.game-meta #game-category \{[^}]*flex: none;[^}]*color: inherit;[^}]*font-weight: inherit;/);
});
