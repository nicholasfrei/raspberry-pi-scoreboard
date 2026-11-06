import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

// Opt in with a Chromium executable; no browser dependency is needed by the app.
test("shot hides only the original rim and restores it on every exit", {
  skip: !process.env.BASKETBALL_CHROME_BIN && "set BASKETBALL_CHROME_BIN to run the Chromium rendering test",
}, async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  const module = await readFile(new URL("../public/basketball-shot.js", import.meta.url), "utf8");
  const court = html.match(/<svg class="basketball-court"[\s\S]*?<\/svg>/)?.[0];
  assert.ok(court);
  const dir = await mkdtemp(join(tmpdir(), "shot-render-"));
  try {
    // Rasterize the actual court, including the <use> shadow tree, to check
    // pixels at the top of both static rims (away from the animated ellipse).
    const fixture = `<!doctype html><body>${court}<script>window.onerror = (message, source, line, column) => { document.body.dataset.error = message + ' at ' + line + ':' + column; };</script><script>
      ${module.replace("export function createBasketballShot", "function createBasketballShot")}
      (async () => {
        document.body.dataset.stage = 'started';
        const svg = document.querySelector('svg');
        svg.setAttribute('width', '1000'); svg.setAttribute('height', '440');
        const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
        style.textContent = ${JSON.stringify(css)} + '\\n.basketball-court { display: block; width: 1000px; height: 440px; }';
        svg.prepend(style);
        const canvas = document.createElement('canvas'); canvas.width = 4000; canvas.height = 1760;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        let next = 0, reduced = false;
        const frames = new Map();
        const shot = createBasketballShot({ svg,
          requestFrame(callback) { frames.set(++next, callback); return next; },
          cancelFrame(id) { frames.delete(id); }, prefersReducedMotion: () => reduced });
        const geometry = { start: { x: 330, y: 240 }, control: { x: 245, y: 100 },
          rim: { x: 152.64, y: 220 }, dropY: 236, rimWidth: 12.48, ballRadius: 3.25 };
        const frame = time => { const [id, callback] = frames.entries().next().value; frames.delete(id); callback(time); };
        const results = [];
        async function capture(stage) {
          document.body.dataset.stage = stage;
          const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
          const image = new Image(); image.src = url; await image.decode();
          context.clearRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0, canvas.width, canvas.height);
          URL.revokeObjectURL(url);
          const visible = x => {
            const pixels = context.getImageData(Math.round(x * 4) - 1, Math.round((220 - 6.93335) * 4) - 1, 3, 3).data;
            for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 210 && pixels[i + 1] > 200 && pixels[i + 2] > 175) return true;
            return false;
          };
          results.push({ stage, left: visible(152.64), right: visible(847.36), active: svg.hasAttribute('data-basketball-shot-active') });
        }
        await capture('initial');
        shot.start({ geometry, durationMs: 1000 }); await capture('active');
        shot.start({ geometry, durationMs: 1000 }); await capture('replacement');
        shot.stop(); await capture('stopped');
        shot.start({ geometry, durationMs: 1000 }); frame(0); frame(1000); await capture('completed');
        reduced = true; shot.start({ geometry }); await capture('reduced-skip');
        reduced = false; shot.start({ geometry }); frame(0); reduced = true; frame(10); await capture('reduced-running');
        reduced = false; shot.start({ geometry }); reduced = true; shot.start({ geometry }); await capture('reduced-replacement');
        document.body.dataset.result = JSON.stringify(results);
      })().catch(error => { document.body.dataset.error = String(error.stack || error); });
    </script></body>`;
    const path = join(dir, "court.html");
    await writeFile(path, fixture);
    const { stdout } = await promisify(execFile)(process.env.BASKETBALL_CHROME_BIN, [
      "--headless", "--no-sandbox", "--disable-gpu", "--virtual-time-budget=10000", "--dump-dom", `file://${path}`,
    ], { timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
    const encoded = stdout.match(/data-result="([^"]+)"/)?.[1];
    assert.ok(encoded, `browser did not finish rendering: ${stdout.match(/data-(?:error|stage)="[^"]+"/g)?.join(" ") ?? stdout.slice(0, 1000)}`);
    const results = JSON.parse(encoded.replaceAll("&quot;", '"').replaceAll("&amp;", "&"));
    assert.deepEqual(results.map(({ stage, left, right, active }) => [stage, left, right, active]), [
      ["initial", true, true, false], ["active", false, true, true], ["replacement", false, true, true],
      ["stopped", true, true, false], ["completed", true, true, false], ["reduced-skip", true, true, false],
      ["reduced-running", true, true, false], ["reduced-replacement", true, true, false],
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
