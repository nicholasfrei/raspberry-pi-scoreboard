import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { loadConfig } from "./src/config.js";
import { createTeamSelection } from "./src/team-selection.js";
import { createReplayFrames, REPLAY_GAMES } from "./src/replay.js";
import { createGameBrowser, isFootballLeague, isSupportedLeague, isValidGameWeek, isValidGameDate } from "./src/game-browser.js";
import { getFieldConference } from "./src/espn.js";
import { createFavoriteSchedules } from "./src/favorite-schedules.js";
import { createFavoriteScores, isFavoriteScoreKey } from "./src/favorite-scores.js";
import { closeScoreboardKiosk, isLocalKioskRequest } from "./src/kiosk.js";
import { normalizeCountdownDays } from "./public/countdown-settings.js";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PUBLIC_DIR = join(ROOT, "public");
const PORT = Number(process.env.PORT ?? 4173);
const config = await loadConfig(process.env.SCOREBOARD_CONFIG ?? join(ROOT, "config.json"));
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ttf": "font/ttf",
};

const teamSelection = createTeamSelection(config);
const gameBrowser = createGameBrowser({ timeZone: config.timeZone });
const favoriteSchedules = createFavoriteSchedules();
const favoriteScores = createFavoriteScores({ schedule: favoriteSchedules, timeZone: config.timeZone });
const replayCache = new Map();

async function loadReplay(key) {
  if (!replayCache.has(key)) {
    const option = REPLAY_GAMES[key];
    const file = join(ROOT, "test/fixtures/games", option.file);
    replayCache.set(key, readFile(file).then((content) =>
      createReplayFrames(JSON.parse(gunzipSync(content)), option)).catch((error) => {
      replayCache.delete(key);
      throw error;
    }));
  }
  const frames = await replayCache.get(key);
  const fieldConference = ["nfl", "college-football"].includes(REPLAY_GAMES[key].league)
    ? await getFieldConference(frames[0]?.spotlight) : null;
  return frames.map((frame) => ({ ...frame, spotlight: { ...frame.spotlight, fieldConference } }));
}

function sendJson(response, statusCode, value) {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...(statusCode === 503 && value.retryAt > Date.now()
      ? { "retry-after": String(Math.max(1, Math.ceil((value.retryAt - Date.now()) / 1000))) } : {}),
  });
  response.end(JSON.stringify(value));
}

