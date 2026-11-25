import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm, chown } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeScoreboardKiosk, isLocalKioskRequest, isScoreboardKiosk } from "../src/kiosk.js";

test("exit confirmation uses simple copy without keyboard or restart instructions", async () => {
  const source = await readFile(new URL("../public/settings.js", import.meta.url), "utf8");
  const dialog = source.match(/exit\.innerHTML = `([\s\S]*?)`;/)[1];
  assert.match(dialog, /<h2 id="app-exit-title">Exit scoreboard\?<\/h2>/);
  assert.match(dialog, /<p id="app-exit-description">Close the scoreboard window and return to the desktop\. The Raspberry Pi stays on\.<\/p>/);
  assert.doesNotMatch(dialog, /Alt\+F4|restart-note|start-scoreboard-kiosk|reboot/i);
});

test("exit requires loopback, a local Host, same Origin, and JSON", () => {
  const request = (address = "127.0.0.1", headers = {}) => ({ socket: { remoteAddress: address }, headers: {
    host: "localhost:4173", origin: "http://localhost:4173", "content-type": "application/json", ...headers,
  } });
  for (const address of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) assert.equal(isLocalKioskRequest(request(address)), true);
  assert.equal(isLocalKioskRequest(request("192.168.1.2")), false);
  for (const headers of [
    { origin: undefined }, { origin: "null" }, { origin: "https://evil.example" },
    { host: "evil.example", origin: "http://evil.example" },
    { "content-type": "text/plain" }, { "sec-fetch-site": "cross-site" },
    { origin: "http://localhost:4174" },
  ]) assert.equal(isLocalKioskRequest(request(undefined, headers)), false);
});

test("kiosk process matching excludes other profiles, subprocesses and commands", () => {
  const profile = "/home/pi/.config/chromium-scoreboard";
  const args = ["/usr/lib/chromium/chromium", "--kiosk", `--user-data-dir=${profile}`];
  assert.equal(isScoreboardKiosk(args, profile), true);
  assert.equal(isScoreboardKiosk(["chromium-browser", "--kiosk", "--user-data-dir", profile], profile), true);
  for (const other of [
    [...args, "--type=renderer"], ["sh", ...args.slice(1)], args.slice(0, 2),
    [args[0], args[2]], [...args.slice(0, 2), `--user-data-dir=${profile}-personal`],
  ]) assert.equal(isScoreboardKiosk(other, profile), false);
});

test("exit signals only the dedicated kiosk and reports unsupported/missing setups", async (t) => {
  const proc = await mkdtemp(join(tmpdir(), "scoreboard-proc-"));
  t.after(() => rm(proc, { recursive: true, force: true }));
  const home = "/home/pi";
  const uid = process.getuid() || 1000;
  for (const [pid, args] of [
    ["101", ["chromium", "--kiosk", `--user-data-dir=${home}/.config/chromium-scoreboard`]],
    ["102", ["chromium", "--kiosk", `--user-data-dir=${home}/.config/personal`]],
    ["103", ["chromium", "--type=renderer"]],
    ["104", null], // A process that disappears during the scan.
  ]) {
    await mkdir(join(proc, pid));
    if (process.getuid() === 0) await chown(join(proc, pid), uid, uid);
    if (args) {
      await writeFile(join(proc, pid, "cmdline"), args.join("\0") + "\0");
      await writeFile(join(proc, pid, "stat"), `${pid} (chromium) S ${Array(18).fill("0").join(" ")} 12345`);
    }
  }
  const signals = [];
  const options = { platform: "linux", uid, home, proc, kill: (...args) => signals.push(args), wait: async () => {
    await rm(join(proc, "101"), { recursive: true, force: true });
  } };
  await assert.rejects(closeScoreboardKiosk({ ...options, uid: uid + 1 }), /not found/);
  await closeScoreboardKiosk(options);
  assert.deepEqual(signals, [[101, "SIGTERM"]]);
  await assert.rejects(closeScoreboardKiosk({ ...options, platform: "darwin" }), /Raspberry Pi kiosk/);
  await assert.rejects(closeScoreboardKiosk({ ...options, uid: 0 }), /Raspberry Pi kiosk/);
  await assert.rejects(closeScoreboardKiosk(options), /not found/);
  assert.equal(signals.length, 1);
});

test("exit verifies termination, forces an unresponsive kiosk, and never reports a still-running browser as closed", async (t) => {
  for (const behavior of ["graceful", "hung", "stuck", "reused", "zombie", "denied"]) {
    await t.test(behavior, async (t) => {
      const proc = await mkdtemp(join(tmpdir(), "scoreboard-exit-"));
      t.after(() => rm(proc, { recursive: true, force: true }));
      const directory = join(proc, "101");
      await mkdir(directory);
      const uid = process.getuid() || 1000;
      if (process.getuid() === 0) await chown(directory, uid, uid);
      await writeFile(join(directory, "cmdline"), "chromium\0--kiosk\0--user-data-dir=/home/pi/.config/chromium-scoreboard\0");
      const status = (started = "12345", state = "S") => `101 (chromium browser) ${state} ${Array(18).fill("0").join(" ")} ${started}`;
      await writeFile(join(directory, "stat"), status());
      const signals = [];
      let waits = 0;
      const options = { platform: "linux", uid, home: "/home/pi", proc,
        kill: (...args) => {
          if (behavior === "denied") throw Object.assign(new Error("Permission denied"), { code: "EPERM" });
          signals.push(args);
        },
        wait: async () => {
          waits++;
          if (behavior === "graceful" || (behavior === "hung" && signals.at(-1)[1] === "SIGKILL")) {
            await rm(directory, { recursive: true, force: true });
          } else if (behavior === "reused") {
            await writeFile(join(directory, "stat"), status("98765"));
          } else if (behavior === "zombie") {
            await writeFile(join(directory, "stat"), status("12345", "Z"));
          }
        },
      };
      if (behavior === "stuck") await assert.rejects(closeScoreboardKiosk(options), /browser did not close/);
      else if (behavior === "denied") await assert.rejects(closeScoreboardKiosk(options), /Permission denied/);
      else await closeScoreboardKiosk(options);
      assert.deepEqual(signals, behavior === "denied" ? [] : behavior === "hung" || behavior === "stuck"
        ? [[101, "SIGTERM"], [101, "SIGKILL"]] : [[101, "SIGTERM"]]);
      if (behavior === "stuck") assert.equal(waits, 60, "termination waits are bounded below the UI's request timeout");
    });
  }
});
