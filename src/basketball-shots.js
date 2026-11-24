/** Keep provider shot evidence separate from inferred score deltas/corrections. */
export function normalizeBasketballShot(play) {
  if (play.shootingPlay !== true) return null;
  const text = typeof play.text === "string" ? play.text : "";
  if (/\b(?:no (?:basket|shot)|not a (?:basket|shot)|nullified|overturned)\b/i.test(text)) return null;
  const points = typeof play.pointsAttempted === "string" && play.pointsAttempted.trim()
    ? Number(play.pointsAttempted) : play.pointsAttempted;
  const missed = /\b(?:miss(?:ed|es)?|block(?:ed|s)?)\b/i.test(text);
  const made = missed ? false : typeof play.scoringPlay === "boolean" ? play.scoringPlay
    : /\b(?:makes|made)\b/i.test(text) ? true : null;
  const { x, y } = play.coordinate ?? {};
  // ESPN's width axis is 0..50 ft. Its length axis is offset 4 ft from the
  // baseline (not the rim): y + 4 spans the 94 ft court. Negative y near the
  // baseline is valid; huge negative sentinel values used for FTs are not.
  const coordinate = Number.isFinite(x) && Number.isFinite(y)
    && x >= 0 && x <= 50 && y >= -4 && y <= 90 ? { x, y } : null;
  // College descriptions commonly report "24-foot three point jumper" even
  // when a provider omits the chart coordinates. Never infer a distance from
  // the point value, shot type, or a score change.
  const distance = text.match(/(?:^|[^\w.+-])(\d+(?:\.\d+)?)\s*[-\u2010-\u2015]?\s*(?:foot|feet)\b/i);
  const distanceFeet = distance && Number.isFinite(Number(distance[1])) ? Number(distance[1]) : null;
  return { made, pointsAttempted: [1, 2, 3].includes(points) ? points : null, coordinate, distanceFeet };
}
