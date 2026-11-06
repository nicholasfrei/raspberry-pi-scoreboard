// Explicit, permission-gated maintenance command. ESPN summaries are written
// only to a caller-selected directory outside this repository; never to fixtures.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { comparePlays } from "../src/play-order.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = "https://site.api.espn.com/apis/site/v2/sports/basketball";
const TARGET_PER_LEAGUE = 50;
export const BASKETBALL_RESEARCH_BATCH_SIZE = 10;
const BATCH_SIZE = BASKETBALL_RESEARCH_BATCH_SIZE;
const SAMPLE_PER_LEAGUE = 5;
const DEFAULT_NBA_RESEARCH_TEAM_ID = "13";
const PREVIOUSLY_OBSERVED = {
  nba: [{ id: "401909936", statusAtObservation: "live", playCount: 160, observedOn: "2026-11-05" }],
  "mens-college-basketball": [{ id: "401906770", statusAtObservation: "completed", playCount: 437,
    observedOn: "2026-11-05", note: "Shape probe; not part of the full-game audit." }],
};
const MIN_REQUEST_INTERVAL_MS = 1_000;
const REQUIRED_COVERAGE = ["fouls", "fieldGoals", "threePointers", "freeThrows", "assists",
  "rebounds", "scoreTransitions", "periodTransitions", "lateCorrectedOrdering"];
let lastRequestAt = 0;

async function pacedFetch(url, options) {
  const wait = Math.max(0, MIN_REQUEST_INTERVAL_MS - (Date.now() - lastRequestAt));
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  lastRequestAt = Date.now();
  return fetch(url, options);
}

function dateValue(value) {
  const date = String(value ?? "").replaceAll("-", "");
  if (!/^\d{8}$/.test(date)) throw new Error("Dates must use YYYYMMDD or YYYY-MM-DD.");
  return date;
}

function usage() {
  return `Usage: node scripts/capture-basketball-research.js --allow-network --start YYYYMMDD --end YYYYMMDD --output /absolute/path/outside/repo [--league nba|mens-college-basketball] [--nba-team-id id] [--nba-season year]\n\nCollects 50 unique game IDs per selected league in five batches of 10, counting\npreviously observed probes without re-fetching them. Men's college games are\ndiscovered from one-day scoreboards capped at 10 events; NBA games are discovered\nfrom a team's season schedule (default team ID 13, Lakers). Summaries are fetched\nand verified in batches of 10; five full games per league are audited. Raw ESPN\nresponses and the manifest are written only outside the repository.`;
}

function argumentsFrom(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--help") return { help: true };
    if (arg === "--allow-network") { result.allowNetwork = true; continue; }
    if (!["--start", "--end", "--output", "--league", "--nba-team-id", "--nba-season"].includes(arg) || !argv[index + 1]) {
      throw new Error(`Unknown or incomplete option: ${arg}`);
    }
    result[arg.slice(2)] = argv[++index];
  }
  if (!result.allowNetwork) throw new Error("Bulk capture requires explicit --allow-network consent.");
  if (!result.start || !result.end || !result.output) throw new Error("--start, --end and --output are required.");
  result.start = dateValue(result.start);
  result.end = dateValue(result.end);
  result.league ??= "both";
  if (!["both", "nba", "mens-college-basketball"].includes(result.league)) {
    throw new Error("--league must be nba, mens-college-basketball, or both.");
  }
  result.nbaTeamId ??= DEFAULT_NBA_RESEARCH_TEAM_ID;
  result.nbaSeason = Number(result.nbaSeason ?? result.end.slice(0, 4));
  if (!/^\d{1,15}$/.test(result.nbaTeamId) || !Number.isInteger(result.nbaSeason)
      || result.nbaSeason < 2000 || result.nbaSeason > 2100) {
    throw new Error("NBA team ID and season must be valid numeric values.");
  }
  if (result.start > result.end) throw new Error("--start must be on or before --end.");
  if (!isAbsolute(result.output)) throw new Error("--output must be an absolute path outside the repository.");
  result.output = resolve(result.output);
  const fromRepo = relative(ROOT, result.output);
  if (fromRepo === "" || (fromRepo !== ".." && !fromRepo.startsWith(`..${sep}`) && !isAbsolute(fromRepo))) {
    throw new Error("Refusing to write ESPN responses inside the repository.");
  }
  return result;
}

