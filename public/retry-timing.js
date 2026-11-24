export const RETRY_MIN_MS = 5_000;
export const RETRY_MAX_MS = 60_000;

/** Small positive jitter avoids synchronized clients without exceeding the cap. */
export function retryDelay(failures, random = Math.random) {
  const base = Math.min(RETRY_MAX_MS, RETRY_MIN_MS * 2 ** Math.min(4, Math.max(0, failures - 1)));
  return Math.min(RETRY_MAX_MS, Math.round(base * (1 + Math.max(0, Math.min(1, random())) * .2)));
}
