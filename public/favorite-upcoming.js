import { favoriteTeam, belongsTo, isInterruptedGame } from "./favorite-status.js";
import { WATCHED_GAME_HOLD_KEY, WATCHED_GAME_PREVIEW_MS } from "./favorite-scheduler.js";
import { bindThemeLogo, uiLogoCandidates } from "./team-logos.js";

const LEAGUES = { nfl: "NFL", "college-football": "NCAAF", nba: "NBA", "mens-college-basketball": "NCAAM", "womens-college-basketball": "NCAAW" };

function startTime(game) {
  const value = game?.kickoffAt;
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return Infinity;
  // TBD timestamps are date placeholders, not known midnight start times.
  return game.timeTbd ? Date.parse(`${value.slice(0, 10)}T23:59:59.999Z`) : Date.parse(value);
}

function byStart(a, b) {
  return startTime(a) - startTime(b) || 0;
}

function byGame(a, b) {
  const priority = (game) => game?.state === "live" ? 2 : isInterruptedGame(game) ? 1 : 0;
  return priority(b) - priority(a) || byStart(a, b);
}

function gameText(game, kickoffText) {
  if (isInterruptedGame(game)) return game.status;
  return game.state === "live" ? `LIVE${game.status ? ` · ${game.status}` : ""}` : kickoffText(game);
}

/** One current or next game per favorite, across leagues; live first, unknown schedules last. */
export function favoriteUpcomingGames(favorites, schedules = {}) {
  return (favorites ?? []).map((team, index) => {
    const schedule = schedules[team.key];
    const league = String(team.key).split(":")[0];
    const identity = favoriteTeam(team);
    const game = (schedule?.games ?? []).filter((game) => game.league === league
      && (["live", "scheduled"].includes(game.state) || isInterruptedGame(game))
      && belongsTo(game, identity)).sort(byGame)[0] ?? null;
    const opponent = game && [game.selectedTeam, game.opponent].find((candidate) => !belongsTo({ selectedTeam: candidate }, identity));
    const favoriteIsSelected = game && belongsTo({ selectedTeam: game.selectedTeam }, identity);
    const home = Boolean(game && (favoriteIsSelected ? game.homeAway !== "away" : game.homeAway === "away"));
    return { team, game, opponent, home, league: LEAGUES[league] ?? league,
      loaded: Array.isArray(schedule?.games), stale: Boolean(schedule?.stale), index };
  }).sort((a, b) => Number(!a.game) - Number(!b.game) || byGame(a.game, b.game) || a.index - b.index);
}

export function renderFavoriteUpcoming(container, rows, { document, kickoffText, selectedGame = null }) {
  container.replaceChildren();
  if (!rows.length) {
    const message = document.createElement("li");
    message.className = "favorite-upcoming-empty";
    message.textContent = "Add favorite teams to see their next games.";
    container.append(message);
    return;
  }
  for (const { team, game, opponent, home, league, loaded, stale } of rows) {
    const broadcast = Array.isArray(game?.broadcasts)
      ? [...new Set(game.broadcasts.filter((name) => typeof name === "string").map((name) => name.trim()).filter(Boolean))].join(" / ") : "";
    const item = document.createElement("li");
    item.className = "favorite-upcoming-item";
    item.dataset.favoriteKey = team.key;
    if (game && selectedGame && String(game.id) === String(selectedGame.id) && game.league === selectedGame.league) {
      item.classList.add("is-selected");
      if (/^#[0-9a-f]{6}$/i.test(team.color ?? "")) item.style.setProperty("--upcoming-team-color", team.color);
    }
    const content = document.createElement(game ? "a" : "div");
    content.className = "favorite-upcoming-content";
    if (game) {
      const href = `/?league=${encodeURIComponent(game.league)}&game=${encodeURIComponent(game.id)}&team=${encodeURIComponent(team.key)}`;
      content.href = href;
      content.setAttribute("aria-label", `Open ${team.name ?? team.mascot ?? team.key} ${home || game.neutralSite ? "vs" : "at"} ${opponent?.name ?? opponent?.shortName ?? "Opponent TBD"}, ${gameText(game, kickoffText)}${broadcast ? `, ${broadcast}` : ""}`);
      const selectGame = () => {
        try { sessionStorage.removeItem(WATCHED_GAME_HOLD_KEY); } catch { /* Storage may be unavailable. */ }
        content.href = `${href}&previewUntil=${Date.now() + WATCHED_GAME_PREVIEW_MS}`;
      };
      content.addEventListener("click", selectGame);
      content.addEventListener("auxclick", (event) => { if (event.button === 1) selectGame(); });
    }
    const identity = document.createElement("div");
    identity.className = "favorite-upcoming-team";
    // Saved favorites may predate logo variants. Use this favorite's own
    // schedule metadata, even when it is the opponent in the schedule payload.
    const scheduledTeam = game && [game.selectedTeam, game.opponent].find((candidate) =>
      belongsTo({ selectedTeam: candidate }, favoriteTeam(team)));
    const artwork = scheduledTeam ? { ...team,
      logo: scheduledTeam.logo ?? team.logo,
      defaultLogo: scheduledTeam.defaultLogo ?? team.defaultLogo,
      darkLogo: scheduledTeam.darkLogo ?? team.darkLogo,
      logos: scheduledTeam.logos?.length ? scheduledTeam.logos : team.logos,
    } : team;
    if (uiLogoCandidates(artwork).length) {
      const logo = document.createElement("img");
      logo.alt = "";
      bindThemeLogo(logo, artwork, { document });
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
    start.textContent = game ? gameText(game, kickoffText) : loaded ? "No live or upcoming game listed"
      : stale ? "Schedule unavailable · retrying" : "Loading schedule…";
    content.append(identity, matchup, start);
    if (broadcast) {
      const channel = document.createElement("span");
      channel.className = "broadcast-badge favorite-upcoming-broadcast";
      channel.textContent = broadcast;
      content.append(channel);
    }
    if (stale && loaded) {
      const warning = document.createElement("span");
      warning.className = "favorite-upcoming-warning";
      warning.textContent = "Schedule delayed · last known listing";
      content.append(warning);
    }
    item.append(content);
    container.append(item);
  }
}
