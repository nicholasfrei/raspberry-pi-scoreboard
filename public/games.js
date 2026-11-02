const query = new URLSearchParams(location.search);
const league = query.get("league") === "nfl" ? "nfl" : "college-football";
const maxWeek = league === "nfl" ? 18 : 16;
const requestedWeek = query.get("week");
let selectedWeek = requestedWeek && /^\d+$/.test(requestedWeek) && Number(requestedWeek) >= 1 && Number(requestedWeek) <= maxWeek
  ? Number(requestedWeek) : null;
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
for (const link of document.querySelectorAll("[data-league]")) {
  if (link.dataset.league === league) link.setAttribute("aria-current", "page");
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function renderWeekOptions() {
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

function updateUrl() {
  const params = new URLSearchParams(location.search);
  params.delete("season");
  if (selectedWeek === null) params.delete("week");
  else params.set("week", String(selectedWeek));
  const search = params.toString();
  history.replaceState(null, "", `${location.pathname}${search ? `?${search}` : ""}`);
}

function render(payload) {
  const fragment = document.createDocumentFragment();
  const zone = payload.timeZone ?? "America/Chicago";
  const dateFormat = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long", month: "short", day: "numeric" });
  const timeFormat = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" });
  let dateLabel;
  let grid;
  for (const game of payload.games) {
    const date = new Date(game.kickoffAt);
    const validDate = Number.isFinite(date.getTime());
    const label = validDate ? dateFormat.format(date) : "Date to be announced";
    if (dateLabel !== label) {
      dateLabel = label;
      const section = element("section", "games-day");
      section.append(element("h3", "games-date", label));
      grid = element("div", "games-grid");
      section.append(grid);
      fragment.append(section);
    }
    const card = element("a", `game-card is-${game.state}`);
    card.href = `/?league=${league}&game=${encodeURIComponent(game.id)}`;
    card.setAttribute("aria-label", `Watch ${game.name}, ${game.status}`);
    const meta = element("div", "game-card-meta");
    meta.append(element("span", "", game.state === "live" ? `LIVE · ${game.status}` : game.state === "scheduled"
      ? `${validDate && !game.timeTbd ? timeFormat.format(date) : "Time TBD"}${game.broadcasts?.length ? ` · ${game.broadcasts.join(" / ")}` : ""}` : game.status));
    card.append(meta);
    const home = game.homeAway === "home" ? game.selectedTeam : game.opponent;
    const away = game.homeAway === "away" ? game.selectedTeam : game.opponent;
    for (const team of [away, home]) {
      const row = element("div", `game-card-team${team.winner ? " is-winner" : ""}`);
      if (team.logo) {
        const image = document.createElement("img");
        image.src = team.logo; image.alt = ""; image.loading = "lazy";
        image.addEventListener("error", () => { image.hidden = true; });
        row.append(image);
      }
      row.append(element("span", "game-card-name", `${team.rank ? `#${team.rank} ` : ""}${team.shortName}`));
      row.append(element("strong", "game-card-score", game.state === "scheduled" ? "—" : team.score ?? "—"));
      card.append(row);
    }
    grid.append(card);
  }
  list.replaceChildren(fragment);
  if (selectedWeek === null) currentWeek = Number.isInteger(payload.week) && payload.week > 0 ? payload.week : null;
  renderWeekOptions();
  document.querySelector("#games-week").textContent = payload.season ? `Season ${payload.season}` : "";
  status.textContent = payload.stale ? "Feed delayed · Showing last known scores. Retrying automatically."
    : payload.games.length ? `Updated ${timeFormat.format(new Date(payload.refreshedAt))}`
      : `No ${league === "nfl" ? "NFL" : "Top 25"} games ${payload.week ? `in Week ${payload.week}` : "on the current slate"}. Check back soon.`;
  feedDot.classList.toggle("is-stale", Boolean(payload.stale));
  feedDot.classList.remove("is-error");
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
    const params = new URLSearchParams({ league });
    if (selectedWeek !== null) params.set("week", String(selectedWeek));
    const response = await fetch(`/api/games?${params}`, {
      cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
    });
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
window.setInterval(() => { if (!document.hidden) load(); }, 20_000);
renderWeekOptions();
updateUrl();
load();
