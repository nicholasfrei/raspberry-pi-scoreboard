import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const court = html.match(/<svg class="basketball-court"[\s\S]*?<\/svg>/)?.[0];
assert.ok(court, "basketball court SVG exists");

const number = "(-?[\\d.]+)";
const threePointPath = new RegExp(
  `<path d="M${number} ${number}H${number} A${number} ${number} ${number} ([01]) ([01]) ${number} ${number}H${number}"`,
);

function close(actual, expected, message, tolerance = 0.001) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${message}: ${actual} should be near ${expected}`);
}

// SVG's endpoint-to-center conversion for a circular arc. The flags select one
// of the two possible centers; checking endpoint distances alone cannot do so.
function arcCenter(start, end, radius, largeArc, sweep) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const chord = Math.hypot(dx, dy);
  assert.ok(chord > 0 && chord <= 2 * radius, "arc has distinct endpoints and needs no SVG radius correction");
  const offset = Math.sqrt(radius ** 2 - (chord / 2) ** 2);
  const sign = largeArc === sweep ? -1 : 1;
  return {
    x: (start.x + end.x) / 2 - sign * offset * dy / chord,
    y: (start.y + end.y) / 2 + sign * offset * dx / chord,
  };
}

const rect = court.match(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="url\(#court-wood\)"/);
const markings = court.match(/<g fill="none" stroke="#fff1d3" stroke-width="([\d.]+)"/);
const leftEnd = court.match(/<g id="court-left-end">([\s\S]*?)<\/g>\s*<use href="#court-left-end"/)?.[1];
const rim = leftEnd?.match(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/);
const reflection = court.match(/<use href="#court-left-end" transform="translate\(([\d.]+) 0\) scale\(-1 1\)"/);
assert.ok(rect && markings && rim && reflection, "court scale, line width, basket and reflected end exist");

const [, courtX, , courtWidth, courtHeight] = rect.map(Number);
const scale = courtHeight / 50;
const halfStroke = Number(markings[1]) / 2;
const mirrorX = Number(reflection[1]);
const basket = { x: Number(rim[1]), y: Number(rim[2]) };
const reflect = ({ x, y }) => ({ x: mirrorX - x, y });

for (const [league, radiusFeet, cornerFeet] of [
  ["nba", 23.75, 22],
  ["college", 22 + 1.75 / 12, 21 + 7.875 / 12],
]) {
  test(`${league} three-point SVG arcs resolve to each basket and mirror their painted edges`, () => {
    const group = leftEnd.match(new RegExp(`<g class="court-${league}-lines">([\\s\\S]*?)</g>`))?.[1];
    const path = group?.match(threePointPath);
    assert.ok(path, `${league} three-point path exists`);
    const [, baseline, top, joinX, rx, ry, rotation, largeArc, sweep, endX, bottom, endBaseline] = path.map(Number);
    close(rx, ry, "arc is circular");
    close(rotation, 0, "arc has no axis rotation");
    assert.equal(largeArc, 0, "arc takes the shorter route between corner lines");
    assert.equal(sweep, 1, "left arc sweeps toward midcourt");

    const start = { x: joinX, y: top };
    const end = { x: endX, y: bottom };
    const rightStart = reflect(start);
    const rightEnd = reflect(end);
    const rightBasket = reflect(basket);
    const leftCenter = arcCenter(start, end, rx, largeArc, sweep);
    // A horizontal reflection reverses the SVG sweep direction.
    const rightCenter = arcCenter(rightStart, rightEnd, rx, largeArc, 1 - sweep);

    for (const [side, center, hoop, first, last, boundary] of [
      ["left", leftCenter, basket, start, end, courtX],
      ["right", rightCenter, rightBasket, rightStart, rightEnd, courtX + courtWidth],
    ]) {
      close(center.x, hoop.x, `${side} SVG arc center x`);
      close(center.y, hoop.y, `${side} SVG arc center y`);
      close((rx + halfStroke) / scale, radiusFeet, `${side} outside painted arc radius in feet`);
      close((hoop.y - first.y + halfStroke) / scale, cornerFeet, `${side} top outside painted corner distance in feet`);
      close((last.y - hoop.y + halfStroke) / scale, cornerFeet, `${side} bottom outside painted corner distance in feet`);
      close(Math.abs(hoop.x - boundary) / scale, 5.25, `${side} basket distance from baseline in feet`);
    }

    close(baseline, courtX, "top corner line starts at left baseline");
    close(endBaseline, courtX, "bottom corner line ends at left baseline");
    close(mirrorX - baseline, courtX + courtWidth, "reflected top corner line starts at right baseline");
    close(mirrorX - endBaseline, courtX + courtWidth, "reflected bottom corner line ends at right baseline");
    close(rightStart.x - rightBasket.x, -(start.x - basket.x), "reflected top endpoint x offset");
    close(rightEnd.x - rightBasket.x, -(end.x - basket.x), "reflected bottom endpoint x offset");
    close(rightStart.y - rightBasket.y, start.y - basket.y, "reflected top endpoint y offset");
    close(rightEnd.y - rightBasket.y, end.y - basket.y, "reflected bottom endpoint y offset");
    assert.ok(start.x > basket.x && end.x > basket.x, "left endpoints lie toward midcourt");
    assert.ok(rightStart.x < rightBasket.x && rightEnd.x < rightBasket.x, "right endpoints lie toward midcourt");
  });
}
