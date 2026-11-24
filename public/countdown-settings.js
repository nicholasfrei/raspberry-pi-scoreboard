export const COUNTDOWN_DAYS = Object.freeze([1, 3, 5, 7]);
export const COUNTDOWN_STORAGE_KEY = "scoreboard-countdown-days";
export const COUNTDOWN_CHANGE_EVENT = "scoreboard-countdown-change";

export function normalizeCountdownDays(value) {
  return COUNTDOWN_DAYS.includes(Number(value)) ? Number(value) : 1;
}

let countdownDays = 1;
try { countdownDays = normalizeCountdownDays(localStorage.getItem(COUNTDOWN_STORAGE_KEY)); }
catch { /* Use the default when storage is unavailable. */ }

export function getCountdownDays() { return countdownDays; }

/** Apply even when saving is unavailable; report whether it will survive reload. */
export function setCountdownDays(value) {
  countdownDays = normalizeCountdownDays(value);
  let saved = true;
  try { localStorage.setItem(COUNTDOWN_STORAGE_KEY, String(countdownDays)); }
  catch { saved = false; }
  window.dispatchEvent(new Event(COUNTDOWN_CHANGE_EVENT));
  return saved;
}

if (typeof window !== "undefined") window.addEventListener("storage", (event) => {
  if (event.key !== COUNTDOWN_STORAGE_KEY && event.key !== null) return;
  countdownDays = normalizeCountdownDays(event.newValue);
  window.dispatchEvent(new Event(COUNTDOWN_CHANGE_EVENT));
});
