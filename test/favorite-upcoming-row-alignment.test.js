import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("all upcoming favorite rows share the selected row's horizontal content inset", async () => {
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  const rule = (selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = css.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`));
    assert.ok(match, `missing ${selector} rule`);
    return match[1];
  };
  const row = rule(".favorite-upcoming-item");
  const highlighted = rule(".favorite-upcoming-item.is-selected");
  const content = rule(".favorite-upcoming-content");

  assert.match(content, /\bpadding:\s*18px 16px;/,
    "links and noninteractive rows need the same horizontal padding");
  assert.match(row, /\bborder-left:\s*3px solid transparent;/,
    "later rows must reserve the highlighted row's border width, not just its padding");
  assert.match(highlighted, /\bborder-left-color:\s*var\(--upcoming-team-color, var\(--gold\)\);/);
  assert.match(highlighted, /\bbackground:\s*color-mix\(in srgb, var\(--upcoming-team-color, var\(--gold\)\) 30%, var\(--panel\)\);/);
  assert.doesNotMatch(css, /\.favorite-upcoming-item:first-child\s+\.favorite-upcoming-content\s*\{[^}]*\bpadding(?:-left|-right)?:/,
    "the first row must not override the shared horizontal padding");
});
