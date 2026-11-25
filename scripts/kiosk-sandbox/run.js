// A real Chromium window on an isolated Linux desktop; no browser npm packages.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

const children = [];
function start(command, args, options = {}) {
  const child = spawn(command, args, { stdio: "ignore", ...options });
  children.push(child);
  return child;
}
async function waitFor(check, label, timeout = 15_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(100);
  }
  throw new Error(`Timed out: ${label}`);
}
function windows(pid) {
  try { return execFileSync("xdotool", ["search", "--onlyvisible", "--pid", String(pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return ""; }
}
function connect(browser) {
  let id = 0, buffer = "";
  const pending = new Map();
  browser.stdio[4].on("data", (chunk) => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf("\0")) >= 0) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      const request = pending.get(message.id);
      if (!request) continue;
      pending.delete(message.id);
      clearTimeout(request.timer);
      if (message.error) request.reject(new Error(JSON.stringify(message.error)));
      else request.resolve(message.result);
    }
  });
  browser.on("exit", () => {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(new Error("Browser closed"));
    }
    pending.clear();
  });
  return (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const messageId = ++id;
    const timer = setTimeout(() => { pending.delete(messageId); reject(new Error(`${method} timed out`)); }, 10_000);
    pending.set(messageId, { resolve, reject, timer });
    browser.stdio[3].write(`${JSON.stringify({ id: messageId, method, params, sessionId })}\0`);
  });
}

try {
  start("Xvfb", [process.env.DISPLAY, "-screen", "0", "1920x1200x24", "-ac"]);
  await waitFor(() => {
    try { execFileSync("xdpyinfo", [], { stdio: "ignore" }); return true; } catch { return false; }
  }, "virtual desktop");
  const desktop = start("openbox", []);
  await waitFor(() => {
    try { return execFileSync("xdotool", ["getwindowfocus"], { stdio: ["ignore", "pipe", "ignore"] }).length > 0; }
    catch { return false; }
  }, "window manager");
  const server = start(process.execPath, ["server.js"], {
    env: { ...process.env, PORT: "4173", SCOREBOARD_CONFIG: "/app/test/fixtures/static-assets-config.json" },
    stdio: ["ignore", "inherit", "inherit"],
  });
  await waitFor(async () => {
    try { return (await fetch("http://localhost:4173/api/health")).ok; } catch { return false; }
  }, "scoreboard server");

  function launch(profile, kiosk = true) {
    return start("chromium", ["--no-sandbox", "--disable-dev-shm-usage", "--no-first-run",
      "--no-default-browser-check", "--password-store=basic", "--kiosk", "--noerrdialogs",
      "--disable-session-crashed-bubble", `--user-data-dir=${process.env.HOME}/.config/${profile}`,
      "--remote-debugging-pipe", kiosk ? "http://localhost:4173/?demo=drive" : "about:blank"].filter((arg) => kiosk || arg !== "--kiosk"), {
      stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"],
    });
  }
  const personal = launch("personal-browser", false);
  await waitFor(() => windows(personal.pid), "ordinary browser window");
  const reference = launch("chromium-scoreboard");
  await waitFor(() => windows(reference.pid), "reference kiosk window");
  execFileSync("xdotool", ["windowactivate", "--sync", windows(reference.pid).split("\n")[0]], { stdio: "ignore" });
  execFileSync("xdotool", ["key", "alt+F4"], { stdio: "ignore" });
  await waitFor(() => reference.exitCode !== null || reference.signalCode !== null, "reference Alt+F4 closes Chromium");
  assert.equal(windows(reference.pid), "");
  console.log("PASS: Alt+F4 reference removes the kiosk window");
  const browser = launch("chromium-scoreboard");
  const send = connect(browser);
  await waitFor(() => windows(browser.pid), "visible Chromium kiosk window");
  const { targetInfos } = await send("Target.getTargets");
  const page = targetInfos.find((target) => target.type === "page");
  assert.ok(page, "scoreboard page exists");
  const { sessionId } = await send("Target.attachToTarget", { targetId: page.targetId, flatten: true });
  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
  await waitFor(() => evaluate("Boolean(document.querySelector('#app-exit'))"), "exit controls loaded");
  assert.equal(await evaluate("location.origin"), "http://localhost:4173");
  await evaluate("document.querySelector('#team-search-open').click(); document.querySelector('[data-exit-app]').click()");
  assert.equal(await evaluate("document.querySelector('#app-exit').open"), true);
  await evaluate("document.querySelector('#app-exit [data-close]').click()");
  assert.equal(await evaluate("document.querySelector('#app-exit').open"), false);
  assert.ok(windows(browser.pid), "Cancel preserves the kiosk window");
  console.log("PASS: Cancel leaves the scoreboard open");

  await evaluate("document.querySelector('[data-exit-app]').click(); document.querySelector('.shutdown-app').click()");
  await waitFor(() => browser.exitCode !== null || browser.signalCode !== null, "Exit to desktop closes Chromium");
  assert.equal(windows(browser.pid), "", "kiosk window is gone, revealing the virtual desktop");
  await delay(1000);
  assert.equal(windows(browser.pid), "", "kiosk does not immediately reopen");
  assert.equal(server.exitCode, null, "server remains running");
  assert.equal(desktop.exitCode, null, "desktop remains running");
  assert.equal((await fetch("http://localhost:4173/api/health")).status, 200);
  assert.ok(windows(personal.pid), "ordinary browser is untouched");
  console.log("PASS: Exit to desktop removes the actual kiosk window and leaves the desktop, other browser, and server running");

  const hung = launch("chromium-scoreboard");
  await waitFor(() => windows(hung.pid), "second kiosk window");
  process.kill(hung.pid, "SIGSTOP");
  // An unresponsive browser cannot dispatch a click. Submit its same local
  // request from the harness after freezing it, to exercise server recovery.
  const response = await fetch("http://localhost:4173/api/kiosk/exit", { method: "POST", headers: {
    Origin: "http://localhost:4173", "Content-Type": "application/json",
  }, body: "{}" });
  assert.equal(response.status, 200, await response.text());
  await waitFor(() => hung.exitCode !== null || hung.signalCode !== null, "unresponsive kiosk closes", 5000);
  assert.equal(windows(hung.pid), "", "even an unresponsive kiosk window disappears");
  assert.ok(windows(personal.pid), "force-close does not affect ordinary browsers");
  assert.equal(desktop.exitCode, null, "force-close preserves the desktop");
  assert.equal((await fetch("http://localhost:4173/api/health")).status, 200);
  console.log("PASS: Unresponsive Chromium is force-closed without touching other browsers or the app server");
} finally {
  for (const child of children.reverse()) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    const force = setTimeout(() => child.kill("SIGKILL"), 3000);
    await exited;
    clearTimeout(force);
  }
}
