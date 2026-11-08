import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";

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
  proc = "/proc", kill = process.kill,
} = {}) {
  if (platform !== "linux" || !uid) throw new Error("Exit is available on the Raspberry Pi kiosk. Close this browser tab to leave the app here.");
  const profile = join(home, ".config/chromium-scoreboard");
  let closed = 0;
  for (const pid of await readdir(proc)) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const directory = join(proc, pid);
      if ((await stat(directory)).uid !== uid) continue;
      const args = (await readFile(join(directory, "cmdline"), "utf8")).split("\0").filter(Boolean);
      if (!isScoreboardKiosk(args, profile)) continue;
      kill(Number(pid), "SIGTERM");
      closed++;
    } catch (error) {
      // Processes can disappear while /proc is being read.
      if (!["ENOENT", "ESRCH", "EACCES"].includes(error.code)) throw error;
    }
  }
  if (!closed) throw new Error("Scoreboard kiosk not found. Use the dedicated Chromium launcher from the Raspberry Pi setup guide, under the same user as the server.");
}