async function serveStatic(pathname, response) {
  const asset = pathname === "/" ? "index.html" : pathname === "/games" ? "games.html" : pathname.slice(1);
  if (!new Set(["team-logos.js", "theme.js", "themes.css", "settings.js", "countdown-settings.js", "games.html", "games.js", "index.html", "app.js", "team-picker.js", "favorite-scheduler.js", "favorite-status.js", "favorite-upcoming.js", "display-size.js", "game-timing.js", "retry-timing.js", "ball-position.js", "field-animation.js", "highlights.js", "basketball-shot.js", "basketball-shot-chart.js", "basketball-status.js", "touchdown-celebrations.js", "touchdown-celebrations.css", "field-branding.js", "logo-contrast.js", "win-chance.js", "possession-branding.js", "scoring-style.js", "leader-layout.js", "team-record.js", "play-trajectory.js", "fbs-yardline-aliases.js", "drive-illustration.js", "drive-summary.js", "styles.css", "assets/arkansas.png", "assets/vanderbilt.png", "assets/cowboys.png", "assets/eagles.png", "assets/fonts/Graduate-Regular.ttf"]).has(asset)) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }

  const filePath = join(PUBLIC_DIR, asset);
  try {
    const content = await readFile(filePath);
    response.writeHead(200, {
      "content-type": MIME_TYPES[extname(filePath)],
      "cache-control": "no-cache",
    });
    response.end(content);
  } catch {
    response.writeHead(404);
    response.end("Asset unavailable");
  }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  const pathname = url.pathname;

  if (pathname === "/api/kiosk/exit") {
    if (request.method !== "POST") {
      response.writeHead(405, { allow: "POST" });
      response.end("Method not allowed");
    } else if (!isLocalKioskRequest(request)) {
      sendJson(response, 403, { error: "Exit app from the Raspberry Pi's local screen." });
    } else {
      try {
        await closeScoreboardKiosk();
        sendJson(response, 200, { status: "closed" });
      } catch (error) {
        sendJson(response, 409, { error: error.message });
      }
    }
    return;
  }

  if (request.method !== "GET") {
    response.writeHead(405, { allow: "GET" });
    response.end("Method not allowed");
    return;
  }

  if (pathname === "/api/health") {
    sendJson(response, 200, { status: "ok" });
    return;
  }

  if (pathname === "/api/teams/search") {
    const league = url.searchParams.get("league") || undefined;
    const division = url.searchParams.get("division") || undefined;
    if ((league && !isSupportedLeague(league))
      || (division && !((league === "college-football" && ["fbs", "fcs"].includes(division))
        || (["mens-college-basketball", "womens-college-basketball"].includes(league) && division === "fbs")))) {
      sendJson(response, 400, { error: "Choose NFL, NCAAF, NBA, NCAAM, or NCAAW with a supported division." });
      return;
    }
    try {
      sendJson(response, 200, { teams: await teamSelection.searchTeams(league, division) });
    } catch {
      sendJson(response, 503, { error: "Team search is unavailable. Please try again." });
    }
    return;
  }

  if (pathname === "/api/teams") {
    sendJson(response, 200, await teamSelection.getCatalog());
    return;
  }

  if (pathname === "/api/games" || pathname === "/api/game") {
    const league = url.searchParams.get("league");
    const id = url.searchParams.get("id");
    const weekParam = url.searchParams.get("week");
    const date = url.searchParams.get("date");
    const week = weekParam === null ? null : Number(weekParam);
    const invalidWeek = pathname === "/api/games" && weekParam !== null && !isValidGameWeek(league, week);
    const invalidDate = pathname === "/api/games" && date !== null && (isFootballLeague(league) || !isValidGameDate(date));
    if (pathname === "/api/games" && url.searchParams.has("season")) {
      sendJson(response, 400, { error: "Only the current season is supported." });
      return;
    }
    if (!isSupportedLeague(league) || invalidWeek || invalidDate
      || (pathname === "/api/game" && !/^\d{1,15}$/.test(id ?? ""))) {
      sendJson(response, 400, { error: "Choose a valid NFL, NCAAF, NBA, NCAAM, or NCAAW game or date." });
      return;
    }
    try {
      sendJson(response, 200, await (pathname === "/api/games" ? gameBrowser.list(league, week, { date })
        : gameBrowser.watch(league, id, { teamKey: url.searchParams.get("team") })));
    } catch (error) {
      sendJson(response, 503, { error: "The game feed is unavailable right now. Please try again.", retryAt: error.retryAt });
    }
    return;
  }

  if (pathname === "/api/favorite-scores") {
    const keys = url.searchParams.getAll("team");
    if (keys.length > 200 || keys.some((key) => !isFavoriteScoreKey(key))) {
      sendJson(response, 400, { error: "Choose valid favorite teams." });
      return;
    }
    try {
      sendJson(response, 200, await favoriteScores(keys));
    } catch {
      sendJson(response, 503, { error: "Favorite scores are unavailable right now." });
    }
    return;
  }

  if (pathname === "/api/favorite-games") {
    const key = url.searchParams.get("team");
    if (!isFavoriteScoreKey(key)) {
      sendJson(response, 400, { error: "Choose a valid NFL, NCAAF, NBA, NCAAM, or NCAAW team." });
      return;
    }
    try {
      sendJson(response, 200, await favoriteSchedules(key));
    } catch {
      sendJson(response, 503, { error: "Favorite game statuses are unavailable right now." });
    }
    return;
  }

  if (pathname === "/api/scoreboard") {
    try {
      const loadScoreboard = await teamSelection.resolve(url.searchParams.get("team") ?? undefined, {
        countdownDays: normalizeCountdownDays(url.searchParams.get("countdownDays")),
      });
      if (!loadScoreboard) {
        sendJson(response, 400, { error: "Choose an NFL, NCAAF, NBA, NCAAM, or NCAAW team." });
        return;
      }
      sendJson(response, 200, await loadScoreboard());
    } catch (error) {
      sendJson(response, 503, {
        error: "The game feed is unavailable right now.",
        detail: error.message,
        retryAt: error.retryAt,
      });
    }
    return;
  }

  if (pathname === "/api/demo") {
    const key = url.searchParams.get("game");
    if (!Object.hasOwn(REPLAY_GAMES, key)) {
      sendJson(response, 400, { error: "Unknown replay game" });
      return;
    }
    try {
      sendJson(response, 200, await loadReplay(key));
    } catch {
      sendJson(response, 503, { error: "Replay game unavailable" });
    }
    return;
  }

  serveStatic(pathname, response);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Football Scoreboard (${config.league}/${config.teamKey}) ready at http://localhost:${PORT}`);
});
