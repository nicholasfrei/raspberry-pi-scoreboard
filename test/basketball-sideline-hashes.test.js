import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("NBA sideline hash marks extend three feet in at both ends, 28 feet from each baseline", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  const court = html.match(/<svg class="basketball-court"[\s\S]*?<\/svg>/)?.[0];
  assert.ok(court);
  const wood = court.match(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="url\(#court-wood\)"/);
  const markings = court.match(/<g fill="none" stroke="#fff1d3" stroke-width="([\d.]+)"/);
  const leftEnd = court.match(/<g id="court-left-end">([\s\S]*?)<\/g>\s*<use href="#court-left-end"/)?.[1];
  const nba = leftEnd?.match(/<g class="court-nba-lines">([\s\S]*?)<\/g>/)?.[1];
  const college = leftEnd?.match(/<g class="court-college-lines">([\s\S]*?)<\/g>/)?.[1];
  const hashes = nba?.match(/<path class="court-nba-sideline-hashes" d="M([\d.]+) ([\d.]+)V([\d.]+) M([\d.]+) ([\d.]+)V([\d.]+)"\s*\/>/);
  const reflection = court.match(/<use href="#court-left-end" transform="translate\(([\d.]+) 0\) scale\(-1 1\)"/);
  assert.ok(wood && markings && nba && college && hashes && reflection, "court geometry and NBA-only marks exist");
  assert.doesNotMatch(college, /court-nba-sideline-hashes/);
  assert.match(css, /\.court-nba-lines\s*\{\s*display:\s*var\(--court-nba-display\)/);
  assert.match(css, /\.basketball-court\[data-league="mens-college-basketball"\]\s*\{\s*--court-nba-display:\s*none/);
  assert.equal((court.match(/class="court-nba-sideline-hashes"/g) ?? []).length, 1);

  const [, baseline, top, width, height] = wood.map(Number);
  const scale = height / 50;
  const stroke = Number(markings[1]);
  const mirror = Number(reflection[1]);
  const [, topX, topY, topEnd, bottomX, bottomY, bottomEnd] = hashes.map(Number);
  const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.001, `${message}: ${actual} vs ${expected}`);
  close(stroke / scale * 12, 2, "hash width in inches");
  close(mirror - baseline, baseline + width, "reflected baseline");
  for (const [x, y, end, sideline, direction] of [
    [topX, topY, topEnd, top, 1],
    [bottomX, bottomY, bottomEnd, top + height, -1],
  ]) {
    close((x - baseline) / scale, 28, "distance from left baseline to hash center");
    close(((baseline + width) - (mirror - x)) / scale, 28, "distance from right baseline to reflected hash center");
    close(y, sideline, "hash starts at inside sideline edge");
    close((end - y) * direction / scale, 3, "hash extends three feet onto court");
  }
});
