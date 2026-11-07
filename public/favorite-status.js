export function favoriteTeam(team) {
  const suffix = String(team?.key ?? "").split(":").at(-1)?.toLowerCase();
  const id = team?.id ?? (/^\d+$/.test(suffix ?? "") ? suffix : null);
  const abbreviation = String(team?.abbreviation ?? (!id ? suffix : "") ?? "").toLowerCase();
  return { id: id === null ? null : String(id), abbreviation };
}

export function belongsTo(game, favorite) {
  return [game.selectedTeam, game.opponent].some((team) =>
    (favorite.id && String(team?.id) === favorite.id)
    || (favorite.abbreviation && String(team?.abbreviation ?? "").toLowerCase() === favorite.abbreviation));
}

function kickoff(game) {
  const value = Date.parse(game?.kickoffAt);
  return Number.isFinite(value) ? value : null;
}

export function isInterruptedGame(game) {
  return game?.state === "unknown" && /delay|suspend/i.test(game.status ?? "");
}

function preferredGame(games) {
  const live = games.filter((game) => game.state === "live");
  if (live.length) return live.sort((a, b) => (kickoff(a) ?? Infinity) - (kickoff(b) ?? Infinity))[0];

  const interrupted = games.filter(isInterruptedGame);
  if (interrupted.length) return interrupted.sort((a, b) => (kickoff(a) ?? Infinity) - (kickoff(b) ?? Infinity))[0];

  const scheduled = games.filter((game) => game.state === "scheduled" && !game.timeTbd && kickoff(game) !== null)
    .sort((a, b) => kickoff(a) - kickoff(b));
  if (scheduled.length) return scheduled[0];

  return games.filter((game) => game.state === "final")
    .sort((a, b) => (kickoff(b) ?? -Infinity) - (kickoff(a) ?? -Infinity))[0] ?? null;
}

/** Match each saved favorite to its next/current game from one league-wide slate. */
export function favoriteGameStatuses(favorites, slates) {
  const gamesByLeague = new Map((slates ?? []).map((slate) => [slate.league, slate.games ?? []]));
  return Object.fromEntries((favorites ?? []).map((team) => {
    const identity = favoriteTeam(team);
    const games = (gamesByLeague.get(String(team.key ?? "").split(":")[0]) ?? [])
      .filter((game) => game.league === String(team.key ?? "").split(":")[0] && belongsTo(game, identity));
    const game = preferredGame(games);
    return [team.key, game ? {
      id: game.id,
      league: game.league,
      kickoffAt: game.kickoffAt,
      // ESPN marks temporary suspensions as unknown, but they should remain
      // in the same display slot as a live game rather than being skipped.
      state: isInterruptedGame(game) ? "live" : game.state,
      timeTbd: Boolean(game.timeTbd),
      status: game.status,
    } : null];
  }));
}

/** Preserve an automatic selection, or the displayed game's post-final transition. */
export function statusFromFavoriteSchedule(team, slate, previous, activeKey, selectedGameId) {
  const selected = team.key === activeKey && (selectedGameId ?? previous?.id);
  const retained = selected && slate.games.find((game) => String(game.id) === String(selected)
    && (selectedGameId || game.state === "final"));
  return favoriteGameStatuses([team], [{ ...slate, games: retained ? [retained] : slate.games }])[team.key];
}
