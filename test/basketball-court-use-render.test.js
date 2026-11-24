import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

// Opt in with a Chromium executable; no browser dependency is needed by the app.
// Example: BASKETBALL_CHROME_BIN=/path/to/chromium node --test test/basketball-court-use-render.test.js
test("both court ends render only the selected league after league switches", {
  skip: !process.env.BASKETBALL_CHROME_BIN && "set BASKETBALL_CHROME_BIN to run the Chromium rendering test",
}, async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  const court = html.match(/<svg class="basketball-court"[\s\S]*?<\/svg>/)?.[0];
  assert.ok(court, "basketball court exists");
  const dir = await mkdtemp(join(tmpdir(), "court-render-"));
  try {
    // Render the actual SVG and stylesheet in Chromium's SVG image renderer.
    // Sampling both the lane and corner lines catches extra or missing groups,
    // including the reflected <use> instance that DOM style checks cannot see.
    const fixture = `<!doctype html><body>${court}<script>
      (async () => {
        document.body.dataset.stage = 'started';
        const svg = document.querySelector('svg');
        svg.setAttribute('width', '1000'); svg.setAttribute('height', '440');
        const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
        style.textContent = ${JSON.stringify(css)} + '\\n.basketball-court { display: block; width: 1000px; height: 440px; }';
        svg.prepend(style);
        const canvas = document.createElement('canvas');
        canvas.width = 4000; canvas.height = 1760;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        const results = [];
        for (const league of ['nba', 'mens-college-basketball', 'womens-college-basketball', 'nba']) {
          svg.dataset.league = league;
          const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
          const image = new Image(); image.src = url; await image.decode();
          document.body.dataset.stage = league;
          context.clearRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          URL.revokeObjectURL(url);
          const visible = (x, y) => {
            const pixels = context.getImageData(Math.round(x * 4) - 1, Math.round(y * 4) - 1, 3, 3).data;
            for (let i = 0; i < pixels.length; i += 4) {
              if (pixels[i] > 210 && pixels[i + 1] > 200 && pixels[i + 2] > 175) return true;
            }
            return false;
          };
          for (const x of [120, 880]) {
            results.push({ league, x, nbaLane: visible(x, 154.1333), collegeLane: visible(x, 170.7733),
              nbaArc: visible(x, 37.6533), collegeArc: visible(x, 40.5133) });
          }
        }
        document.body.dataset.result = JSON.stringify(results);
      })().catch(error => { document.body.dataset.error = String(error); });
    </script></body>`;
    const path = join(dir, "court.html");
    await writeFile(path, fixture);
    const { stdout } = await promisify(execFile)(process.env.BASKETBALL_CHROME_BIN, [
      "--headless", "--no-sandbox", "--disable-gpu", "--virtual-time-budget=10000", "--dump-dom", `file://${path}`,
    ], { timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
    const encoded = stdout.match(/data-result="([^"]+)"/)?.[1];
    assert.ok(encoded, `browser did not finish rendering: ${stdout.match(/data-(?:error|stage)="[^"]+"/g)?.join(" ") ?? stdout.slice(0, 1000)}`);
    const results = JSON.parse(encoded.replaceAll("&quot;", '"').replaceAll("&amp;", "&"));
    assert.equal(results.length, 8);
    for (const result of results) {
      const nba = result.league === "nba";
      assert.deepEqual([result.nbaLane, result.collegeLane, result.nbaArc, result.collegeArc],
        [nba, !nba, nba, !nba], `${result.league} end at x=${result.x}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