function playArray(summary) {
  return Array.isArray(summary?.plays) ? summary.plays
    : Array.isArray(summary?.plays?.items) ? summary.plays.items : [];
}

function matchupName(summary) {
  const competitors = summary?.header?.competitions?.[0]?.competitors ?? [];
  const away = competitors.find((team) => team.homeAway === "away");
  const home = competitors.find((team) => team.homeAway === "home");
  const awayName = away?.team?.displayName ?? away?.team?.name;
  const homeName = home?.team?.displayName ?? home?.team?.name;
  return awayName && homeName ? `${awayName} at ${homeName}` : null;
}

/** Metadata-only, deterministic inspection of one complete basketball summary. */
export function inspectBasketballGame(summary) {
  const plays = playArray(summary);
  const periods = [...new Set(plays.map((play) => Number(play.period?.number)).filter(Number.isFinite))]
    .sort((a, b) => a - b);
  const types = (play) => `${play.type?.text ?? ""} ${play.text ?? ""}`;
  const blockOnly = (play) => /block(?:ed)?\s*shot/i.test(play.type?.text ?? "");
  const counts = {
    fouls: plays.filter((play) => /\bfoul\b/i.test(types(play))).length,
    fieldGoals: plays.filter((play) => !blockOnly(play) && (Number(play.scoreValue) === 2
      || /shot|layup|dunk|jumper|field goal/i.test(play.type?.text ?? ""))).length,
    threePointers: plays.filter((play) => !blockOnly(play) && (Number(play.scoreValue) === 3
      || /3[- ]?(?:pt|point)|three.point/i.test(types(play)))).length,
    freeThrows: plays.filter((play) => /free throw/i.test(types(play))).length,
    assists: plays.filter((play) => /\bassist(?:s|ed)?\b/i.test(types(play))).length,
    rebounds: plays.filter((play) => /\brebound\b/i.test(types(play))).length,
    scoreTransitions: 0,
    periodTransitions: Math.max(0, periods.length - 1),
    lateCorrectedOrdering: 0,
  };
  let previousHome = null;
  let previousAway = null;
  let greatestSequence = -Infinity;
  const sequences = new Set();
  const orderingCases = [];
  const sourceOrderMovedIds = new Set();
  for (const play of plays) {
    const home = Number(play.homeScore);
    const away = Number(play.awayScore);
    if (Number.isFinite(home) && Number.isFinite(away)) {
      if (previousHome !== null && previousAway !== null && (home > previousHome || away > previousAway)) {
        counts.scoreTransitions++;
      }
      previousHome = home;
      previousAway = away;
    }
    const sequence = Number(play.sequenceNumber);
    if (Number.isSafeInteger(sequence)) {
      if (sequence < greatestSequence || sequences.has(sequence)) orderingCases.push(String(play.id ?? ""));
      greatestSequence = Math.max(greatestSequence, sequence);
      sequences.add(sequence);
    }
    if (/\b(?:corrected|reversed|overturned|reviewed)\b/i.test(play.text ?? "")) {
      orderingCases.push(String(play.id ?? ""));
    }
  }
  const sorted = [...plays].sort(comparePlays);
  const rawIds = plays.map((play) => String(play.id ?? ""));
  const sortedIds = sorted.map((play) => String(play.id ?? ""));
  for (let index = 0; index < rawIds.length; index++) {
    if (rawIds[index] !== sortedIds[index]) sourceOrderMovedIds.add(rawIds[index]);
  }
  counts.lateCorrectedOrdering = new Set(orderingCases.filter(Boolean)).size;
  return {
    gameId: String(summary.header?.id ?? ""),
    playCount: plays.length,
    periods,
    counts,
    orderingCasePlayIds: [...new Set(orderingCases.filter(Boolean))].slice(0, 20),
    sourceOrderDifferences: { movedPlayCount: sourceOrderMovedIds.size,
      firstMovedPlayIds: [...sourceOrderMovedIds].slice(0, 20) },
    coverage: Object.fromEntries(REQUIRED_COVERAGE.map((category) => [category, counts[category] > 0])),
  };
}

