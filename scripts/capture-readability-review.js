// Start the app first, then run:
// CHROME_PATH="/path/to/chromium" node scripts/capture-readability-review.js http://localhost:4173
// Optional REVIEW_OUTPUT sets the artifact directory. No npm dependencies required.
// REVIEW_VERIFY=1 also checks rendered geometry, responsive scores, and all replay frames.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const base = process.argv[2] ?? "http://localhost:4173";
const output = resolve(process.env.REVIEW_OUTPUT ?? "dist/readability/screenshots");
const verify = process.env.REVIEW_VERIFY === "1";
const temp = await mkdtemp(join(process.env.REVIEW_TMPDIR ?? tmpdir(), "scoreboard-audit-"));
const chrome = spawn(process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ["--headless=new", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars",
    `--user-data-dir=${join(temp, "profile")}`, "--remote-debugging-pipe"],
  { stdio: ["ignore", "ignore", "inherit", "pipe", "pipe"] });
const pending = new Map();
let id = 0;
let buffer = "";
chrome.stdio[4].on("data", (chunk) => {
  buffer += chunk.toString();
  let end;
  while ((end = buffer.indexOf("\0")) !== -1) {
    const raw = buffer.slice(0, end);
    buffer = buffer.slice(end + 1);
    if (!raw) continue;
    const message = JSON.parse(raw);
    const request = pending.get(message.id);
    if (!request) continue;
    clearTimeout(request.timer);
    pending.delete(message.id);
    if (message.error) request.reject(new Error(JSON.stringify(message.error)));
    else request.resolve(message.result);
  }
});
function send(method, params = {}, sessionId) {
  const messageId = ++id;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(messageId); reject(new Error(`${method} timed out`)); }, 45_000);
    pending.set(messageId, { resolve, reject, timer });
    chrome.stdio[3].write(`${JSON.stringify({ id: messageId, method, params, sessionId })}\0`);
  });
}

const selectors = [".games-browser", "#games-title", ".games-actions button", ".games-leagues a",
  "#games-status", ".games-date", ".game-card", ".game-card-meta", ".game-card-name", ".game-card-score",
  ".brand-copy h1", ".team-name", ".team-record", ".score-number", ".clock-time", ".clock-period",
  ".clock-estimate", ".ball-detail", ".down-distance", ".game-meta", ".status-pill", ".favorite-team",
  ".play-panel h2", ".drive-summary", "#recent-plays li", ".leader-name", ".leader-metric", ".leader-yards",
  ".feed-status", "#kickoff-countdown-value", ".countdown-label", ".highlight-headline", "#highlight-detail",
  ".team-search h2", ".team-search-label", ".team-search-result span", ".team-search p", ".team-search-footer"];

