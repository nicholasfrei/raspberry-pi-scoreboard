import { favoriteTeam, belongsTo } from "./favorite-status.js";

const LEAGUES = { nfl: "NFL", "college-football": "NCAAF", nba: "NBA", "mens-college-basketball": "NCAAM" };

function startTime(game) {
  const value = game?.kickoffAt;
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return Infinity;
  // TBD timestamps are date placeholders, not known midnight start times.
  return game.timeTbd ? Date.parse(`${value.slice(0, 10)}T23:59:59.999Z`) : Date.parse(value);
}

function byStart(a, b) {
  return startTime(a) - startTime(b) || 0;
}

/** One next scheduled game per favorite, across leagues; unknown schedules sort last. */
export function favoriteUpcomingGames(favorites, schedules = {}) {
  return (favorites ?? []).map((team, index) => {
    const schedule = schedules[team.key];
    const league = String(team.key).split(":")[0];
    const identity = favoriteTeam(team);
    const game = (schedule?.games ?? []).filter((game) => game.league === league
      && game.state === "scheduled" && belongsTo(game, identity)).sort(byStart)[0] ?? null;
    const opponent = game && [game.selectedTeam, game.opponent].find((candidate) => !belongsTo({ selectedTeam: candidate }, identity));
    const favoriteIsSelected = game && belongsTo({ selectedTeam: game.selectedTeam }, identity);
    const home = Boolean(game && (favoriteIsSelected ? game.homeAway !== "away" : game.homeAway === "away"));
    return { team, game, opponent, home, league: LEAGUES[league] ?? league,
      loaded: Array.isArray(schedule?.games), stale: Boolean(schedule?.stale), index };
  }).sort((a, b) => Number(!a.game) - Number(!b.game) || byStart(a.game, b.game) || a.index - b.index);
}

export function renderFavoriteUpcoming(container, rows, { document, kickoffText }) {
  container.replaceChildren();
  if (!rows.length) {
    const message = document.createElement("li");
    message.className = "favorite-upcoming-empty";
    message.textContent = "Add favorite teams to see their next games.";
    container.append(message);
    return;
  }
  for (const { team, game, opponent, home, league, loaded, stale } of rows) {
    const item = document.createElement("li");
    item.className = "favorite-upcoming-item";
    item.dataset.favoriteKey = team.key;
    const identity = document.createElement("div");
    identity.className = "favorite-upcoming-team";
    if (team.logo) {
      const logo = document.createElement("img");
      logo.src = team.logo;
      logo.alt = "";
      logo.addEventListener("error", () => { logo.hidden = true; });
      identity.append(logo);
    }
    const name = document.createElement("strong");
    name.textContent = team.name ?? team.mascot ?? team.key;
    const label = document.createElement("span");
    label.className = "favorite-upcoming-league";
    label.textContent = league;
    identity.append(name, label);
    const matchup = document.createElement("span");
    matchup.className = "favorite-upcoming-opponent";
    matchup.textContent = game ? `${game.neutralSite || home ? "vs" : "@"} ${opponent?.name ?? opponent?.shortName ?? "Opponent TBD"}` : "";
    const start = document.createElement("span");
    start.className = "favorite-upcoming-start";
    start.textContent = game ? kickoffText(game) : loaded ? "No upcoming game listed"
      : stale ? "Schedule unavailable · retrying" : "Loading schedule…";
    item.append(identity, matchup, start);
    if (stale && loaded) {
      const warning = document.createElement("span");
      warning.className = "favorite-upcoming-warning";
      warning.textContent = "Schedule delayed · last known listing";
      item.append(warning);
    }
    container.append(item);
  }
}
