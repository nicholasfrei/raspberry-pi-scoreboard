// Start the app, then run: node scripts/check-celebration-motion.js http://localhost:4173
// Uses installed Chrome (CHROME_PATH overrides the macOS default), with no npm dependencies.
// Optional MOTION_CAPTURE_DIR saves 100ms PNG samples for visual review.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const baseUrl = process.argv[2] ?? "http://localhost:4173";
const captureDir = process.env.MOTION_CAPTURE_DIR;
if (captureDir) await mkdir(captureDir, { recursive: true });
const profile = await mkdtemp(join(tmpdir(), "scoreboard-motion-"));
const chrome = spawn(process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
  "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-gpu",
  `--user-data-dir=${profile}`, "--window-size=1920,1200", "--remote-debugging-pipe",
], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
const ready = once(chrome, "spawn");
const pending = new Map();
const errors = [];
let messageId = 0;
let buffer = "";
chrome.stdio[4].on("data", (chunk) => {
  buffer += chunk.toString();
  let end;
  while ((end = buffer.indexOf("\0")) !== -1) {
    const raw = buffer.slice(0, end);
    buffer = buffer.slice(end + 1);
    if (!raw) continue;
    const message = JSON.parse(raw);
    if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails);
    if (!pending.has(message.id)) continue;
    const { resolve, reject, timer } = pending.get(message.id);
    clearTimeout(timer);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
  }
});
function send(method, params = {}, sessionId) {
  const id = ++messageId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timed out`)); }, 30_000);
    pending.set(id, { resolve, reject, timer });
    chrome.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });
}
try {
  await ready;
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const call = (method, params) => send(method, params, sessionId);
  const evaluate = async (expression) => {
    const result = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  async function load(key) {
    await call("Page.navigate", { url: new URL(`/?demo=celebrations&team=${key}`, baseUrl).href });
    for (let attempt = 0; attempt < 150; attempt++) {
      if (await evaluate(`document.querySelector('#highlight')?.dataset.celebration === '${key}'`)) {
        await evaluate("document.fonts.ready");
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`${key} preview did not load`);
  }
  await call("Page.enable");
  await call("Runtime.enable");
  await call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await call("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1200, deviceScaleFactor: 1, mobile: false });
  for (const key of ["texas", "arkansas", "dallas"]) {
    await load(key);
    const durations = await evaluate(`(() => {
      window.motion = document.querySelector('.touchdown-celebration').getAnimations({subtree:true});
      motion.forEach(animation => animation.pause());
      return motion.map(animation => animation.effect.getComputedTiming().endTime);
    })()`);
    assert.ok(durations.length > 0);
    assert.ok(durations.every((duration) => duration <= 3000), "performances must settle without looping");
    const clip = captureDir ? await evaluate(`(() => {
      const {x,y,width,height} = document.querySelector('.touchdown-celebration').getBoundingClientRect();
      return {x,y,width,height,scale:1};
    })()`) : null;
    // Sample the actual browser transforms, including every leg pose, not just CSS endpoints.
    for (let ms = 0; ms <= 3000; ms += 25) {
      const state = await evaluate(`(() => {
        motion.forEach(animation => { animation.currentTime = ${ms}; });
        const svg = document.querySelector('.touchdown-celebration svg');
        const box = selector => {
          const element = svg.querySelector(selector);
          const bounds = element.getBBox();
          const matrix = svg.getScreenCTM().inverse().multiply(element.getScreenCTM());
          const corners = [[bounds.x,bounds.y],[bounds.x+bounds.width,bounds.y],
            [bounds.x,bounds.y+bounds.height],[bounds.x+bounds.width,bounds.y+bounds.height]]
            .map(([x,y]) => new DOMPoint(x,y).matrixTransform(matrix));
          return { left:Math.min(...corners.map(p=>p.x)), right:Math.max(...corners.map(p=>p.x)),
            top:Math.min(...corners.map(p=>p.y)), bottom:Math.max(...corners.map(p=>p.y)) };
        };
        const rect = element => { const r = element.getBoundingClientRect(); return { top:r.top, bottom:r.bottom }; };
        return { horns:svg.querySelector('.bevo-horns') ? [box('.bevo-horn--left'),box('.bevo-horn--right')] : null,
          shoes:svg.querySelector('.zeke-shoe') ? [box('.zeke-leg--left .zeke-shoe'),box('.zeke-leg--right .zeke-shoe')] : null,
          player:svg.querySelector('.zeke-jump') ? box('.zeke-jump') : null,
          panel:rect(document.querySelector('#highlight')), caption:rect(document.querySelector('figcaption')) };
      })()`);
      assert.ok(state.caption.bottom <= state.panel.bottom - 3, `${key} ${ms}ms: chant is clipped`);
      if (state.horns) {
        const [left, right] = state.horns;
        assert.ok(Math.abs((left.right - left.left) - (right.right - right.left)) < .01, `Bevo ${ms}ms: unequal horns`);
        assert.ok(Math.abs(left.top - right.top) < .01 && Math.abs(left.bottom - right.bottom) < .01, `Bevo ${ms}ms: lopsided horns`);
      }
      if (state.shoes) {
        assert.ok(state.player.top >= 0, `Dallas ${ms}ms: jump clips the player's head`);
        for (const shoe of state.shoes) {
          if (shoe.right >= 346 && shoe.left <= 514 && shoe.bottom > 205) {
            assert.ok(shoe.left >= 350 && shoe.right <= 510, `Dallas ${ms}ms: foot crosses a kettle sidewall: ${JSON.stringify(shoe)}`);
            assert.ok(ms >= 1680, `Dallas ${ms}ms: descending into the kettle before centering above it`);
          }
        }
      }
      if (captureDir && ms % 100 === 0) {
        const { data } = await call("Page.captureScreenshot", { format: "png", clip });
        await writeFile(join(captureDir, `${key}-${String(ms / 100).padStart(3, "0")}.png`), Buffer.from(data, "base64"));
      }
    }
    console.log(`PASS ${key}: 121 browser-sampled poses; ${key === "texas" ? "equal, level horns" : key === "dallas" ? "feet clear the rim before a centered landing" : "finite articulated gait"}; chant fits`);
  }
  await call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  for (const key of ["texas", "arkansas", "dallas"]) {
    await load(key);
    assert.equal(await evaluate("document.querySelector('.touchdown-celebration').getAnimations({subtree:true}).length"), 0);
    if (key === "dallas") assert.equal(await evaluate("getComputedStyle(document.querySelector('.zeke-jump')).transform"), "matrix(1, 0, 0, 1, 430, 290)");
  }
  assert.deepEqual(errors, [], "no runtime exceptions");
  console.log("PASS reduced motion: still poses, including Zeke inside the kettle; no runtime exceptions");
} finally {
  if (chrome.pid && chrome.exitCode === null) {
    const exited = once(chrome, "exit");
    chrome.kill();
    await exited;
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
