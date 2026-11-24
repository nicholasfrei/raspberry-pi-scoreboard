import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

test("favorites HTTP route accepts NBA aliases and numeric NBA, NCAAM and NCAAW IDs", { timeout: 15_000 }, async (t) => {
  const reservation = createServer();
  reservation.listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));

  // Exercise the real HTTP validation and schedule loader without ESPN/network dependencies.
  const preload = `globalThis.fetch = async (url) => {
    const parsed = new URL(url);
    const key = parsed.pathname.split("/").at(-2);
    const league = parsed.pathname.split("/").at(-4);
    if (parsed.origin !== "https://site.api.espn.com"
        || !["nba", "mens-college-basketball", "womens-college-basketball"].includes(league)
        || parsed.pathname !== "/apis/site/v2/sports/basketball/" + league + "/teams/" + key + "/schedule"
        || !["sa", "lal", "24", "13", "251"].includes(key)) throw new Error("Unexpected upstream request: " + url);
    const id = { sa: "24", lal: "13", "24": "24", "13": "13", "251": "251" }[key];
    return { ok: true, json: async () => ({ team: { id }, events: [{
      id: "next-" + id, date: new Date(Date.now() + 3600000).toISOString(), competitions: [{
        status: { type: { state: "pre" } }, competitors: [
          { homeAway: "away", team: { id } }, { homeAway: "home", team: { id: "23" } }
        ]
      }]
    }] }) };
  };`;
  const server = spawn(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(preload)}`, "server.js"], {
    cwd: new URL("../", import.meta.url),
    env: { ...process.env, PORT: String(port), SCOREBOARD_CONFIG: fileURLToPath(new URL("./fixtures/static-assets-config.json", import.meta.url)) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let errors = "";
  server.stderr.on("data", (data) => { errors += data; });
  t.after(async () => {
    if (server.exitCode !== null || server.signalCode !== null) return;
    const exited = once(server, "exit");
    server.kill();
    await exited;
  });
  await Promise.race([
    once(server.stdout, "data", { signal: AbortSignal.timeout(10_000) }),
    once(server, "exit").then(([code]) => { throw new Error(`Server exited with ${code}: ${errors}`); }),
  ]);

  for (const [key, id] of [["nba:sa", "24"], ["nba:lal", "13"], ["nba:24", "24"], ["nba:13", "13"],
    ["mens-college-basketball:251", "251"], ["womens-college-basketball:251", "251"]]) {
    const response = await fetch(`http://127.0.0.1:${port}/api/favorite-games?team=${encodeURIComponent(key)}`);
    assert.equal(response.status, 200, `${key} must be accepted by the route: ${errors}`);
    const schedule = await response.json();
    assert.equal(schedule.stale, false, `${key} must also be accepted by the schedule loader`);
    assert.equal(schedule.key, key);
    assert.equal(schedule.teamId, id);
    assert.equal(schedule.games[0].selectedTeam.id, id);
  }
  for (const key of ["nba:lakers", "nba:../sa", "mens-college-basketball:ark", "womens-college-basketball:tex", "college-football:tex", "mlb:sa"]) {
    const response = await fetch(`http://127.0.0.1:${port}/api/favorite-games?team=${encodeURIComponent(key)}`);
    assert.equal(response.status, 400, `${key} remains invalid`);
  }
});