async function getJson(url) {
  const response = await pacedFetch(url, { headers: { "user-agent": "ScoreboardResearch/1.0 (manual audit)" },
    signal: AbortSignal.timeout(30_000) });
  if (!response.ok) {
    const suffix = response.status === 403 || response.status === 429
      ? "; ESPN access/rate limit blocked collection; stop and retry only with authorization"
      : "";
    throw new Error(`${url}: HTTP ${response.status}${suffix}`);
  }
  return { json: await response.json(), raw: null };
}

function* daysInRange(start, end) {
  const day = new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(4, 6)) - 1, Number(start.slice(6, 8))));
  const last = `${end.slice(0, 4)}-${end.slice(4, 6)}-${end.slice(6, 8)}`;
  while (day.toISOString().slice(0, 10) <= last) {
    yield day.toISOString().slice(0, 10).replaceAll("-", "");
    day.setUTCDate(day.getUTCDate() + 1);
  }
}

export function basketballScoreboardBatchUrls(league, start, end) {
  return [...daysInRange(dateValue(start), dateValue(end))].map((day) =>
    `${BASE}/${league}/scoreboard?${new URLSearchParams({ dates: day, limit: String(BATCH_SIZE) })}`);
}

export function basketballTeamScheduleUrl(teamId, season) {
  if (!/^\d{1,15}$/.test(String(teamId)) || !Number.isInteger(Number(season))
      || Number(season) < 2000 || Number(season) > 2100) {
    throw new Error("NBA schedule lookup requires a numeric team ID and season.");
  }
  return `${BASE}/nba/teams/${teamId}/schedule?season=${Number(season)}`;
}

