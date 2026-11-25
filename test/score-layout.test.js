import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

test("basketball reclaims football possession tracks for three-digit scores", async () => {
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.mount\.is-basketball \.score-readout\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\) var\(--clock-width\) minmax\(0, 1fr\);[^}]*gap: 12px;/);
  assert.match(css, /\.mount\.is-basketball \.possession-ball\s*\{[^}]*display: none;/);
});

// Uses the actual header and CSS without introducing a browser dependency.
test("rendered basketball scores stay inside their tracks and clear of the clock", {
  skip: !process.env.BASKETBALL_CHROME_BIN && "set BASKETBALL_CHROME_BIN to run the Chromium rendering test",
}, async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  const panel = html.match(/<section class="score-panel"[\s\S]*?<\/section>/)?.[0];
  assert.ok(panel);
  const dir = await mkdtemp(join(tmpdir(), "score-layout-"));
  try {
    const fixture = `<!doctype html><style>${css}</style><main class="mount">${panel}</main><script>
      try {
        const mount = document.querySelector('.mount');
        const clock = document.querySelector('#game-clock');
        const readout = document.querySelector('.score-readout');
        document.querySelector('#away-name').textContent = 'Boston Celtics';
        document.querySelector('#home-name').textContent = 'Washington Wizards';
        const failures = [];
        let cases = 0;
        for (const scale of [1, 0.625]) {
          mount.style.transform = 'scale(' + scale + ')';
          // Repeated switches also ensure football keeps its possession tracks.
          for (const league of ['nba', 'nfl', 'mens-college-basketball', 'womens-college-basketball', 'nba']) {
            const basketball = league !== 'nfl';
            mount.classList.toggle('is-basketball', basketball);
            const scores = basketball ? [[0, 0], [99, 99], [109, 95], [95, 109], [109, 118], [199, 222], [999, 999], ['—', '—']]
              : [[0, 0], [17, 24], [99, 99]];
            for (const [away, home] of scores) {
              document.querySelector('#away-score').textContent = away;
              document.querySelector('#home-score').textContent = home;
              for (const period of ['Q4', 'OT1', 'HALFTIME', '2ND HALF', null]) {
                clock.hidden = period === null;
                clock.innerHTML = '<span class="clock-period">' + (period ?? '') + '</span><strong class="clock-time">12:00</strong>';
                const clockRect = clock.getBoundingClientRect();
                const readoutRect = readout.getBoundingClientRect();
                const label = [scale, league, away, home, period].join(' / ');
                const check = (condition, message) => { if (!condition) failures.push(label + ': ' + message); };
                if (period !== null) {
                  check(Math.abs((clockRect.left + clockRect.right - readoutRect.left - readoutRect.right) / 2) < 1,
                    'clock must stay centered');
                }
                for (const side of ['away', 'home']) {
                  const score = document.querySelector('#' + side + '-score');
                  const track = score.getBoundingClientRect();
                  const range = document.createRange();
                  range.selectNodeContents(score);
                  const text = range.getBoundingClientRect();
                  check(text.left >= track.left - 0.5 && text.right <= track.right + 0.5, side + ' score overflows its track');
                  if (period !== null) check(side === 'away' ? text.right <= clockRect.left - 8 * scale
                    : text.left >= clockRect.right + 8 * scale, side + ' score crowds the clock divider');
                  const possession = document.querySelector('#' + side + '-possession');
                  check((getComputedStyle(possession).display === 'none') === basketball, 'possession layout does not match sport');
                }
                cases++;
              }
            }
          }
        }
        document.body.dataset.result = JSON.stringify({ failures, cases });
      } catch (error) { document.body.dataset.error = String(error); }
    </script>`;
    const path = join(dir, "header.html");
    await writeFile(path, fixture);
    const { stdout } = await promisify(execFile)(process.env.BASKETBALL_CHROME_BIN, [
      "--headless", "--no-sandbox", "--disable-gpu", "--window-size=1920,1200", "--dump-dom", `file://${path}`,
    ], { timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
    const encoded = stdout.match(/data-result="([^"]+)"/)?.[1];
    assert.ok(encoded, stdout.match(/data-error="[^"]+"/)?.[0] ?? "browser did not finish layout checks");
    const result = JSON.parse(encoded.replaceAll("&quot;", '"').replaceAll("&amp;", "&"));
    assert.equal(result.cases, 350);
    assert.equal(result.failures.length, 0, result.failures.slice(0, 10).join("\n"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
