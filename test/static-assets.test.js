import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

test("server serves every startup module so the dashboard can leave its loading state", { timeout: 10_000 }, async (t) => {
  const reservation = createServer();
  reservation.listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));

  const server = spawn(process.execPath, ["server.js"], {
    cwd: new URL("../", import.meta.url),
    env: { ...process.env, PORT: String(port), SCOREBOARD_CONFIG: fileURLToPath(new URL("./fixtures/static-assets-config.json", import.meta.url)) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  });
  await once(server.stdout, "data");

  const visited = new Set();
  async function checkModule(path) {
    if (visited.has(path)) return;
    visited.add(path);
    const response = await fetch(`http://127.0.0.1:${port}${path}`);
    assert.equal(response.status, 200, `${path} must load or the dashboard stays stuck`);
    assert.match(response.headers.get("content-type"), /javascript/);
    const source = await response.text();
    for (const match of source.matchAll(/from\s+["'](\.\/.+?)["']/g)) {
      await checkModule(new URL(match[1], `http://localhost${path}`).pathname);
    }
  }
  await checkModule("/app.js");
  assert.ok(visited.has("/basketball-shot.js"), "the court animation module must be imported and served");
  assert.ok(visited.has("/favorite-upcoming.js"), "the countdown favorites module must be imported and served");
  await checkModule("/games.js");
  await checkModule("/theme.js");
  await checkModule("/settings.js");
  const health = await fetch(`http://127.0.0.1:${port}/api/health`);
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("cache-control"), "no-store");
  assert.deepEqual(await health.json(), { status: "ok" });
  const exitUrl = `http://127.0.0.1:${port}/api/kiosk/exit`;
  assert.equal((await fetch(exitUrl)).status, 405, "GET must never exit the kiosk");
  assert.equal((await fetch(exitUrl, { method: "POST" })).status, 403);
  assert.equal((await fetch(exitUrl, { method: "POST", headers: {
    Origin: "https://example.com", "Content-Type": "application/json",
  }, body: "{}" })).status, 403, "a foreign website cannot close the kiosk");
  const dashboard = await fetch(`http://127.0.0.1:${port}/`);
  for (const match of (await dashboard.text()).matchAll(/<link rel="stylesheet" href="([^"]+)"/g)) {
    const stylesheet = await fetch(`http://127.0.0.1:${port}${match[1]}`);
    assert.equal(stylesheet.status, 200, `${match[1]} must load for readable event layouts`);
    assert.match(stylesheet.headers.get("content-type"), /text\/css/);
  }
  const gamesPage = await fetch(`http://127.0.0.1:${port}/games`);
  assert.equal(gamesPage.status, 200);
  assert.match(await gamesPage.text(), /Back/);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/games?league=mlb`)).status, 400);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/favorite-games?team=nba:lakers`)).status, 400);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/favorite-scores?team=nba:lakers`)).status, 400);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/favorite-scores?${new URLSearchParams(Array(201).fill(["team", "nfl:dal"]))}`)).status, 400);
  const emptyFavorites = await (await fetch(`http://127.0.0.1:${port}/api/favorite-scores`)).json();
  assert.deepEqual(emptyFavorites.games, []);
  assert.equal(emptyFavorites.favoriteCount, 0);
  assert.equal(emptyFavorites.stale, false);
  assert.match(emptyFavorites.week.start, /^\d{8}$/);
  const oldSeason = await fetch(`http://127.0.0.1:${port}/api/games?league=nfl&week=5&season=2025`);
  assert.equal(oldSeason.status, 400);
  assert.match((await oldSeason.json()).error, /current season/);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/game?league=nfl&id=invalid`)).status, 400);
  for (const query of ["league=nfl&division=fbs", "league=college-football&division=other", "league=nba&division=fbs", "league=mens-college-basketball&division=fcs", "league=womens-college-basketball&division=fcs", "division=fcs"]) {
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/teams/search?${query}`)).status, 400);
  }
  const catalogResponse = await fetch(`http://127.0.0.1:${port}/api/teams`);
  assert.equal(catalogResponse.status, 200);
  const catalog = await catalogResponse.json();
  assert.equal(catalog.defaultKey, "nfl:dal");
  assert.deepEqual(catalog.teams.map((team) => team.key), ["nfl:dal", "college-football:251"]);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/scoreboard?team=nfl:unknown`)).status, 400);
  for (const [game, count] of [["nfl", 187], ["college", 215]]) {
    const response = await fetch(`http://127.0.0.1:${port}/api/demo?game=${game}`);
    assert.equal(response.status, 200);
    const frames = await response.json();
    assert.equal(frames.length, count);
    if (game === "college") {
      const incompletion = frames.find((frame) => frame.spotlight.fieldContext.lastPlayId === "401856732698");
      assert.equal(incompletion.spotlight.ball?.label, "MISS 27", "the served replay must not cache an invalid goal-line spot");
      assert.equal(incompletion.spotlight.ball.downDistance, "3rd & 3 at MISS 27");
      assert.equal(incompletion.spotlight.ball.firstDownPercent, 30);
    }
  }
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/demo?game=unknown`)).status, 400);
  const font = await fetch(`http://127.0.0.1:${port}/assets/fonts/Graduate-Regular.ttf`);
  assert.equal(font.status, 200);
  assert.equal(font.headers.get("content-type"), "font/ttf");
  const bytes = new Uint8Array(await font.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 4)], [0, 1, 0, 0], "end-zone font must be a TrueType file");
  assert.equal((await fetch(`http://127.0.0.1:${port}/assets/fonts/esp_bold.ttf`)).status, 404);
});