async function loadPreviousResearch(output) {
  try {
    return JSON.parse(await readFile(resolve(output, "basketball-research-manifest.json"), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function previousLeagueState(output, league, report) {
  const entry = report?.captured?.find((row) => row.league === league);
  if (!entry) return {
    league, scoreboardEventCount: 0, teamScheduleEventCount: 0, completedCandidates: 0,
    captured: [], errors: [], batches: [],
    previouslyObserved: PREVIOUSLY_OBSERVED[league] ?? [],
  };
  const captured = [];
  const errors = [...(entry.errors ?? [])];
  for (const game of entry.games ?? []) {
    try {
      const file = resolve(output, game.file);
      const relativeFile = relative(resolve(output), file);
      if (relativeFile === ".." || relativeFile.startsWith(`..${sep}`) || isAbsolute(relativeFile)) {
        throw new Error("manifest game path escapes the output directory");
      }
      const raw = await readFile(file);
      if (createHash("sha256").update(raw).digest("hex") !== game.sha256) throw new Error("SHA-256 mismatch");
      const summary = JSON.parse(raw.toString("utf8"));
      if (String(summary.header?.id) !== String(game.id)) throw new Error("summary ID mismatch");
      const competition = summary.header?.competitions?.[0];
      const status = competition?.status?.type;
      const plays = playArray(summary);
      const periods = [...new Set(plays.map((play) => Number(play.period?.number)).filter(Number.isFinite))];
      const completed = Boolean(status?.completed || status?.state === "post");
      const fullPlayByPlayVerified = completed && plays.length >= 80 && periods.length >= 2
        && (competition?.competitors?.length ?? 0) >= 2;
      if (!fullPlayByPlayVerified) throw new Error("summary no longer validates as completed full play-by-play");
      captured.push({ ...game, name: game.name ?? matchupName(summary),
        status: status?.detail ?? status?.description ?? status?.state ?? null,
        completed, playByPlaySource: competition.playByPlaySource ?? null, fullPlayByPlayVerified });
    } catch (error) {
      errors.push({ id: String(game.id ?? ""), file: game.file, error: `prior capture is unavailable: ${error.message}` });
    }
  }
  return {
    league,
    scoreboardEventCount: Number(entry.scoreboardEventCount) || 0,
    teamScheduleEventCount: Number(entry.teamScheduleEventCount) || 0,
    completedCandidates: Number(entry.completedCandidates) || 0,
    captured,
    errors,
    batches: Array.isArray(entry.batches) ? entry.batches : [],
    previouslyObserved: Array.isArray(entry.previouslyObserved)
      ? entry.previouslyObserved : PREVIOUSLY_OBSERVED[league] ?? [],
  };
}

function completedEvents(events, seen) {
  return events.filter((event) => {
    const id = String(event.id ?? "");
    const status = event.competitions?.[0]?.status?.type;
    if (!/^\d{1,15}$/.test(id) || seen.has(id) || !(status?.completed || status?.state === "post")) return false;
    seen.add(id);
    return true;
  }).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)));
}

export function completedNbaScheduleEvents(payload, teamId, seen = new Set()) {
  if (!/^\d{1,15}$/.test(String(teamId)) || String(payload?.team?.id ?? "") !== String(teamId)) {
    throw new Error("NBA schedule response did not match the requested team.");
  }
  if (!Array.isArray(payload?.events)) throw new Error("NBA schedule response omitted events.");
  return completedEvents(payload.events, seen);
}

async function captureSummary(league, event, args) {
  const id = String(event.id);
  const source = `${BASE}/${league}/summary?event=${id}`;
  const response = await pacedFetch(source, { headers: { "user-agent": "ScoreboardResearch/1.0 (manual audit)" },
    signal: AbortSignal.timeout(30_000) });
  if (!response.ok) {
    const limited = response.status === 403 || response.status === 429;
    throw new Error(`HTTP ${response.status}${limited ? " (ESPN access/rate limit; stop capture)" : ""}`);
  }
  const raw = Buffer.from(await response.arrayBuffer());
  const summary = JSON.parse(raw.toString("utf8"));
  const plays = playArray(summary);
  const competition = summary.header?.competitions?.[0];
  const periods = [...new Set(plays.map((play) => Number(play.period?.number)).filter(Number.isFinite))];
  const participants = competition?.competitors ?? [];
  if (String(summary.header?.id) !== id || !(competition?.status?.type?.completed || competition?.status?.type?.state === "post")
      || plays.length < 80 || periods.length < 2 || participants.length < 2) {
    throw new Error(`expected completed summary with full play-by-play; got ${plays.length} plays and ${periods.length} periods`);
  }
  const sha256 = createHash("sha256").update(raw).digest("hex");
  const file = `${league}/${id}.json`;
  await mkdir(resolve(args.output, league), { recursive: true });
  await writeFile(resolve(args.output, file), raw);
  console.log(`${league} ${id}: saved ${plays.length} plays`);
  return { id, league, file, source, capturedAt: new Date().toISOString(), sha256,
    status: competition.status?.type?.detail ?? competition.status?.type?.description ?? "Final",
    completed: true, playByPlaySource: competition.playByPlaySource ?? null, fullPlayByPlayVerified: true,
    date: competition.date ?? event.date, playCount: plays.length, periods: periods.sort((a, b) => a - b),
    name: event.name ?? matchupName(summary) };
}

async function captureLeague(league, args, saveProgress, prior) {
  const observedProbeIds = prior.previouslyObserved.map(({ id }) => String(id));
  const result = { ...prior, league, previouslyObserved: [...prior.previouslyObserved] };
  const capturedIds = new Set(result.captured.map(({ id }) => String(id)));
  for (const probe of [...result.previouslyObserved]) {
    const id = String(probe.id);
    if (capturedIds.has(id)) continue;
    try {
      const entry = await captureSummary(league, { id, name: probe.name ?? null, date: probe.observedOn }, args);
      result.captured.push(entry);
      capturedIds.add(id);
      result.previouslyObserved = result.previouslyObserved.filter((item) => String(item.id) !== id);
      const batch = result.batches.find((item) => item.priorProbeIds?.map(String).includes(id));
      if (batch) {
        if (!batch.candidateIds.map(String).includes(id)) batch.candidateIds.push(id);
        if (!batch.uniqueIds.map(String).includes(id)) batch.uniqueIds.push(id);
        if (!batch.capturedIds.map(String).includes(id)) batch.capturedIds.push(id);
        batch.verified = batch.capturedIds.length === batch.candidateIds.length;
      }
      await saveProgress(result);
    } catch (error) {
      result.errors.push({ id, source: `${BASE}/${league}/summary?event=${id}`,
        error: `Previously observed probe was not saved: ${error.message}` });
      console.error(`${league} ${id}: previously observed probe was not saved: ${error.message}`);
      if (/HTTP (?:403|429)/.test(error.message)) break;
    }
  }
  const previouslyObserved = result.previouslyObserved;
  const targetNewCaptures = Math.max(0, TARGET_PER_LEAGUE - previouslyObserved.length);
  const seen = new Set([
    ...previouslyObserved.map(({ id }) => String(id)),
    ...result.captured.map(({ id }) => String(id)),
    ...result.batches.flatMap(({ candidateIds = [] }) => candidateIds.map(String)),
  ]);
  let pending = [];
  let batchBlocked = false;

  const captureBatch = async () => {
    if (!pending.length || batchBlocked) return;
    const previousBatch = result.batches.at(-1);
    const reuseBatch = previousBatch && previousBatch.uniqueIds?.length < BATCH_SIZE;
    const number = reuseBatch ? previousBatch.number : result.batches.length + 1;
    const priorProbeIds = !reuseBatch && number === 1 ? observedProbeIds : [];
    const occupied = reuseBatch ? previousBatch.uniqueIds.length : priorProbeIds.length;
    const count = Math.min(BATCH_SIZE - occupied, targetNewCaptures - result.captured.length);
    const events = pending.splice(0, count);
    const capturedProbeIds = priorProbeIds.filter((id) => capturedIds.has(String(id)));
    const candidateIds = events.map(({ id }) => String(id));
    const batch = reuseBatch ? previousBatch : { number, priorProbeIds,
      candidateIds: [...capturedProbeIds], uniqueIds: [...priorProbeIds],
      capturedIds: [...capturedProbeIds], verified: false };
    batch.candidateIds.push(...candidateIds);
    batch.uniqueIds.push(...candidateIds);
    batch.verified = false;
    for (const event of events) {
      const id = String(event.id);
      const source = `${BASE}/${league}/summary?event=${id}`;
      try {
        const entry = await captureSummary(league, event, args);
        result.captured.push(entry);
        batch.capturedIds.push(id);
      } catch (error) {
        result.errors.push({ id, source, error: error.message });
        console.error(`${league} ${id}: ${error.message}`);
        if (/HTTP (?:403|429)/.test(error.message)) { batchBlocked = true; break; }
      }
    }
    batch.verified = batch.capturedIds.length === batch.candidateIds.length;
    if (!reuseBatch) result.batches.push(batch);
    console.log(`${league} batch ${batch.number}: ${batch.uniqueIds.length}/${BATCH_SIZE} unique IDs; ${batch.capturedIds.length}/${batch.candidateIds.length} summaries verified`);
    await saveProgress(result);
  };

  const sources = league === "nba"
    ? [basketballTeamScheduleUrl(args.nbaTeamId, args.nbaSeason)]
    : basketballScoreboardBatchUrls(league, args.start, args.end);
  for (const source of sources) {
    if (batchBlocked || result.captured.length >= targetNewCaptures) break;
    try {
      const { json: schedule } = await getJson(source);
      if (league === "nba") result.teamScheduleEventCount += schedule.events?.length ?? 0;
      else result.scoreboardEventCount += schedule.events?.length ?? 0;
      const additions = league === "nba"
        ? completedNbaScheduleEvents(schedule, args.nbaTeamId, seen)
        : Array.isArray(schedule.events) ? completedEvents(schedule.events, seen)
          : (() => { throw new Error(`${league} scoreboard response omitted events.`); })();
      result.completedCandidates += additions.length;
      pending.push(...additions);
      while (result.captured.length < targetNewCaptures && !batchBlocked) {
        const lastBatch = result.batches.at(-1);
        const batchCapacity = lastBatch?.uniqueIds?.length < BATCH_SIZE
          ? BATCH_SIZE - lastBatch.uniqueIds.length
          : BATCH_SIZE - (result.batches.length === 0 ? previouslyObserved.length : 0);
        if (pending.length < batchCapacity) break;
        await captureBatch();
      }
    } catch (error) {
      result.errors.push({ source, error: error.message });
      console.error(`${league} scoreboard ${source}: ${error.message}`);
      if (/HTTP (?:403|429)/.test(error.message)) batchBlocked = true;
    }
  }
  if (!batchBlocked && result.captured.length < targetNewCaptures) await captureBatch();
  return result;
}

async function chooseAuditSample(league, games, output) {
  const candidates = await Promise.all(games.map(async (entry) => {
    const summary = JSON.parse(await readFile(resolve(output, entry.file), "utf8"));
    return { entry, inspection: inspectBasketballGame(summary) };
  }));
  const chosen = [];
  const remaining = [...candidates];
  const covered = new Set();
  while (chosen.length < SAMPLE_PER_LEAGUE && remaining.length) {
    remaining.sort((a, b) => {
      const score = (candidate) => REQUIRED_COVERAGE.reduce((total, category) =>
        total + (!covered.has(category) && candidate.inspection.coverage[category] ? 1 : 0), 0);
      return score(b) - score(a) || a.entry.date.localeCompare(b.entry.date) || a.entry.id.localeCompare(b.entry.id);
    });
    const [next] = remaining.splice(0, 1);
    chosen.push({ league, source: next.entry.source, status: next.entry.status ?? "Final",
      fullPlayByPlayInspected: true, ...next.inspection });
    for (const category of REQUIRED_COVERAGE) if (next.inspection.coverage[category]) covered.add(category);
  }
  return chosen;
}

export async function runBasketballResearch(args) {
  const previousReport = await loadPreviousResearch(args.output);
  const previousWindows = previousReport?.requested?.collectionDateWindows
    ?? (previousReport?.requested?.start && previousReport?.requested?.end
      ? [{ start: previousReport.requested.start, end: previousReport.requested.end }] : []);
  const collectionDateWindows = [...previousWindows];
  const selectedLeagues = args.league && args.league !== "both" ? [args.league] : ["nba", "mens-college-basketball"];
  if (selectedLeagues.includes("mens-college-basketball")
      && !collectionDateWindows.some((window) => window.start === args.start && window.end === args.end)) {
    collectionDateWindows.push({ start: args.start, end: args.end });
  }
  args.collectionDateWindows = collectionDateWindows;
  args.nbaSchedule = selectedLeagues.includes("nba")
    ? { teamId: args.nbaTeamId ?? DEFAULT_NBA_RESEARCH_TEAM_ID, season: args.nbaSeason ?? Number(args.end.slice(0, 4)) }
    : previousReport?.requested?.nbaSchedule ?? null;
  const leagues = [];
  const reportLeagues = [...new Set([...(previousReport?.captured ?? []).map(({ league }) => league), ...selectedLeagues])];
  for (const league of reportLeagues) {
    const result = await previousLeagueState(args.output, league, previousReport);
    leagues.push(result);
    if (!selectedLeagues.includes(league)) continue;
    try {
      Object.assign(result, await captureLeague(league, args, async (progress) => {
        Object.assign(result, progress);
        await writeResearchManifest(args, leagues);
      }, result));
    } catch (error) {
      result.errors.push({ error: error.message });
    }
    if (result.errors.some(({ error = "" }) => /HTTP (?:403|429)/.test(error))) break;
  }
  const audit = (await Promise.all(leagues.map(({ league, captured }) => chooseAuditSample(league, captured, args.output)))).flat();
  const coverage = Object.fromEntries(REQUIRED_COVERAGE.map((category) => [category,
    audit.reduce((total, game) => total + game.counts[category], 0)]));
  const report = await writeResearchManifest(args, leagues, audit, coverage);
  const count = leagues.reduce((total, result) => total + result.captured.length + result.previouslyObserved.length, 0);
  const requested = leagues.length * TARGET_PER_LEAGUE;
  const requestedInspections = leagues.length * SAMPLE_PER_LEAGUE;
  console.log(`Observed ${count}/${requested} unique game feeds; inspected ${audit.length}/${requestedInspections} captured complete games.`);
  console.log(`Audit manifest: ${resolve(args.output, "basketball-research-manifest.json")}`);
  const allTargetsMet = leagues.every((entry) => entry.captured.length + entry.previouslyObserved.length === TARGET_PER_LEAGUE);
  if (count !== requested || !allTargetsMet || audit.length !== requestedInspections || report.missingCoverage.length) {
    throw new Error(`Research incomplete: ${report.missingCoverage.length ? `missing ${report.missingCoverage.join(", ")}` : `${count}/${requested} unique feeds and ${audit.length}/${requestedInspections} inspections`}. See the external manifest.`);
  }
  return report;
}

async function writeResearchManifest(args, leagues, audit = [], coverage = null) {
  const actualCoverage = coverage ?? Object.fromEntries(REQUIRED_COVERAGE.map((category) => [category,
    audit.reduce((total, game) => total + game.counts[category], 0)]));
  const report = {
    requested: { leagues: leagues.map(({ league }) => league), perLeague: TARGET_PER_LEAGUE, batchSize: BATCH_SIZE,
      batchesPerLeague: Math.ceil(TARGET_PER_LEAGUE / BATCH_SIZE), total: TARGET_PER_LEAGUE * leagues.length,
      inspectedFullGames: SAMPLE_PER_LEAGUE * leagues.length, start: args.start, end: args.end,
      collectionDateWindows: args.collectionDateWindows ?? [{ start: args.start, end: args.end }],
      nbaSchedule: args.nbaSchedule ?? null },
    captured: leagues.map(({ league, captured = [], completedCandidates = 0, scoreboardEventCount = 0,
      teamScheduleEventCount = 0, errors = [], batches = [], previouslyObserved = [] }) => ({
      league, scoreboardEventCount, teamScheduleEventCount, completedCandidates, downloadedSummaryCount: captured.length,
      gameCount: captured.length + previouslyObserved.length,
      shortfall: Math.max(0, TARGET_PER_LEAGUE - captured.length - previouslyObserved.length),
      previouslyObserved, games: captured, errors, batches,
    })),
    inspectedGames: audit,
    coverage: actualCoverage,
    missingCoverage: REQUIRED_COVERAGE.filter((category) => actualCoverage[category] === 0),
    access: "ESPN's unofficial public feeds; retain raw files externally and only where use is authorized.",
  };
  await mkdir(args.output, { recursive: true });
  await writeFile(resolve(args.output, "basketball-research-manifest.json"), `${JSON.stringify(report, null, 2)}\n`);
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = argumentsFrom(process.argv.slice(2));
    if (args.help) console.log(usage());
    else await runBasketballResearch(args);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
