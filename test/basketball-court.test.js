import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const court = html.match(/<svg class="basketball-court"[\s\S]*?<\/svg>/)?.[0];

function close(actual, expected, tolerance = 0.001) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} should be near ${expected}`);
}

test("court logo and fallback are painted over the wood but under the markings", () => {
  assert.ok(court);
  const layers = [
    ['wood', '<rect x="108.96" y="12" width="782.08" height="416" fill="url(#court-wood)"'],
    ['planks', '<rect x="108.96" y="12" width="782.08" height="416" fill="url(#court-planks)"'],
    ['logo', '<image id="court-logo"'],
    ['fallback', '<text id="court-logo-fallback"'],
    ['boundary', '<rect x="108.2667" y="11.3067" width="783.4666" height="417.3866" fill="none"'],
    ['division line', '<path d="M500 12v416"'],
    ['center circle', '<circle cx="500" cy="220" r="49.2267"'],
    ['end markings', '<g id="court-left-end"'],
  ];
  let previous = -1;
  for (const [name, markup] of layers) {
    const position = court.indexOf(markup);
    assert.notEqual(position, -1, `${name} exists`);
    assert.ok(position > previous, `${name} is painted after the preceding layer`);
    previous = position;
  }
});

test("basketball court and baskets use the same 94 by 50 foot scale", () => {
  assert.ok(court);
  const rect = court.match(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="url\(#court-wood\)"/);
  assert.ok(rect);
  const [, x, y, width, height] = rect.map(Number);
  close(width / height, 94 / 50);
  close(x + width / 2, 500);
  close(y + height / 2, 220);
  const rim = court.match(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g).at(-1)
    .match(/cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/).slice(1).map(Number);
  const markings = court.match(/<g fill="none" stroke="#fff1d3" stroke-width="([\d.]+)"/);
  assert.ok(markings);
  close((rim[0] - x) / (height / 50), 5.25);
  close(rim[1], 220);
  close((2 * rim[2] - Number(markings[1])) / (height / 50) * 12, 18);
  assert.match(court, /<use href="#court-left-end" transform="translate\(1000 0\) scale\(-1 1\)"/);
  assert.doesNotMatch(court, /M12 220h976/, "there is no lengthwise center line");
});

test("each league has basket-centered three-point arcs joined to both corner lines", () => {
  const scale = 8.32;
  for (const [league, radiusFeet, cornerFeet] of [
    ["nba", 23.75, 22],
    ["college", 22 + 1.75 / 12, 21 + 7.875 / 12],
  ]) {
    const group = court.match(new RegExp(`<g class="court-${league}-lines">([\\s\\S]*?)</g>`))?.[1];
    assert.ok(group, `${league} markings exist`);
    const path = group.match(/M([\d.]+) ([\d.]+)H([\d.]+) A([\d.]+) ([\d.]+) 0 0 1 ([\d.]+) ([\d.]+)H([\d.]+)/);
    assert.ok(path, `${league} has a continuous pair of corner lines and an arc`);
    const [, baseline, top, join, rx, ry, endX, bottom, endBaseline] = path.map(Number);
    close(baseline, 108.96);
    close(endBaseline, baseline);
    // Both diagrams specify outside edges; SVG paths run through the stroke center.
    const halfLine = scale / 12;
    close(top - halfLine, 220 - cornerFeet * scale);
    close(bottom + halfLine, 220 + cornerFeet * scale);
    close(rx + halfLine, radiusFeet * scale);
    close(ry, rx);
    close(join, endX);
    close(Math.hypot(join - 152.64, top - 220), rx);
    assert.ok(join > 152.64, "the arc goes toward midcourt rather than behind the basket");
  }
});

test("boundary and court lines use a two-inch stroke outside the playing rectangle", () => {
  const scale = 8.32;
  const boundary = court.match(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="none" stroke="#f5e6c8" stroke-width="([\d.]+)"/);
  assert.ok(boundary);
  const [, x, y, width, height, stroke] = boundary.map(Number);
  close(stroke / scale * 12, 2);
  close(x + stroke / 2, 108.96);
  close(y + stroke / 2, 12);
  close(x + width - stroke / 2, 891.04);
  close(y + height - stroke / 2, 428);
  const markings = court.match(/<g fill="none" stroke="#fff1d3" stroke-width="([\d.]+)"/);
  assert.ok(markings);
  close(Number(markings[1]) / scale * 12, 2);
  assert.match(court, /<circle cx="500" cy="220" r="49\.2267"/);
  close((49.2267 + stroke / 2) / scale, 6);
});

test("lane and free-throw semicircle painted edges follow league dimensions at both ends", () => {
  const scale = 8.32;
  const halfLine = scale / 12;
  let freeThrowX;
  for (const [league, width] of [["nba", 16], ["college", 12]]) {
    const group = court.match(new RegExp(`<g class="court-${league}-lines">([\\s\\S]*?)</g>`))?.[1];
    assert.ok(group);
    const lane = group.match(/<path d="M([\d.]+) ([\d.]+)H([\d.]+)V([\d.]+)H([\d.]+)"/);
    assert.ok(lane, `${league} lane exists`);
    const [, baseline, top, line, bottom, endBaseline] = lane.map(Number);
    close(baseline, 108.96);
    close(endBaseline, baseline);
    close((bottom + halfLine - (top - halfLine)) / scale, width);
    close((line + halfLine - baseline) / scale, 19);
    close((line - halfLine - baseline) / scale, 18 + 10 / 12);
    close((top + bottom) / 2, 220);
    // Reflection about x=500 reverses which edge is farthest from the baseline.
    close(((1000 - baseline) - (1000 - line - halfLine)) / scale, 19);
    freeThrowX = line;
  }
  const arc = court.match(/<path d="M([\d.]+) ([\d.]+) A([\d.]+) ([\d.]+) 0 0 1 ([\d.]+) ([\d.]+)"/);
  assert.ok(arc);
  const [, x, top, rx, ry, endX, bottom] = arc.map(Number);
  close(x, freeThrowX);
  close(endX, x);
  close(rx, ry);
  close((rx + halfLine) / scale, 6);
  close(top, 220 - rx);
  close(bottom, 220 + rx);
  assert.match(court, /<use href="#court-left-end" transform="translate\(1000 0\) scale\(-1 1\)"/);
});

test("both leagues share a four-foot restricted area joined to the backboard at both baskets", () => {
  const leftEnd = court.match(/<g id="court-left-end">([\s\S]*?)<\/g>\s*<use href="#court-left-end"/)?.[1];
  assert.ok(leftEnd);
  // The path is outside the league-specific groups and is shared by both.
  assert.match(leftEnd, /<\/g>\s*<!-- Six-foot free-throw radius/);
  const sharedMarkings = leftEnd.slice(leftEnd.indexOf("Six-foot free-throw radius"));
  assert.ok(!sharedMarkings.includes('class="court-nba-lines"'));
  assert.ok(!sharedMarkings.includes('class="court-college-lines"'));
  const restricted = sharedMarkings.match(/<path d="M([\d.]+) ([\d.]+)H([\d.]+) A([\d.]+) ([\d.]+) 0 0 1 ([\d.]+) ([\d.]+)H([\d.]+)"/);
  assert.ok(restricted);
  const [, backboard, top, basket, rx, ry, endX, bottom, endBackboard] = restricted.map(Number);
  const board = sharedMarkings.match(/<path d="M([\d.]+) ([\d.]+)v([\d.]+)"/);
  assert.ok(board);
  close(backboard, Number(board[1]));
  close(endBackboard, backboard);
  close(basket, 152.64);
  close(endX, basket);
  close(rx, ry);
  close((rx - 8.32 / 12) / 8.32, 4);
  close(top, 220 - rx);
  close(bottom, 220 + rx);
  assert.ok(backboard < basket, "extensions run from the backboard toward the basket");
  assert.match(court, /<use href="#court-left-end" transform="translate\(1000 0\) scale\(-1 1\)"/);
  // Reflection preserves both joins and places the extensions on the other backboard.
  close(1000 - endBackboard, 1000 - Number(board[1]));
  close(1000 - endX, 1000 - basket);
});

test("court markings follow the selected league including a changed game", () => {
  assert.match(app, /document\.querySelector\("\.basketball-court"\)\.dataset\.league = payload\.league/);
  assert.match(app, /document\.querySelector\("\.basketball-court"\)\.dataset\.league = game\.league/);
  assert.match(css, /\.basketball-court \{ --court-nba-display: inline; --court-college-display: none; \}/);
  assert.match(css, /\.basketball-court\[data-league="mens-college-basketball"\] \{ --court-nba-display: none; --court-college-display: inline; \}/);
  assert.match(css, /\.basketball-court\[data-league="womens-college-basketball"\] \{ --court-nba-display: none; --court-college-display: inline; \}/);
  assert.match(css, /\.court-nba-lines \{ display: var\(--court-nba-display\); \}/);
  assert.match(css, /\.court-college-lines \{ display: var\(--court-college-display\); \}/);
});
