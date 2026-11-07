import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { BASKETBALL_GOALS } from "../public/basketball-shot.js";

test("both basketball rims have an 18-inch painted inside diameter", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const court = html.match(/<svg class="basketball-court"[\s\S]*?<\/svg>/)?.[0];
  assert.ok(court, "basketball court SVG exists");

  const wood = court.match(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="url\(#court-wood\)"/);
  const markings = court.match(/<g fill="none" stroke="#[\da-f]+" stroke-width="([\d.]+)"[^>]*>/i);
  const leftEnd = court.match(/<g id="court-left-end">([\s\S]*?)<\/g>\s*<use href="#court-left-end"/)?.[1];
  const rim = leftEnd?.match(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"[^>]*\/>/);
  const reflection = court.match(/<use href="#court-left-end" transform="translate\(([\d.]+) 0\) scale\(-1 1\)"/);
  assert.ok(wood && markings && rim && reflection, "court, inherited stroke, rim and reflected end exist");

  const scale = Number(wood[4]) / 50;
  const stroke = Number(markings[1]);
  const [, cx, cy, radius] = rim.map(Number);
  const mirrorX = Number(reflection[1]);
  assert.equal(scale, 8.32, "court uses 8.32 units per foot");
  assert.equal(stroke, 1.3867, "rim inherits the existing court stroke");
  assert.equal(cx, 152.64);
  assert.equal(cy, 220);
  assert.equal(mirrorX - cx, 847.36, "opposite rim retains its mirrored center");

  for (const side of ["left", "right"]) {
    const insideDiameterInches = (2 * radius - stroke) / scale * 12;
    assert.ok(Math.abs(insideDiameterInches - 18) < 0.0001,
      `${side} rim opening is 18 inches, got ${insideDiameterInches}`);
  }
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.match(rim[0], /class="court-flat-rim"/);
  assert.match(css, /\.court-flat-rim\s*\{\s*display: none;/, "flat rims never overlap permanent goals");
  for (const goal of Object.values(BASKETBALL_GOALS)) {
    assert.equal(goal.rimWidth / scale * 12, 18, "permanent rim has an 18-inch opening");
    assert.equal(goal.rim.y, cy);
  }
  assert.equal(BASKETBALL_GOALS.away.rim.x, cx);
  assert.equal(BASKETBALL_GOALS.home.rim.x, mirrorX - cx);
});
