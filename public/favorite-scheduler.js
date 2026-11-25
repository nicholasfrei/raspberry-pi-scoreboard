import { normalizeCountdownDays } from "./countdown-settings.js";

/** Default heads-up window for automatic favorite promotion. */
export const FAVORITE_PROMOTION_WINDOW_MS = 24 * 60 * 60 * 1000;

export const WATCHED_GAME_FINAL_HOLD_MS = 60 * 60 * 1000;
export const WATCHED_GAME_PREVIEW_MS = 60 * 60 * 1000;
export const WATCHED_GAME_HOLD_KEY = "scoreboard-watched-game-hold";
export const FAVORITE_HOLD_KEY = "scoreboard-manual-favorite-hold";

/** Keep a deliberately selected favorite until its displayed game has been final for an hour. */
export function createFavoriteHold({ favoriteKey, selected = false, onExpire, storage, now = Date.now,
  setTimer = setTimeout, clearTimer = clearTimeout }) {
  let saved;
  try { saved = JSON.parse(storage?.getItem(FAVORITE_HOLD_KEY) ?? "null"); } catch { /* Storage is optional. */ }
  let hold = selected ? { favoriteKey } : saved?.favoriteKey === favoriteKey ? saved : null;
  let timer = null;
  function save() {
    try { storage?.setItem(FAVORITE_HOLD_KEY, JSON.stringify(hold)); } catch { /* Keep the in-memory hold. */ }
  }
  function schedule() {
    if (!hold || !Number.isFinite(hold.deadline)) return;
    clearTimer(timer);
    timer = setTimer(() => {
      if (now() < hold.deadline) { schedule(); return; }
      hold = null;
      try { storage?.removeItem(FAVORITE_HOLD_KEY); } catch { /* Storage may be unavailable. */ }
      onExpire();
    }, Math.max(0, hold.deadline - now()));
  }
  if (selected) save();
  return {
    get active() { return Boolean(hold); },
    start: schedule,
    observe(payload) {
      const game = payload?.spotlight;
      if (!hold || payload?.stale || !game?.id || !game.league) return;
      if (!hold.id) {
        hold.id = String(game.id);
        hold.league = game.league;
        save();
      }
      this.observeGames([game]);
    },
    observeGames(games) {
      if (!hold?.id || Number.isFinite(hold.deadline)) return;
      if (!games?.some((game) => String(game.id) === hold.id && game.league === hold.league && game.state === "final")) return;
      hold.deadline = now() + WATCHED_GAME_FINAL_HOLD_MS;
      save();
      schedule();
    },
    stop() { clearTimer(timer); },
  };
}

/** The saved favorites view, without the temporary game selection. */
export function watchedGameReturnUrl(currentUrl) {
  const url = new URL(currentUrl);
  url.searchParams.delete("game");
  url.searchParams.delete("league");
  url.searchParams.delete("team");
  url.searchParams.delete("autoGame");
  url.searchParams.delete("previewUntil");
  url.searchParams.delete("source");
  return url.href;
}

/** Preview scheduled games for an hour; a fresh live result switches to watching through final + one hour. */
export function createWatchedGameHold({ watchedGame, previewDeadline = null, onExpire, storage, now = Date.now,
  setTimer = setTimeout, clearTimer = clearTimeout }) {
  let deadline = Number.isFinite(previewDeadline) ? previewDeadline : null;
  let mode = deadline === null ? null : "preview";
  let timer = null, expired = false;
  try {
    const saved = JSON.parse(storage?.getItem(WATCHED_GAME_HOLD_KEY) ?? "null");
    if (saved?.id === watchedGame?.id && saved?.league === watchedGame?.league) {
      if (saved.mode === "watching") {
        mode = "watching";
        deadline = null;
      } else if (Number.isFinite(saved.deadline) && [undefined, "preview", "final"].includes(saved.mode)) {
        // Deadlines saved before preview support were always post-final holds.
        mode = saved.mode ?? "final";
        deadline = saved.deadline;
      }
    }
  } catch { /* Storage is optional; the in-memory timer still works. */ }

  function save() {
    try { storage?.setItem(WATCHED_GAME_HOLD_KEY, JSON.stringify({ ...watchedGame, mode, deadline })); }
    catch { /* Keep the in-memory timer if storage is unavailable. */ }
  }

  function expire() {
    if (expired) return;
    expired = true;
    clearTimer(timer);
    try { storage?.removeItem(WATCHED_GAME_HOLD_KEY); } catch { /* Storage may be unavailable. */ }
    onExpire();
  }

  function schedule() {
    clearTimer(timer);
    if (deadline === null || expired) return;
    timer = setTimer(() => {
      if (now() < deadline) { schedule(); return; }
      expire();
    }, Math.max(0, deadline - now()));
  }

  return {
    start() { if (mode) save(); schedule(); },
    observe(payload) {
      // A late response cannot revive an expired preview, even if its timer
      // callback was throttled while the tab was hidden.
      if (deadline !== null && now() >= deadline) { expire(); return; }
      const game = payload?.spotlight;
      if (expired || mode === "final" || !watchedGame?.id || payload?.stale
          || !game || String(game.id) !== watchedGame.id || game.league !== watchedGame.league) return;
      if (game.state === "final") {
        mode = "final";
        deadline = now() + WATCHED_GAME_FINAL_HOLD_MS;
      } else if (game.state === "live" && mode !== "watching") {
        mode = "watching";
        deadline = null;
      } else if (game.state === "scheduled" && mode === null) {
        // Direct links have no Scores click timestamp; start on the first
        // fresh scheduled response instead.
        mode = "preview";
        deadline = now() + WATCHED_GAME_PREVIEW_MS;
      } else return;
      save();
      schedule();
    },
    stop() { clearTimer(timer); },
  };
}

