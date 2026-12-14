// Explicit maintenance command, never run by npm test. Append complete ESPN
// summaries by league:ID without replacing the existing historical snapshots.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const basketballLeagues = ["nba", "mens-college-basketball", "womens-college-basketball"];

export function fixtureMetadata(summary, league, id) {
  const basketball = basketballLeagues.includes(league);
  const competition = summary.header?.competitions?.[0];
  const drives = [...(summary.drives?.previous ?? []), summary.drives?.current].filter(Boolean);
  const sourcePlays = basketball
    ? (Array.isArray(summary.plays) ? summary.plays : summary.plays?.items ?? [])
    : drives.flatMap((drive) => drive.plays ?? []);
  const plays = [...new Map(sourcePlays.map((play) => [play.id, play])).values()];
  const home = competition?.competitors?.find((team) => team.homeAway === "home");
  const away = competition?.competitors?.find((team) => team.homeAway === "away");
  const gameUrl = summary.header?.links?.find((link) => link.rel?.includes("summary"))?.href;
  const requiredPeriods = league === "mens-college-basketball" ? [1, 2] : [1, 2, 3, 4];
  const validScore = (score) => score != null && String(score).trim() !== ""
    && Number.isInteger(Number(score)) && Number(score) >= 0;
  if (String(summary.header?.id) !== id || !competition?.status?.type?.completed
      || competition.playByPlaySource !== "full" || plays.length < (basketball ? 200 : 100)
      || !requiredPeriods.every((period) => plays.some((play) => play.period?.number === period))
      || !home?.team?.id || !away?.team?.id || home.team.id === away.team.id
      || !validScore(home.score) || !validScore(away.score) || !summary.boxscore || !summary.gameInfo
      || !gameUrl || !Number.isFinite(Date.parse(competition.date))
      || (!basketball && !summary.scoringPlays?.length)) {
    throw new Error(`${id}: expected a completed game with full play-by-play, teams, scores and box score`);
  }
  if (basketball) {
    const lastPeriod = Math.max(...plays.map((play) => play.period?.number ?? 0));
    const end = plays.find((play) => /end (?:of )?game/i.test(`${play.type?.text} ${play.text}`)
      && Number(play.homeScore) === Number(home.score) && Number(play.awayScore) === Number(away.score)
      && play.period?.number === lastPeriod);
    if (summary.header?.league?.slug !== league || sourcePlays.length !== plays.length || !end
        || !plays.every((play) => play.id && play.text && play.type?.text && play.clock?.displayValue
          && Number.isInteger(play.period?.number) && play.period.number > 0
          && validScore(play.homeScore) && validScore(play.awayScore))
        || !plays.some((play) => play.scoringPlay && play.participants?.some((entry) => entry.athlete?.id))) {
      throw new Error(`${id}: expected identifiable basketball plays and an end-game marker matching final scores`);
    }
  }
  return {
    id, league, file: `${league}/${id}.json.gz`, name: `${away.team.displayName} at ${home.team.displayName}`,
    gameUrl, kickoffAt: competition.date, homeTeamId: home.team.id, awayTeamId: away.team.id,
    homeScore: Number(home.score), awayScore: Number(away.score), playCount: plays.length, driveCount: drives.length,
    periods: [...new Set(plays.map((play) => play.period?.number))].sort((a, b) => a - b),
    playTypes: [...new Set(plays.map((play) => play.type?.text).filter(Boolean))].sort(),
  };
}

async function main() {
  const root = new URL("../test/fixtures/games/", import.meta.url);
  const existing = JSON.parse(await readFile(new URL("manifest.json", root), "utf8"));
  const args = process.argv.slice(2);
  const refresh = args.length === 1 && args[0] === "--refresh-all";
  if (!args.length) throw new Error("Specify nfl:ID, college-football:ID, nba:ID, mens-college-basketball:ID or womens-college-basketball:ID (or --refresh-all)");
  const requested = refresh ? existing.map(({ league, id }) => `${league}:${id}`) : args;
  const seen = new Set();
  const pending = [];

  // Check the entire request before any network access or writes.
  for (const value of requested) {
    const match = /^(nfl|college-football|nba|mens-college-basketball|womens-college-basketball):(\d+)$/.exec(value);
    if (!match) throw new Error(`Invalid fixture: ${value}`);
    const [, league, id] = match;
    if (seen.has(value) || (!refresh && existing.some((entry) => entry.league === league && entry.id === id))) {
      throw new Error(`Duplicate fixture: ${value}`);
    }
    seen.add(value);
  }
  for (const [index, value] of requested.entries()) {
    const [league, id] = value.split(":");
    const sport = basketballLeagues.includes(league) ? "basketball" : "football";
    if (index > 0 && sport === "basketball") await delay(1_000);
    const source = `https://site.api.espn.com/apis/site/v2/sports/${sport}/${league}/summary?event=${id}`;
    const response = await fetch(source, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`${source}: HTTP ${response.status}`);
    const raw = Buffer.from(await response.arrayBuffer());
    // Article redirects can include recipient data, even in a public game feed.
    if (raw.includes("safelinks.protection.outlook.com")) {
      throw new Error(`${id}: review article redirects before saving this fixture`);
    }
    const summary = JSON.parse(raw);
    const entry = {
      ...fixtureMetadata(summary, league, id), source,
      capturedAt: new Date().toISOString(), sha256: createHash("sha256").update(raw).digest("hex"),
    };
    pending.push({ entry, raw });
    console.log(`${league} ${id}: ${entry.name}, ${entry.playCount} plays, ${raw.length} bytes uncompressed`);
  }
  for (const { entry, raw } of pending) {
    await mkdir(new URL(`${entry.league}/`, root), { recursive: true });
    await writeFile(new URL(entry.file, root), gzipSync(raw, { level: 9 }), { flag: refresh ? "w" : "wx" });
  }
  const manifest = refresh ? pending.map(({ entry }) => entry) : [...existing, ...pending.map(({ entry }) => entry)];
  await writeFile(new URL("manifest.json", root), `${JSON.stringify(manifest, null, 2)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
