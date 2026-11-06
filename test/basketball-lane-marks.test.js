import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Sources: NBA 2026-27 rulebook, court diagram p. 8, and NCAA 2026-27
// men's and women's court diagram (PRXBB_CourtDiagram.pdf).
const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
const court = html.match(/<svg class="basketball-court"[\s\S]*?<\/svg>/)?.[0];
assert.ok(court, "basketball court SVG exists");

const wood = court.match(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="url\(#court-wood\)"/);
const reflection = court.match(/<use href="#court-left-end" transform="translate\(([\d.]+) 0\) scale\(-1 1\)"/);
assert.ok(wood && reflection, "court dimensions and mirrored end exist");
const baseline = Number(wood[1]);
const courtWidth = Number(wood[3]);
const scale = Number(wood[4]) / 50;
const mirror = Number(reflection[1]);
const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.001, `${message}: ${actual} vs ${expected}`);

for (const [league, laneWidth, markDepth, marks, blocks] of [
  ["nba", 16, 6, [7, 8, 11, 14], []],
  ["college", 12, 8, [11, 14, 17], [7]],
]) {
  test(`${league} lane-space markings have league-specific dimensions, positions and symmetry`, () => {
    const leagueGroup = court.match(new RegExp(`<g class="court-${league}-lines">([\\s\\S]*?)<g class="court-${league}-lane-marks"`))?.[1];
    const group = court.match(new RegExp(`<g class="court-${league}-lane-marks" fill="([^"]+)" stroke="none">([\\s\\S]*?)</g>`));
    assert.ok(leagueGroup && group, "marks belong to the correct league group and have no inherited stroke");
    assert.notEqual(group[1], "#fff1d3", "marks contrast with lane boundaries");
    assert.match(css, new RegExp(`\\.court-${league}-lines\\s*\\{\\s*display:\\s*var\\(--court-${league}-display\\)`));
    const lane = leagueGroup.match(/<path d="M[\d.]+ ([\d.]+)H[\d.]+V([\d.]+)H[\d.]+"/);
    assert.ok(lane, "league lane boundary exists");
    const halfStroke = 1.3867 / 2;
    const topEdge = Number(lane[1]) - halfStroke;
    const bottomEdge = Number(lane[2]) + halfStroke;
    close((bottomEdge - topEdge) / scale, laneWidth, "outside lane width in feet");

    const rectangles = [...group[2].matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"\s*\/>/g)]
      .map((match) => match.slice(1).map(Number));
    assert.equal(rectangles.length, 2 * (marks.length + blocks.length));
    close(mirror - baseline, baseline + courtWidth, "reflected baseline");

    for (const [edge, y] of [["top", topEdge], ["bottom", bottomEdge]]) {
      const side = rectangles.filter(([, rectY, , height]) => Math.abs((edge === "top" ? rectY + height : rectY) - y) < 0.001);
      assert.equal(side.length, marks.length + blocks.length, `${edge} marks touch outside of lane`);
      for (const [x, , width, height] of side) {
        close(height / scale * 12, markDepth, `${edge} depth in inches`);
        const isBlock = Math.abs(width / scale - 1) < 0.001;
        close(width / scale * 12, isBlock ? 12 : 2, `${edge} width in inches`);
        const feet = isBlock ? blocks : marks;
        const location = isBlock ? x : x + width / 2;
        assert.ok(feet.some((distance) => Math.abs((location - baseline) / scale - distance) < 0.001), `${edge} baseline distance is specified by diagram`);
        // Reflection reverses x, including the width of the painted rectangle.
        const reflectedX = mirror - x - width;
        const reflectedLocation = isBlock ? reflectedX + width : reflectedX + width / 2;
        close(((baseline + courtWidth) - reflectedLocation) / scale, (location - baseline) / scale, `${edge} mirrored distance`);
      }
      for (const distance of marks) {
        assert.equal(side.filter(([x, , width]) => Math.abs(width / scale * 12 - 2) < 0.001 && Math.abs((x + width / 2 - baseline) / scale - distance) < 0.001).length, 1, `${edge} mark at ${distance} ft`);
      }
      for (const distance of blocks) {
        assert.equal(side.filter(([x, , width]) => Math.abs(width / scale - 1) < 0.001 && Math.abs((x - baseline) / scale - distance) < 0.001).length, 1, `${edge} block at ${distance} ft`);
      }
    }
  });
}