try {
  await once(chrome, "spawn");
  await mkdir(output, { recursive: true });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const call = (method, params) => send(method, params, sessionId);
  const evaluate = async (expression) => {
    const response = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
    return response.result.value;
  };
  const waitFor = async (expression) => evaluate(`new Promise((resolve, reject) => {
    const start = Date.now(); const timer = setInterval(() => {
      if (${expression}) { clearInterval(timer); resolve(true); }
      else if (Date.now() - start > 40000) { clearInterval(timer); reject(new Error('Page readiness timeout')); }
    }, 100);
  })`);
  const captures = [];
  const checks = [];
  await call("Page.enable");
  // Rendered checks complement the source-pattern tests: overflow is a geometry issue.
  await call("Page.addScriptToEvaluateOnNewDocument", { source: `window.reviewLayout = () => {
    const errors = [];
    const shown = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'
      && !el.closest('[hidden]');
    const inside = (child, parent, label) => {
      const a = child.getBoundingClientRect(), b = parent.getBoundingClientRect();
      if (a.top < b.top - 1 || a.bottom > b.bottom + 1 || a.left < b.left - 1 || a.right > b.right + 1)
        errors.push(label + ' outside container');
    };
    const display = document.querySelector('.display');
    if (display) {
      inside(document.querySelector('.footer-bar'), display, 'footer');
      const row = document.querySelector('.gamecast-layout');
      if (row.getBoundingClientRect().height / (display.getBoundingClientRect().width / 1920) < 280)
        errors.push('field/drive row below 280 design pixels');
      for (const selector of ['.score-panel', '.gamecast-layout']) inside(document.querySelector(selector), display, selector);
      const field = document.querySelector('.football-field');
      const fieldWrap = document.querySelector('.field-wrap');
      if (field && fieldWrap) {
        inside(field, fieldWrap, 'field SVG');
        const svg = field.getBoundingClientRect(), panel = fieldWrap.getBoundingClientRect();
        const scoreHeight = document.querySelector('.score-panel').getBoundingClientRect().height;
        if (innerWidth === 1920 && innerHeight === 1200 && scoreHeight < 310 && Math.abs(panel.height - 550) > 1)
          errors.push('field/drive row is not 550px at native size (' + panel.height + ')');
        if (innerWidth === 1920 && innerHeight === 1200 && scoreHeight < 310 && Math.abs(svg.height - 532) > 1)
          errors.push('field viewport is not 532px at native size (' + svg.height + ')');
      }
      const next = document.querySelector('.next-game'), leaders = document.querySelector('.game-leaders');
      const status = document.querySelector('.footer-bar .feed-status');
      if (shown(next) && shown(leaders) && next.getBoundingClientRect().top < leaders.getBoundingClientRect().bottom - 1)
        errors.push('Next Up overlaps Game Leaders');
      if (shown(next) && next.getBoundingClientRect().bottom > status.getBoundingClientRect().top + 1)
        errors.push('Next Up overlaps feed status');
      if (shown(leaders) && leaders.getBoundingClientRect().bottom > status.getBoundingClientRect().top + 1)
        errors.push('Game Leaders overlaps feed status');
      for (const selector of ['.team-name', '.score-number', '.clock-time', '.clock-period', '#kickoff-countdown-value']) {
        for (const el of document.querySelectorAll(selector)) {
          if (!shown(el)) continue;
          const range = document.createRange(); range.selectNodeContents(el);
          const r = range.getBoundingClientRect(), b = el.getBoundingClientRect();
          if (r.left < b.left - 1 || r.right > b.right + 1) errors.push(selector + ' text overflows its cell');
        }
      }
      const highlight = document.querySelector('#highlight');
      if (shown(highlight)) for (const selector of ['.highlight-context', '.highlight-headline', '#highlight-detail']) {
        const el = document.querySelector(selector); if(shown(el)) inside(el, highlight, selector);
      }
    }
    const grid = document.querySelector('.games-grid');
    if (grid) {
      const browser = document.querySelector('.games-browser');
      const footer = document.querySelector('.games-footer');
      inside(footer, browser, 'scores footer');
      const footerRect = footer.getBoundingClientRect();
      if (footerRect.bottom < innerHeight - 20 || footerRect.bottom > innerHeight + 1)
        errors.push('scores freshness not at bottom of viewport');
      if (document.querySelector('.games-list').getBoundingClientRect().bottom > footerRect.top + 1)
        errors.push('scores list overlaps freshness footer');
      if (innerWidth === 1920 && getComputedStyle(grid).gridTemplateColumns.split(' ').length !== 3)
        errors.push('scores should have three columns at native width');
      if (document.documentElement.scrollWidth > innerWidth) errors.push('horizontal page overflow');
      for (const el of document.querySelectorAll('.game-card-name, .game-card-score, .game-card-meta, .game-card-team img')) {
        inside(el, el.closest('.game-card'), el.className || 'logo');
        if (el.scrollWidth > el.clientWidth + 1) errors.push(el.className + ' text overflow');
      }
    }
    return errors;
  };` });
  await call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  const metrics = async (width = 1920, height = 1200, deviceScaleFactor = 1) => {
    await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor, mobile: false });
    await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
  };
  await metrics();
  const navigate = async (path, ready) => {
    await call("Page.navigate", { url: base + path });
    await waitFor(ready);
    await evaluate(`Promise.race([
      document.fonts.ready.then(() => Promise.all([...document.images].map(image => image.decode().catch(() => {})))),
      new Promise(resolve => setTimeout(resolve, 8000))])`);
  };
  const capture = async (name, notes) => {
    // Let resize callbacks and reduced-motion entrance animations finish first.
    await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
    if (verify) checks.push({ name, errors: await evaluate("window.reviewLayout()") });
    const details = await evaluate(`(() => {
      const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'
        && !el.closest('[hidden]');
      const rect = el => { const r = el.getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height }; };
      const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d');
      const samples = ${JSON.stringify(selectors)}.flatMap(selector => {
        const elements = [...document.querySelectorAll(selector)].filter(visible);
        return elements.slice(0, 3).map(el => {
          const css = getComputedStyle(el);
          // CSS font shorthand can serialize to an empty string with numeric variants.
          ctx.font = css.fontWeight + ' ' + css.fontSize + ' ' + css.fontFamily;
          return { selector, text: el.textContent.trim().replace(/\\s+/g,' ').slice(0,220),
            fontSize: parseFloat(css.fontSize), capHeight: ctx.measureText('H').actualBoundingBoxAscent,
            weight: css.fontWeight, lineHeight: css.lineHeight, color: css.color,
            background: css.backgroundColor, rect: rect(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
        });
      });
      return { url: location.href, title: document.title, viewport: { width: innerWidth, height: innerHeight,
        dpr: devicePixelRatio }, transform: document.querySelector('.mount')?.style.transform,
        page: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
        cardCount: document.querySelectorAll('.game-card').length,
        cardsInViewport: [...document.querySelectorAll('.game-card')].filter(card => {
          const r = card.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight;
        }).length,
        gridColumns: document.querySelector('.games-grid') && getComputedStyle(document.querySelector('.games-grid')).gridTemplateColumns,
        displayRect: document.querySelector('.display') && rect(document.querySelector('.display')),
        scorePanelRect: document.querySelector('.score-panel') && rect(document.querySelector('.score-panel')),
        fieldPanelRect: document.querySelector('.field-wrap') && rect(document.querySelector('.field-wrap')),
        fieldRect: document.querySelector('.football-field') && rect(document.querySelector('.football-field')),
        playContentRect: document.querySelector('.drive-content') && rect(document.querySelector('.drive-content')),
        footerRect: document.querySelector('.footer-bar') && rect(document.querySelector('.footer-bar')),
        nextRect: document.querySelector('.next-game') && visible(document.querySelector('.next-game')) && rect(document.querySelector('.next-game')),
        leadersRect: document.querySelector('.game-leaders') && visible(document.querySelector('.game-leaders')) && rect(document.querySelector('.game-leaders')),
        gamesFooterRect: document.querySelector('.games-footer') && rect(document.querySelector('.games-footer')),
        brokenImages: [...document.images].filter(image => image.complete && !image.naturalWidth).map(image => image.src),
        samples };
    })()`);
    if (verify && ["04-dashboard-replay-native", "10-dashboard-college-native"].includes(name)) {
      checks.push({ name: `${name}-field-target`, errors: details.fieldRect.height < 470
        ? [`replay field below 470 native pixels (${details.fieldRect.height})`] : [] });
    }
    const { data } = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    await writeFile(join(output, `${name}.png`), Buffer.from(data, "base64"));
    captures.push({ name, notes, ...details });
    console.log(`${name}: ${details.viewport.width} × ${details.viewport.height} CSS px, DPR ${details.viewport.dpr}`);
  };

  await navigate("/games?league=nfl", "document.querySelectorAll('.game-card').length > 0");
  await capture("01-scores-nfl-native", "Current server API; unmodified UI, native landscape viewport.");
  await metrics(1920, 1200, 2);
  await capture("02-scores-nfl-2x", "Same CSS layout at DPR 2; 3840 × 2400 image, NOT larger physical type.");
  await metrics();
  if (verify) {
    await evaluate("document.querySelectorAll('.games-day')[1]?.scrollIntoView()");
    await capture("13-scores-nfl-scrolled", "Native three-column NFL cards, scrolled to the second date group.");
    for (const [width, height] of [[1280, 800], [768, 1024], [390, 844]]) {
      await metrics(width, height);
      checks.push({ name: 'scores-width-' + width, errors: await evaluate("window.reviewLayout()") });
    }
    await metrics();
  }
  await navigate("/games?league=college-football", "document.querySelectorAll('.game-card').length > 0");
  await capture("03-scores-college-native", "Current server API; unmodified UI.");
  await navigate("/?demo=drive", "document.querySelector('#demo-step')?.textContent.startsWith('Play 1 /')");
  await evaluate(`(() => { for(let i=0;i<35;i++) document.querySelector('#demo-next').click(); })()`);
  await evaluate("new Promise(resolve => setTimeout(resolve, 3500))");
  await capture("04-dashboard-replay-native", "Bundled NFL replay, play 36; page captured without injected styles.");
  if (verify) {
    const hiddenWhenTight = await evaluate(`(() => {
      const next = document.querySelector('.next-game');
      next.hidden = false;
      const hidden = getComputedStyle(next).display === 'none';
      next.hidden = true;
      return hidden;
    })()`);
    checks.push({ name: 'replay-footer-next-up-fallback', errors: hiddenWhenTight ? [] : ['Next Up must yield to leaders in a short replay footer'] });
  }
  await metrics(1920, 1200, 2);
  await capture("05-dashboard-replay-2x", "Same replay at DPR 2 for detail inspection.");
  await metrics();
  await evaluate(`(async () => {
    const frames = await (await fetch('/api/demo?game=nfl')).json();
    const index = frames.findIndex(frame => frame.event?.kind === 'touchdown');
    if (index < 0) throw new Error('No recorded touchdown found');
    document.querySelector('#demo-restart').click();
    for(let i=0;i<index;i++) document.querySelector('#demo-next').click();
  })()`);
  await capture("12-touchdown-native", "Actual recorded replay touchdown, not a live event; captured during takeover.");
  await navigate("/?demo=halftime", "document.querySelector('#feed-label')?.textContent.includes('SIMULATED HALFTIME')");
  await capture("06-halftime-native", "Built-in simulated halftime.");
  await navigate("/?demo=countdown", "document.querySelector('#feed-label')?.textContent.includes('SAMPLE MATCHUP')");
  await capture("07-countdown-native", "Built-in simulated kickoff countdown.");
  await navigate("/", "document.querySelector('.score-panel')?.getAttribute('aria-busy') === 'false'");
  await capture("08-dashboard-current-native", "Current configured team; server API data, no replay toolbar.");
  await evaluate("document.querySelector('#team-picker-toggle').click()");
  await waitFor("document.querySelector('#team-picker-toggle').getAttribute('aria-expanded') === 'true' && !document.querySelector('#team-menu').hidden");
  await capture("15-favorites-menu-native", "Selected favorite opens the same team buttons in a vertical dropdown.");
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))");
  if (!await evaluate("document.querySelector('#team-menu').hidden")) throw new Error("Escape must close the favorites dropdown");
  await evaluate("document.querySelector('#team-search-open').click()");
  await waitFor("document.querySelectorAll('.team-search-result').length > 0");
  await capture("09-team-search-native", "Actual team search dialog; no changes to favorites.");
  await navigate("/?demo=drive&game=college", "document.querySelector('#demo-step')?.textContent.startsWith('Play 1 /')");
  await evaluate(`(() => { for(let i=0;i<35;i++) document.querySelector('#demo-next').click(); })()`);
  await evaluate("new Promise(resolve => setTimeout(resolve, 3500))");
  await capture("10-dashboard-college-native", "Bundled college replay, play 36.");
  if (verify) {
    for (const game of ['nfl', 'college']) {
      await navigate('/?demo=drive&game=' + game, "document.querySelector('#demo-step')?.textContent.startsWith('Play 1 /')");
      const result = await evaluate(`(() => {
        const count = Number(document.querySelector('#demo-progress').max), failures = [];
        for(let i=0;i<count;i++) {
          if(i) document.querySelector('#demo-next').click();
          // Finish the decorative entrance animation; game data/timers stay untouched.
          for (const animation of document.querySelector('#highlight').getAnimations({subtree:true})) {
            if (animation.animationName === 'highlight-arrive') animation.finish();
          }
          const errors = window.reviewLayout();
          if(errors.length) failures.push({ play:i+1, errors });
        }
        return { count, failures };
      })()`);
      checks.push({ name: game + '-all-replay-frames', ...result });
    }
    // Exercise long names and extended network listings without changing app data/files.
    await navigate('/?demo=drive', "document.querySelector('#demo-step')?.textContent.startsWith('Play 1 /')");
    await evaluate(`(() => {
      document.querySelector('#away-name').textContent = 'Tampa Bay Buccaneers';
      document.querySelector('#home-name').textContent = 'Washington Commanders';
      document.querySelector('#game-broadcast').textContent = 'ESPN / ABC / Disney+ / ESPN Deportes';
      document.querySelector('#away-side').textContent = 'DESIGNATED AWAY';
      document.querySelector('#home-side').textContent = 'DESIGNATED HOME';
    })()`);
    await capture('14-long-name-stress', 'Synthetic typography stress: long full team names, neutral labels and broadcast list, on a recorded replay.');
    await navigate('/?demo=drive&game=college', "document.querySelector('#demo-step')?.textContent.startsWith('Play 1 /')");
    await evaluate(`(() => { for(let i=0;i<35;i++) document.querySelector('#demo-next').click(); })()`);
    await evaluate("new Promise(resolve => setTimeout(resolve, 3500))");
  }
  await metrics(1200, 1920);
  await capture("11-portrait-mismatch", "Intentional wrong orientation to demonstrate 62.5% scale, not a supported portrait layout.");
  await writeFile(join(output, "measurements.json"), JSON.stringify({ capturedAt: new Date().toISOString(),
    browser: await send("Browser.getVersion"), captures }, null, 2) + "\n");
  if (verify) {
    await writeFile(join(output, 'layout-checks.json'), JSON.stringify(checks, null, 2) + '\n');
    const failed = checks.filter(check => check.errors?.length || check.failures?.length);
    if(failed.length) throw new Error('Layout checks failed: ' + JSON.stringify(failed));
    console.log('Layout checks passed, including all NFL and college replay frames.');
  }
} finally {
  if (chrome.pid && chrome.exitCode === null) {
    const exited = once(chrome, "exit");
    chrome.kill();
    await exited;
  }
  await rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