function favoriteKey(favorite) {
  return typeof favorite === "string" ? favorite : favorite?.key;
}

function orderedKeys(favorites) {
  const seen = new Set();
  return (Array.isArray(favorites) ? favorites : []).map(favoriteKey)
    .filter((key) => typeof key === "string" && key.length > 0 && !seen.has(key) && seen.add(key));
}

function timestamp(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  if (typeof value !== "string" || !value) return NaN;
  return Date.parse(value);
}

/**
 * Select the favorite whose game should be shown in an automatic rotation.
 *
 * `favorites` is the ordered list of favorite keys or `{ key }` objects.
 * `gamesByFavorite` maps each key to that favorite's current/upcoming game
 * status (`{ kickoffAt, state, timeTbd }`). A scheduled game is eligible from
 * the configured countdown window before its known kickoff; a live game remains eligible regardless
 * of its kickoff metadata. Eligible games are ordered by kickoff, with the
 * configured favorite order breaking equal or unknown-time ties. After a
 * non-primary favorite's game finishes, its next scheduled favorite game is
 * shown even if it is outside the countdown window, keeping an active rotation
 * moving. That upcoming selection stays selected across the gap unless another
 * game becomes eligible. When no later game remains (including when all games
 * are final), the first configured favorite is returned.
 *
 * Pass `autoCycle: false` to preserve `currentKey` while the user is manually
 * viewing a favorite. If that key is no longer configured, selection falls
 * back to the first favorite. Pass `now` as epoch milliseconds or a Date;
 * scheduled games are not promoted if it is invalid or omitted. Returns
 * `undefined` for an empty/invalid favorites list. This function does not
 * read the clock or mutate its inputs.
 */
export function selectFavoriteKey({
  favorites = [],
  gamesByFavorite = {},
  now,
  autoCycle = true,
  currentKey,
  countdownDays = 1,
} = {}) {
  const keys = orderedKeys(favorites);
  if (!keys.length) return undefined;
  if (!autoCycle) return keys.includes(currentKey) ? currentKey : keys[0];

  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const cutoff = nowMs + normalizeCountdownDays(countdownDays) * FAVORITE_PROMOTION_WINDOW_MS;
  const candidates = [];

  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index];
    const game = gamesByFavorite?.[key];
    if (!game || typeof game !== "object") continue;

    if (game.state === "live") {
      const kickoff = game.timeTbd ? NaN : timestamp(game.kickoffAt);
      candidates.push({ key, index, kickoff, live: true });
      continue;
    }

    if (game.state !== "scheduled" || game.timeTbd || !Number.isFinite(nowMs)) continue;
    const kickoff = timestamp(game.kickoffAt);
    if (Number.isFinite(kickoff) && kickoff <= cutoff) {
      candidates.push({ key, index, kickoff, live: false });
    }
  }

  // Any live game outranks even a post-final advance to a future kickoff.
  candidates.sort((a, b) => Number(b.live) - Number(a.live)
    || (Number.isFinite(a.kickoff) ? a.kickoff : Infinity)
      - (Number.isFinite(b.kickoff) ? b.kickoff : Infinity)
    || a.index - b.index);
  if (candidates[0]?.live) return candidates[0].key;

  // Once a non-primary favorite was promoted into the cycle, do not drop back
  // to the primary during a gap between games. Advance to the next kickoff;
  // the countdown will appear when it enters the configured heads-up window.
  const currentIndex = keys.indexOf(currentKey);
  const currentGame = gamesByFavorite?.[currentKey];
  if (currentIndex > 0 && currentGame?.state === "final") {
    const completedKickoff = timestamp(currentGame.kickoffAt);
    const following = keys.map((key, index) => ({ key, index, game: gamesByFavorite?.[key] }))
      .filter(({ index, game }) => index !== currentIndex && game?.state === "scheduled"
        && !game.timeTbd && Number.isFinite(timestamp(game.kickoffAt))
        && (!Number.isFinite(completedKickoff) || timestamp(game.kickoffAt) > completedKickoff))
      .sort((a, b) => timestamp(a.game.kickoffAt) - timestamp(b.game.kickoffAt) || a.index - b.index);
    if (following.length) return following[0].key;
  }

  if (candidates.length) return candidates[0].key;
  if (currentIndex > 0 && currentGame?.state === "scheduled" && !currentGame.timeTbd
      && Number.isFinite(timestamp(currentGame.kickoffAt))) return currentKey;
  return keys[0];
}
