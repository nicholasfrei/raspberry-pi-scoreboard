import { WATCHED_GAME_HOLD_KEY, WATCHED_GAME_PREVIEW_MS } from "./favorite-scheduler.js";
import { favoriteTeam, belongsTo } from "./favorite-status.js";
import { bindThemeLogo, uiLogoCandidates } from "./team-logos.js";
import { restoreFavorites } from "./team-picker.js";

function matchupFavoriteKey(game, keys = []) {
  try {
    const remembered = localStorage.getItem("scoreboard-favorite");
    const saved = JSON.parse(localStorage.getItem("scoreboard-favorites") ?? "[]");
    const favorites = Array.isArray(saved) ? saved : [];
    return [remembered, ...favorites.map((team) => team.key), ...keys].find((key) =>
      key?.split(":")[0] === game.league && belongsTo(game, favoriteTeam({ key })));
  } catch {
    return keys.find((key) => key.split(":")[0] === game.league && belongsTo(game, favoriteTeam({ key })));
  }
}

const query = new URLSearchParams(location.search);
const favoritesView = query.get("view") === "favorites";
const requestedLeague = query.get("league");
const league = ["nfl", "college-football", "nba", "mens-college-basketball", "womens-college-basketball"].includes(requestedLeague)
  ? requestedLeague : "college-football";
const basketball = ["nba", "mens-college-basketball", "womens-college-basketball"].includes(league);
const maxWeek = league === "nfl" ? 18 : league === "college-football" ? 16 : 0;
const requestedWeek = query.get("week");
let selectedWeek = requestedWeek && /^\d+$/.test(requestedWeek) && Number(requestedWeek) >= 1 && Number(requestedWeek) <= maxWeek
  ? Number(requestedWeek) : null;
const validDate = (value) => /^\d{8}$/.test(value ?? "") && !Number.isNaN(Date.parse(
  `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}T00:00:00Z`))
  && new Date(`${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}T00:00:00Z`)
    .toISOString().slice(0, 10).replaceAll("-", "") === value;
let selectedDate = basketball && validDate(query.get("date")) ? query.get("date") : null;
const localDayParts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" })
  .formatToParts(new Date());
const localPart = (type) => localDayParts.find((part) => part.type === type).value;
let today = `${localPart("year")}${localPart("month")}${localPart("day")}`;
const dateValue = (date) => date.toISOString().slice(0, 10).replaceAll("-", "");
const dateObject = (value) => new Date(`${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}T12:00:00Z`);
const shiftDate = (value, days) => { const date = dateObject(value); date.setUTCDate(date.getUTCDate() + days); return dateValue(date); };
let currentWeek = null;
let renderedCurrentWeek, renderedSelectedWeek;
const list = document.querySelector("#games-list");
const status = document.querySelector("#games-status");
const feedDot = document.querySelector("#games-feed-dot");
const refresh = document.querySelector("#games-refresh");
const weekControl = document.querySelector(".games-week-control");
const weekToggle = document.querySelector("#games-week-toggle");
const weekValue = document.querySelector("#games-week-value");
const weekMenu = document.querySelector("#games-week-menu");
const weekOptions = document.querySelector("#games-week-options");
const dates = document.querySelector("#games-dates");
const dateDays = document.querySelector("#games-date-days");
document.querySelector("#games-title").textContent = favoritesView ? "Favorites scores" : basketball
  ? `${league === "nba" ? "NBA" : league === "womens-college-basketball" ? "Women’s college basketball" : "Men’s college basketball"} scores`
  : league === "college-football" ? "College football scores" : "Football scores";
