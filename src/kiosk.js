import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const loopback = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

// Require a local browser and a same-origin JSON request, not a LAN client or
// a form submitted by another site. Do not trust forwarded headers.
export function isLocalKioskRequest(request) {
  if (!loopback.has(request.socket.remoteAddress)) return false;
  try {
    const host = new URL(`http://${request.headers.host}`);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(host.hostname)) return false;
    return request.headers.origin === host.origin
      && request.headers["content-type"]?.split(";", 1)[0].trim() === "application/json"
      && (!request.headers["sec-fetch-site"] || request.headers["sec-fetch-site"] === "same-origin");
  } catch { return false; }
}

export function isScoreboardKiosk(args, profile) {
  return ["chromium", "chromium-browser"].includes(basename(args[0] ?? ""))
    && args.includes("--kiosk")
    && !args.some((arg) => arg.startsWith("--type="))
    && (args.includes(`--user-data-dir=${profile}`)
      || args.some((arg, index) => arg === "--user-data-dir" && args[index + 1] === profile));
}

// Match the documented launcher exactly; never kill a user's other browsers.
// The server and desktop run as the same non-root Pi user in the install guide.
export async function closeScoreboardKiosk({
  platform = process.platform, uid = process.getuid?.(), home = homedir(),
  proc = "/proc", kill = process.kill, wait = delay,
} = {}) {
  if (platform !== "linux" || !uid) throw new Error("Exit is available on the Raspberry Pi kiosk. Close this browser tab to leave the app here.");
  const profile = join(home, ".config/chromium-scoreboard");
  async function readKiosk(pid) {
    try {
      const directory = join(proc, String(pid));
      if ((await stat(directory)).uid !== uid) return null;
      const args = (await readFile(join(directory, "cmdline"), "utf8")).split("\0").filter(Boolean);
      if (!isScoreboardKiosk(args, profile)) return null;
      // Field 22 is the process start time. Recheck it before escalating rather
      // than trusting a PID that might now belong to a different process.
      const status = await readFile(join(directory, "stat"), "utf8");
      const fields = status.slice(status.lastIndexOf(")") + 2).trim().split(/\s+/);
      if (!["Z", "X"].includes(fields[0]) && /^\d+$/.test(fields[19] ?? "")) {
        return { pid: Number(pid), started: fields[19] };
      }
      return null;
    } catch (error) {
      // Processes can disappear while /proc is being read.
      if (["ENOENT", "ESRCH", "EACCES"].includes(error.code)) return null;
      throw error;
    }
  }
  const targets = [];
  for (const pid of await readdir(proc)) {
    if (!/^\d+$/.test(pid)) continue;
    const target = await readKiosk(pid);
    if (target) targets.push(target);
  }
  if (!targets.length) throw new Error("Scoreboard kiosk not found. Use the dedicated Chromium launcher from the Raspberry Pi setup guide, under the same user as the server.");
  function signal(target, name) {
    try {
      kill(target.pid, name);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
  async function waitForExit(pending, attempts) {
    for (let attempt = 0; ; attempt++) {
      const alive = [];
      for (const target of pending) {
        const current = await readKiosk(target.pid);
        if (current?.started === target.started) alive.push(target);
      }
      if (!alive.length || attempt === attempts) return alive;
      pending = alive;
      await wait(50);
    }
  }
  for (const target of targets) signal(target, "SIGTERM");
  const remaining = await waitForExit(targets, 40);
  // A hung Chromium can accept SIGTERM without ever closing its window. Only
  // force the same dedicated kiosk, never its renderer PIDs or other browsers.
  for (const target of remaining) signal(target, "SIGKILL");
  if ((await waitForExit(remaining, 20)).length) {
    throw new Error("The scoreboard browser did not close. Try Alt+F4 or restart the kiosk browser.");
  }
}
