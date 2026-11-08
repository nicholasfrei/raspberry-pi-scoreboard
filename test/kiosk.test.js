import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm, chown } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeScoreboardKiosk, isLocalKioskRequest, isScoreboardKiosk } from "../src/kiosk.js";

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
    if (args) await writeFile(join(proc, pid, "cmdline"), args.join("\0") + "\0");
  }
  const signals = [];
  const options = { platform: "linux", uid, home, proc, kill: (...args) => signals.push(args) };
  await closeScoreboardKiosk(options);
  assert.deepEqual(signals, [[101, "SIGTERM"]]);
  await assert.rejects(closeScoreboardKiosk({ ...options, uid: uid + 1 }), /not found/);
  await assert.rejects(closeScoreboardKiosk({ ...options, platform: "darwin" }), /Raspberry Pi kiosk/);
  await assert.rejects(closeScoreboardKiosk({ ...options, uid: 0 }), /Raspberry Pi kiosk/);
  await rm(join(proc, "101"), { recursive: true });
  await assert.rejects(closeScoreboardKiosk(options), /not found/);
  assert.equal(signals.length, 1);
});
