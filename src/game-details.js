export function broadcastNetworks(broadcasts = []) {
  if (!Array.isArray(broadcasts)) return [];
  return [...new Set(broadcasts.flatMap((broadcast) => {
    if (/radio/i.test(broadcast.type?.shortName ?? "")) return [];
    return broadcast.media?.shortName ? [broadcast.media.shortName] : broadcast.names ?? [];
  }).filter((name) => typeof name === "string" && name.trim()))];
}

function probability(value) {
  if (!["number", "string"].includes(typeof value) || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= 100 ? number : null;
}

/** ESPN reports live probabilities as fractions, relative to the home team. */
export function liveWinProbability(points, game) {
  if (game.state !== "live" || !Array.isArray(points)) return null;
  for (let index = points.length - 1; index >= 0; index--) {
    const entry = points[index];
    const valid = (value) => ["number", "string"].includes(typeof value) && String(value).trim() !== "";
    if (!valid(entry?.homeWinPercentage) || (entry.tiePercentage != null && !valid(entry.tiePercentage))) continue;
    const home = Number(entry.homeWinPercentage);
    const tie = Number(entry.tiePercentage ?? 0);
    if (!Number.isFinite(home) || home < 0 || home > 1 || !Number.isFinite(tie)
        || tie < 0 || tie > 1 || home + tie > 1.001) continue;
    const away = Math.max(0, 1 - home - tie);
    return {
      selectedTeam: (game.homeAway === "home" ? home : away) * 100,
      opponent: (game.homeAway === "home" ? away : home) * 100,
      source: "ESPN Win Probability",
    };
  }
  return null;
}

export function matchupPredictor(predictor, game) {
  if (!predictor) return null;
  const teams = [predictor.homeTeam, predictor.awayTeam].filter(Boolean);
  const selectedTeam = probability(teams.find((team) => String(team.id) === game.selectedTeam.id)?.gameProjection);
  const opponent = probability(teams.find((team) => String(team.id) === game.opponent.id)?.gameProjection);
  // Keep ESPN's two reported percentages, rather than inferring a complement.
  // NFL models can reserve probability for a tie. Do not normalize it away.
  if (selectedTeam === null || opponent === null) return null;
  const total = selectedTeam + opponent;
  if (game.league === "nfl" ? total > 100.2 : Math.abs(total - 100) > 1) return null;
  return { selectedTeam, opponent, source: "ESPN Analytics" };
}
