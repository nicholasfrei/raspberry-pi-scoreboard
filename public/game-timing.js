import { retryDelay, RETRY_MAX_MS } from "./retry-timing.js";
import { getCountdownDays, normalizeCountdownDays } from "./countdown-settings.js";

export const COUNTDOWN_WINDOW_MS = 24 * 60 * 60 * 1000;
export const PREGAME_WINDOW_MS = 5 * 60 * 1000;
export const NORMAL_POLL_MS = 5 * 60_000;
export const LIVE_POLL_MS = 10_000;
// Expire slightly before the browser's next poll to tolerate network/timer jitter.
export const LIVE_CACHE_MS = LIVE_POLL_MS - 1_000;

function kickoffTime(game) {
  return game && !game.timeTbd && game.kickoffAt ? Date.parse(game.kickoffAt) : NaN;
}

/** Keep zero on screen until the provider confirms kickoff; never invent live state. */
export function kickoffCountdown(game, now = Date.now(), countdownDays = getCountdownDays()) {
  if (game?.state !== "scheduled") return null;
  const remaining = kickoffTime(game) - Number(now);
  if (!Number.isFinite(remaining) || remaining > normalizeCountdownDays(countdownDays) * COUNTDOWN_WINDOW_MS) return null;
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, "0")).join(":");
}

/** ESPN supplies the end-of-half play timestamp, not a break clock. */
export function halftimeCountdown(game, now = Date.now()) {
  if (game?.state !== "live" || game.period !== 2 || !/halftime|end (?:of )?(?:quarter )?2|end of (?:the )?(?:2nd|second) quarter|end of half/i.test(game.status ?? "")) return null;
  const duration = game.league === "nfl" ? 13 : game.league === "college-football" ? 20 : null;
  if (duration === null || !game.halftimeStartedAt) return null;
  const start = Date.parse(game.halftimeStartedAt);
  if (!Number.isFinite(start) || start > Number(now) + 60_000) return null;
  const seconds = Math.max(0, Math.ceil((start + duration * 60_000 - Number(now)) / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function needsRapidRefresh(payload, now = Date.now()) {
  return [payload?.spotlight, payload?.nextGame].some((game) => game && (
    game.state === "live"
    || (game.state === "unknown" && /delay|suspend/i.test(game.status ?? ""))
    || (game.state === "scheduled" && kickoffTime(game) - Number(now) <= PREGAME_WINDOW_MS)
  ));
}

/** Wake at the countdown/pregame boundary, even if the last result is still featured. */
export function nextRefreshDelay(payload, now = Date.now()) {
  let delay = needsRapidRefresh(payload, now) ? LIVE_POLL_MS : NORMAL_POLL_MS;
  const countdownWindow = normalizeCountdownDays(payload?.countdownDays ?? getCountdownDays()) * COUNTDOWN_WINDOW_MS;
  for (const game of [payload?.spotlight, payload?.nextGame, ...(payload?.favoriteGames ?? [])]) {
    if (game?.state !== "scheduled") continue;
    const windows = game === payload?.spotlight || game === payload?.nextGame
      ? [countdownWindow, PREGAME_WINDOW_MS] : [countdownWindow];
    for (const window of windows) {
      const untilBoundary = kickoffTime(game) - Number(now) - window;
      if (untilBoundary > 0) delay = Math.min(delay, untilBoundary);
    }
  }
  return delay;
}

/** Healthy polls are start-to-start; failures use their own capped recovery cadence. */
export function createRefreshLoop({ refresh, getPayload, now = Date.now, random = Math.random, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let timer;
  let running = false;
  let pending = null;
  let failures = 0;
  function refreshNow() {
    if (pending) return pending;
    clearTimer(timer);
    const startedAt = now();
    let succeeded = true;
    let retryAt = 0;
    pending = Promise.resolve().then(refresh).then((outcome) => {
      succeeded = outcome?.ok !== false && !outcome?.stale;
      retryAt = Number(outcome?.retryAt) || 0;
      return outcome;
    }, (error) => {
      succeeded = false;
      retryAt = Number(error.retryAt) || 0;
      throw error;
    }).finally(() => {
      pending = null;
      failures = succeeded ? 0 : failures + 1;
      const delay = succeeded ? nextRefreshDelay(getPayload(), startedAt) - (now() - startedAt)
        : Math.min(RETRY_MAX_MS, Math.max(retryDelay(failures, random), retryAt - now()));
      // Never continuously retry just because a request outlasted its interval.
      if (running) timer = setTimer(refreshNow, Math.max(1_000, delay));
    });
    return pending;
  }
  return {
    start() { running = true; return refreshNow(); },
    refreshNow,
    stop() { running = false; clearTimer(timer); },
  };
}
