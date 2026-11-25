import { ballPositionFallback } from "./ball-position.js";

const SCORING_CATEGORIES = ["field-goal", "three-pointer", "dunk", "free-throw"];
const MIN_RUN_POINTS = 6;

function clockSeconds(clock) {
  const match = /^(?:(\d{1,2}):)?([0-5]?\d)(?:\.\d+)?$/.exec(clock ?? "");
  return match ? Number(match[1] ?? 0) * 60 + Number(match[2]) : null;
}

function score(value) {
  return Number.isInteger(value) && value >= 0 ? value : null;
}

function latestAction(game) {
  return game.plays?.findLast((play) => !/substitution|sub(?:s)? (?:in|out)|enters the game|leaves the game/i.test(`${play.type ?? ""} ${play.text ?? ""}`));
}

function periodBreak(game) {
  const latest = latestAction(game);
  const status = game.status ?? "";
  if (/halftime|half time/i.test(status)) return "HALFTIME";
  const ended = /\bend (?:of )?/i.test(status)
    || latest && latest.period === game.period
      && (game.clock == null || clockSeconds(game.clock) === 0)
      && /end\s*(?:of\s*)?(?:period|half|quarter|game)/i.test(`${latest.type ?? ""} ${latest.text ?? ""}`);
  if (!ended) return null;
  const halves = game.league === "mens-college-basketball";
  const regulation = halves ? 2 : 4;
  if (game.period === regulation / 2) return "HALFTIME";
  if (!Number.isInteger(game.period) || game.period < 1) return "PERIOD BREAK";
  if (game.period > regulation) {
    const overtime = game.period - regulation;
    return `END OF ${overtime === 1 ? "OT" : `${overtime}OT`}`;
  }
  return `END OF ${["", "1ST", "2ND", "3RD", "4TH"][game.period]} ${halves ? "HALF" : "QUARTER"}`;
}

function timeoutStatus(game, teams) {
  // Substitutions at the stopped clock do not end a timeout; any actual play
  // or an advancing scoreboard clock does. Never infer the calling team.
  const latest = latestAction(game);
  const context = game.fieldContext;
  const type = latest ? `${latest.type ?? ""} ${latest.text ?? ""}` : context?.lastPlayType ?? "";
  const period = latest ? latest.period : context?.lastPlayPeriod;
  const clock = latest ? latest.clock : context?.lastPlayClock;
  const timeout = latest?.eventCategory === "timeout"
    || /time[\s-]?out/i.test(type) && !/coach['’]?s challenge/i.test(type);
  const current = (period == null || period === game.period)
    && (game.clock == null || clockSeconds(clock) === clockSeconds(game.clock));
  if (!(timeout && current) && !/time[\s-]?out/i.test(game.status ?? "")) return null;
  const description = timeout && current ? type : game.status;
  if (/official|\btv\b|\bmedia\b/i.test(description)) return "OFFICIAL TV TIMEOUT";
  const team = timeout && current ? teams.find((team) => team.id === latest?.teamId) : null;
  return team ? `${team.abbreviation} TIMEOUT` : "TIMEOUT";
}

function scoringRun(game, home, away) {
  let previous = null;
  let previousScoreClock = null;
  let run = null;
  for (const play of game.plays ?? []) {
    if (play.period !== game.period) continue;
    const snapshot = { home: score(play.homeScore), away: score(play.awayScore), clock: clockSeconds(play.clock) };
    if (snapshot.home === null || snapshot.away === null) {
      previous = null;
      run = null;
      previousScoreClock = null;
      continue;
    }
    if (previous) {
      const homeDelta = snapshot.home - previous.home;
      const awayDelta = snapshot.away - previous.away;
      if (homeDelta !== 0 || awayDelta !== 0) {
        const points = homeDelta > 0 && awayDelta === 0 ? homeDelta
          : awayDelta > 0 && homeDelta === 0 ? awayDelta : null;
        const team = homeDelta > 0 ? home : away;
        // Missing plays, corrections and score changes on non-shot events are
        // not proof of a run. A partial feed's first score is only a baseline.
        if (points >= 1 && points <= 3 && SCORING_CATEGORIES.includes(play.eventCategory)
            && !/\bmiss(?:ed|es)?\b|\bblock(?:ed|s)?\b/i.test(play.text ?? "")
            && (play.scoreValue == null || play.scoreValue === points)) {
          run = run?.team.id === team.id ? { ...run, points: run.points + points }
            : { team, points, startClock: previousScoreClock };
        } else run = null;
        previousScoreClock = snapshot.clock;
      }
    } else previousScoreClock = snapshot.clock;
    previous = snapshot;
  }
  // The scoreboard can advance before play-by-play. Do not label an old run
  // as current if its final score snapshot no longer matches the header.
  if (!run || run.points < MIN_RUN_POINTS || previous.home !== home.score || previous.away !== away.score) return null;
  const currentClock = clockSeconds(game.clock);
  const elapsed = currentClock !== null && run.startClock !== null ? run.startClock - currentClock : null;
  const duration = elapsed !== null && elapsed >= 0
    ? ` · LAST ${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}` : "";
  return `${run.team.abbreviation} ${run.points}–0 RUN${duration}`;
}

/** One stable line from the current normalized snapshot; no timers or history
 * that could leak across favorites, refresh corrections, or replay seeks. */
export function basketballStatus(game) {
  if (["scheduled", "final"].includes(game.state)) return ballPositionFallback(game);
  if (game.state !== "live") return "Basketball court · play-by-play below";
  const home = game.homeAway === "home" ? game.selectedTeam : game.opponent;
  const away = game.homeAway === "home" ? game.opponent : game.selectedTeam;
  const pause = periodBreak(game) ?? timeoutStatus(game, [home, away]);
  if (pause) return pause;
  const run = scoringRun(game, home, away);
  if (run) return run;
  if (score(home.score) === null || score(away.score) === null) return "LIVE · AWAITING SCORE";
  const margin = Math.abs(home.score - away.score);
  if (margin === 0) return "TIE GAME";
  return `${(home.score > away.score ? home : away).abbreviation} LEADS BY ${margin}`;
}