document.title = `${favoritesView ? "Favorites" : basketball ? league === "nba" ? "NBA" : league === "womens-college-basketball" ? "Women’s college basketball" : "Men’s college basketball" : league === "college-football" ? "College football" : "Football"} scores · Football Scoreboard`;
weekControl.hidden = favoritesView || basketball;
dates.hidden = favoritesView || !basketball;
document.querySelector("#games-week").hidden = !favoritesView && basketball;
if (favoritesView) document.querySelector('[data-view="favorites"]').setAttribute("aria-current", "page");
for (const link of document.querySelectorAll("[data-league]")) {
  if (!favoritesView && link.dataset.league === league) link.setAttribute("aria-current", "page");
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function renderWeekOptions() {
  if (favoritesView) return;
  if (renderedCurrentWeek === currentWeek && renderedSelectedWeek === selectedWeek) return;
  const options = [];
  if (currentWeek === null || currentWeek > maxWeek) {
    const current = element("button", "", currentWeek === null ? "Current week" : `Week ${currentWeek} (current)`);
    current.value = "current";
    options.push(current);
  }
  for (let week = 1; week <= maxWeek; week++) {
    const isCurrent = week === currentWeek;
    const option = element("button", "", `Week ${week}${isCurrent ? " (current)" : ""}`);
    option.value = isCurrent ? "current" : String(week);
    options.push(option);
  }
  for (const option of options) {
    option.type = "button";
    option.setAttribute("aria-pressed", String(option.value === (selectedWeek === null ? "current" : String(selectedWeek))));
    option.addEventListener("click", () => chooseWeek(option.value));
  }
  weekOptions.replaceChildren(...options);
  weekValue.textContent = options.find((option) => option.value === (selectedWeek === null ? "current" : String(selectedWeek)))?.textContent ?? `Week ${selectedWeek}`;
  renderedCurrentWeek = currentWeek;
  renderedSelectedWeek = selectedWeek;
  if (!weekMenu.hidden) focusSelectedWeek();
}

function focusSelectedWeek() {
  const selected = weekOptions.querySelector('[aria-pressed="true"]');
  selected?.focus();
  selected?.scrollIntoView({ block: "nearest" });
}

function setWeekMenuOpen(open) {
  weekMenu.hidden = !open;
  weekToggle.setAttribute("aria-expanded", String(open));
  if (open) focusSelectedWeek();
}

function chooseWeek(value) {
  setWeekMenuOpen(false);
  weekToggle.focus();
  const nextWeek = value === "current" ? null : Number(value);
  if (nextWeek === selectedWeek) return;
  selectedWeek = nextWeek;
  renderWeekOptions();
  updateUrl();
  list.replaceChildren();
  feedDot.classList.remove("is-stale", "is-error");
  status.textContent = "Loading scores…";
  load({ replace: true });
}

function renderDates() {
  if (favoritesView || !basketball || !today) return;
  const center = selectedDate ?? today;
  const days = [];
  const fullFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const weekdayFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" });
  const shortFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  for (let offset = -3; offset <= 3; offset++) {
    const value = shiftDate(center, offset);
    const date = dateObject(value);
    const button = element("button", "games-date-choice");
    button.type = "button";
    button.setAttribute("aria-label", `${fullFormat.format(date)}${value === today ? ", today" : ""}`);
    button.setAttribute("aria-pressed", String(value === center));
    button.append(element("span", "", weekdayFormat.format(date)), element("span", "", shortFormat.format(date)));
    button.addEventListener("click", () => chooseDate(value));
    days.push(button);
  }
  dateDays.replaceChildren(...days);
  if (dateDays.scrollWidth > dateDays.clientWidth) days[3].scrollIntoView({ block: "nearest", inline: "center" });
}

function chooseDate(value) {
  if (value === (selectedDate ?? today)) return;
  selectedDate = value === today ? null : value;
  renderDates();
  updateUrl();
  list.replaceChildren();
  feedDot.classList.remove("is-stale", "is-error");
  status.textContent = "Loading scores…";
  load({ replace: true });
}

function updateUrl() {
  const params = new URLSearchParams(location.search);
  params.delete("season");
  if (favoritesView) params.delete("league");
  if (favoritesView || selectedWeek === null) params.delete("week");
  else params.set("week", String(selectedWeek));
  if (!favoritesView && basketball && selectedDate !== null) params.set("date", selectedDate);
  else params.delete("date");
  const search = params.toString();
  history.replaceState(null, "", `${location.pathname}${search ? `?${search}` : ""}`);
}

function render(payload) {
  const fragment = document.createDocumentFragment();
  if (!favoritesView && basketball) {
    today = payload.currentDate;
    renderDates();
    const chosen = selectedDate ?? payload.date;
    const heading = element("h3", "games-date", new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC", weekday: "long", month: "short", day: "numeric", year: "numeric",
    }).format(dateObject(chosen)));
    if (!payload.games.length) fragment.append(heading);
  }
  const zone = payload.timeZone ?? "America/Chicago";
  const dateFormat = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long", month: "short", day: "numeric",
    ...(basketball ? { year: "numeric" } : {}) });
  const timeFormat = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" });
  let dateLabel;
  let grid;
  for (const game of payload.games) {
    const date = new Date(game.kickoffAt);
    const validDate = Number.isFinite(date.getTime());
    const label = validDate ? game.timeTbd
      ? new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" })
        .format(new Date(`${game.kickoffAt.slice(0, 10)}T12:00:00Z`))
      : dateFormat.format(date) : "Date to be announced";
    if (dateLabel !== label) {
      dateLabel = label;
      const section = element("section", "games-day");
      section.append(element("h3", "games-date", label));
      grid = element("div", "games-grid");
      section.append(grid);
      fragment.append(section);
    }
    const card = element("a", `game-card is-${game.state}`);
    const favoriteKey = matchupFavoriteKey(game, favoritesView ? favoriteKeys ?? [] : []);
    const gameLeague = game.league ?? league;
    const href = `/?league=${gameLeague}&game=${encodeURIComponent(game.id)}${favoriteKey ? `&team=${encodeURIComponent(favoriteKey)}` : ""}&source=scores`;
    card.href = href;
    const selectGame = () => {
      // Selecting a game again starts a new hold, rather than restoring an old one.
      try { sessionStorage.removeItem(WATCHED_GAME_HOLD_KEY); } catch { /* Storage may be unavailable. */ }
      // Carry the click-time deadline through navigation, even without storage
      // or a working game feed on the destination page.
      if (game.state === "scheduled") card.href = `${href}&previewUntil=${Date.now() + WATCHED_GAME_PREVIEW_MS}`;
    };
    card.addEventListener("click", selectGame);
    card.addEventListener("auxclick", (event) => { if (event.button === 1) selectGame(); });
    card.setAttribute("aria-label", `Watch ${game.name}, ${game.status}`);
    const meta = element("div", "game-card-meta");
    if (favoritesView) meta.append(element("span", "", ({ nfl: "NFL", "college-football": "NCAAF", nba: "NBA", "mens-college-basketball": "NCAAM", "womens-college-basketball": "NCAAW" })[gameLeague]));
    meta.append(element("span", "", game.state === "live" ? `LIVE · ${game.status}` : game.state === "scheduled"
      ? `${validDate && !game.timeTbd ? timeFormat.format(date) : "Time TBD"}${game.broadcasts?.length ? ` · ${game.broadcasts.join(" / ")}` : ""}` : game.status));
    card.append(meta);
    const home = game.homeAway === "home" ? game.selectedTeam : game.opponent;
    const away = game.homeAway === "away" ? game.selectedTeam : game.opponent;
    for (const team of [away, home]) {
      const row = element("div", `game-card-team${team.winner ? " is-winner" : ""}`);
      if (uiLogoCandidates(team).length) {
        const image = document.createElement("img");
        image.alt = ""; image.loading = "lazy";
        bindThemeLogo(image, team, { document });
        row.append(image);
      }
      row.append(element("span", "game-card-name", `${team.rank ? `#${team.rank} ` : ""}${team.shortName}`));
      row.append(element("strong", "game-card-score", game.state === "scheduled" ? "—" : team.score ?? "—"));
      card.append(row);
    }
    grid.append(card);
  }
  list.replaceChildren(fragment);
  if (!favoritesView && !basketball) {
    if (selectedWeek === null) currentWeek = Number.isInteger(payload.week) && payload.week > 0 ? payload.week : null;
    renderWeekOptions();
  }
  if (favoritesView) {
    const weekFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" });
    document.querySelector("#games-week").textContent = `${weekFormat.format(dateObject(payload.week.start))} – ${weekFormat.format(dateObject(payload.week.end))}`;
    if (!payload.games.length) list.append(element("p", "games-note", payload.unavailableTeams?.length
      ? "Favorite schedules could not all be loaded. Games may be missing; retrying automatically."
      : payload.favoriteCount
      ? "No favorite-team games this Thursday–Wednesday. Completed games stay here through Wednesday."
      : "No favorites saved on this device. Add teams from the scoreboard’s Find your teams menu."));
  } else document.querySelector("#games-week").textContent = payload.season ? `Season ${payload.season}` : "";
  status.textContent = favoritesView && payload.unavailableTeams?.length
    ? `Some favorite schedules are unavailable (${payload.unavailableTeams.length}). Displayed scores may be outdated. Retrying automatically.`
    : payload.stale ? "Feed delayed · Showing last known scores. Retrying automatically."
    : payload.games.length ? `Updated ${timeFormat.format(new Date(payload.refreshedAt))}`
       : favoritesView ? payload.favoriteCount ? "No favorite games this week." : "Add favorites to see their weekly scores."
       : `No ${league === "nfl" ? "NFL" : league === "nba" ? "NBA" : league === "mens-college-basketball" ? "NCAAM Top 25" : league === "womens-college-basketball" ? "NCAAW Top 25" : "Top 25"} games ${basketball ? "on this date" : payload.week ? `in Week ${payload.week}` : "on the current slate"}. Check back soon.`;
  feedDot.classList.toggle("is-stale", Boolean(payload.stale));
  feedDot.classList.remove("is-error");
}

let favoriteKeys = null;
async function loadFavoriteKeys(signal) {
  if (favoriteKeys) return favoriteKeys;
  const response = await fetch("/api/teams", { cache: "no-store", signal });
  if (!response.ok) throw new Error("Favorites unavailable");
  const catalog = await response.json();
  let saved;
  try { saved = localStorage.getItem("scoreboard-favorites"); } catch { /* Use configured favorites when storage is blocked. */ }
  const teams = restoreFavorites(saved, catalog);
  signal.throwIfAborted();
  // Single-team configurations have no roster; an explicitly saved [] stays empty.
  favoriteKeys = teams.map((team) => team.key);
  if (!saved && !favoriteKeys.length && catalog.defaultKey) favoriteKeys.push(catalog.defaultKey);
  return favoriteKeys;
}

let activeRequest = null;
async function load({ replace = false } = {}) {
  if (activeRequest && !replace) return;
  activeRequest?.abort();
  const controller = new AbortController();
  activeRequest = controller;
  refresh.disabled = true;
  list.setAttribute("aria-busy", "true");
  try {
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(favoritesView ? 60_000 : 15_000)]);
    const params = new URLSearchParams(favoritesView ? undefined : { league });
    if (favoritesView) for (const key of await loadFavoriteKeys(signal)) params.append("team", key);
    else {
      if (selectedWeek !== null) params.set("week", String(selectedWeek));
      if (basketball && selectedDate !== null) params.set("date", selectedDate);
    }
    const response = await fetch(`/api/${favoritesView ? "favorite-scores" : "games"}?${params}`, { cache: "no-store", signal });
    if (!response.ok) throw new Error("Scores unavailable");
    const payload = await response.json();
    if (activeRequest === controller) render(payload);
  } catch {
    if (activeRequest !== controller) return;
    feedDot.classList.add("is-error");
    status.textContent = "Scores unavailable · Any displayed scores may be outdated. Refresh to retry.";
  } finally {
    if (activeRequest === controller) {
      activeRequest = null;
      refresh.disabled = false;
      list.setAttribute("aria-busy", "false");
    }
  }
}
refresh.addEventListener("click", () => load());
document.querySelector("#games-dates-prev").addEventListener("click", () => chooseDate(shiftDate(selectedDate ?? today, -7)));
document.querySelector("#games-dates-next").addEventListener("click", () => chooseDate(shiftDate(selectedDate ?? today, 7)));
weekToggle.addEventListener("click", () => setWeekMenuOpen(weekMenu.hidden));
weekToggle.addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    setWeekMenuOpen(true);
  }
});
weekOptions.addEventListener("keydown", (event) => {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const options = [...weekOptions.children];
  const index = options.indexOf(event.target);
  const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1
    : (index + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
  options[next].focus();
  options[next].scrollIntoView({ block: "nearest" });
});
document.addEventListener("click", (event) => {
  if (!weekControl.contains(event.target)) setWeekMenuOpen(false);
});
document.addEventListener("focusin", (event) => {
  if (!weekControl.contains(event.target)) setWeekMenuOpen(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !weekMenu.hidden) {
    setWeekMenuOpen(false);
    weekToggle.focus();
    event.preventDefault();
  }
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
window.addEventListener("online", () => { if (!document.hidden) load(); });
if (favoritesView) window.addEventListener("storage", (event) => {
  if (event.key === "scoreboard-favorites" || event.key === null) {
    favoriteKeys = null;
    list.replaceChildren();
    load({ replace: true });
  }
});
window.setInterval(() => { if (!document.hidden) load(); }, 20_000);
renderWeekOptions();
renderDates();
updateUrl();
load();
