const query = new URLSearchParams(location.search);
const league = query.get("league") === "nfl" ? "nfl" : "college-football";
const maxWeek = league === "nfl" ? 18 : 16;
const requestedWeek = query.get("week");
let selectedWeek = requestedWeek && /^\d+$/.test(requestedWeek) && Number(requestedWeek) >= 1 && Number(requestedWeek) <= maxWeek
  ? Number(requestedWeek) : null;
const list = document.querySelector("#games-list");
const status = document.querySelector("#games-status");
const feedDot = document.querySelector("#games-feed-dot");
const refresh = document.querySelector("#games-refresh");
const weekSelect = document.querySelector("#games-week-select");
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
  const options = [element("option", "", "Current week")];
  options[0].value = "current";
  for (let week = 1; week <= maxWeek; week++) {
    const option = element("option", "", `Week ${week}`);
    option.value = String(week);
    options.push(option);
  }
  weekSelect.replaceChildren(...options);
  weekSelect.value = selectedWeek === null ? "current" : String(selectedWeek);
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
  const timeFormat = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit", timeZoneName: "short" });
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
weekSelect.addEventListener("change", () => {
  selectedWeek = weekSelect.value === "current" ? null : Number(weekSelect.value);
  updateUrl();
  list.replaceChildren();
  feedDot.classList.remove("is-stale", "is-error");
  status.textContent = "Loading scores…";
  load({ replace: true });
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
window.setInterval(() => { if (!document.hidden) load(); }, 20_000);
renderWeekOptions();
updateUrl();
load();
