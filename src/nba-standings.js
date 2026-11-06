const caches = new WeakMap();
const CACHE_TTL_MS = 60_000;

function ordinal(position) {
  const remainder = position % 100;
  const suffix = remainder >= 11 && remainder <= 13 ? "th"
    : position % 10 === 1 ? "st" : position % 10 === 2 ? "nd" : position % 10 === 3 ? "rd" : "th";
  return `${position}${suffix}`;
}

export async function getNbaConferenceStandings(season, fetchImpl = fetch) {
  let cache = caches.get(fetchImpl);
  if (!cache) caches.set(fetchImpl, cache = new Map());
  const previous = cache.get(season);
  if (previous && previous.expiresAt > Date.now()) return previous.standings;
  try {
    const response = await fetchImpl(`https://site.api.espn.com/apis/v2/sports/basketball/nba/standings?season=${season}&type=2&level=2`, {
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error("NBA conference standings unavailable");
    const data = await response.json();
    if (Number(data.season?.year) !== Number(season) || !Array.isArray(data.children)) {
      throw new Error("Unexpected NBA standings season or conferences");
    }
    // An incomplete refresh must not erase a previously verified conference.
    // Cache keys include the season, so an old season can never fill a new one.
    const standings = new Map(previous?.standings);
    for (const conference of data.children) {
      if (conference.isConference !== true || !["Eastern Conference", "Western Conference"].includes(conference.name)) continue;
      const entries = conference.standings?.entries;
      if (!Array.isArray(entries) || entries.length !== 15) continue;
      const rows = entries.map((entry) => ({
        id: String(entry.team?.id ?? ""),
        position: Number(entry.stats?.find((stat) => stat.name === "playoffSeed")?.value),
      }));
      const ids = rows.map(({ id }) => id);
      const positions = rows.map(({ position }) => position);
      if (new Set(ids).size !== 15 || ids.some((id) => !/^\d+$/.test(id))
          || new Set(positions).size !== 15 || positions.some((position) => !Number.isInteger(position) || position < 1 || position > 15)) continue;
      // ESPN's entries are not necessarily rank-ordered; use its published
      // conference position (the same position shown on the standings page).
      rows.forEach(({ id, position }) => standings.set(id, `${ordinal(position)} in ${conference.name}`));
    }
    cache.set(season, { standings, expiresAt: Date.now() + CACHE_TTL_MS });
    return standings;
  } catch {
    const standings = previous?.standings ?? new Map();
    cache.set(season, { standings, expiresAt: Date.now() + CACHE_TTL_MS });
    return standings;
  }
}
