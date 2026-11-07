import { fieldBranding } from "./field-branding.js";

export const SHOT_CHART_VIEW_KEY = "scoreboard-basketball-shot-view";
const SVG_NS = "http://www.w3.org/2000/svg";

/** Match ESPN's chart orientation, not the teams' physical ends each quarter. */
export function basketballShotPosition(coordinate, side) {
  const { x, y } = coordinate ?? {};
  if (!["away", "home"].includes(side) || !Number.isFinite(x) || !Number.isFinite(y)
      || x < 0 || x > 50 || y < -4 || y > 90) return null;
  const length = y + 4;
  return {
    x: 108.96 + (side === "away" ? length : 94 - length) * 8.32,
    y: 12 + (side === "away" ? 50 - x : x) * 8.32,
  };
}

export function basketballShotChartView(game, mode = "live") {
  const enabled = game?.sport === "basketball" && game.league === "nba"
    && ["live", "final"].includes(game.state);
  if (!enabled) return { enabled: false, teams: [], shots: [], message: "" };
  const home = game.homeAway === "home" ? game.selectedTeam : game.opponent;
  const away = game.homeAway === "home" ? game.opponent : game.selectedTeam;
  // Rebuild from the current feed, never accumulate across polls or games.
  // This also respects replay prefixes, revised coordinates and deleted plays.
  const plays = [...new Map((game.plays ?? []).map((play) => [play.id, play])).values()];
  const teams = [["away", away], ["home", home]].map(([side, team]) => {
    const attempts = plays.filter((play) => play.teamId === team.id && play.shot);
    const fieldGoals = attempts.filter((play) => [2, 3].includes(play.shot.pointsAttempted));
    const freeThrows = attempts.filter((play) => play.shot.pointsAttempted === 1);
    return { side, team, color: fieldBranding(team, side === "away" ? home : null).color ?? "#718096",
      fieldGoals, made: fieldGoals.filter((play) => play.shot.made === true).length,
      freeThrows: freeThrows.length, freeThrowsMade: freeThrows.filter((play) => play.shot.made === true).length };
  });
  const fieldGoals = plays.filter((play) => [2, 3].includes(play.shot?.pointsAttempted)
    && teams.some(({ team }) => team.id === play.teamId));
  const visible = mode === "all" ? fieldGoals : fieldGoals.slice(-1);
  const shots = visible.flatMap((play) => {
    const { side, color, team } = teams.find(({ team }) => team.id === play.teamId);
    const position = basketballShotPosition(play.shot.coordinate, side);
    return position && typeof play.shot.made === "boolean" ? [{ play, side, color, team, ...position }] : [];
  });
  const missing = visible.length - shots.length;
  const message = !fieldGoals.length ? "No shot locations yet"
    : mode === "all" ? missing ? `${missing} shot${missing === 1 ? "" : "s"} unavailable` : ""
      : !shots.length ? "Last shot location unavailable" : "";
  return { enabled, teams, shots, message };
}

function shotLabel({ play, team }) {
  const period = play.periodLabel ?? (play.period > 4 ? `OT${play.period - 4}` : `Q${play.period ?? "—"}`);
  return `${team.abbreviation} · ${period} · ${play.clock ?? "—"} · ${play.shot.made ? "Made" : "Missed"} · ${play.text}`;
}

/** Court-only controls: the mode persists; shot history always belongs to game. */
export function createBasketballShotChart({ svg, layer, toggle, legend, note, detail, storage,
  document = svg.ownerDocument }) {
  let mode = "live";
  try { if (storage?.getItem(SHOT_CHART_VIEW_KEY) === "all") mode = "all"; }
  catch { /* Private/kiosk storage may be unavailable. */ }
  let game = null;
  let view = null;
  let renderKey = null;
  let selectedId = null;

  function select(id) {
    selectedId = selectedId === id ? null : id;
    updateDetail();
  }

  function updateDetail() {
    const shot = view?.shots.find(({ play }) => play.id === selectedId);
    detail.hidden = !shot;
    detail.textContent = shot ? shotLabel(shot) : "";
    for (const marker of layer.children) marker.setAttribute("aria-pressed", String(marker.dataset.shotId === selectedId));
  }

  function element(name, attributes) {
    const node = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    return node;
  }

  function render() {
    view = basketballShotChartView(game, mode);
    toggle.hidden = legend.hidden = note.hidden = !view.enabled;
    toggle.textContent = mode === "all" ? "Live" : "All shots";
    toggle.setAttribute("aria-pressed", String(mode === "all"));
    toggle.setAttribute("aria-label", mode === "all" ? "Live: show the last shot" : "All shots: show the entire game");
    svg.setAttribute("role", view.enabled ? "group" : "img");
    svg.setAttribute("aria-label", view.enabled
      ? `NBA shot chart · ${mode === "all" ? "All shots" : "Last field-goal attempt"} · Away shoots left, home shoots right`
      : "Illustration of a basketball court");
    note.textContent = view.message;
    note.hidden = !view.enabled || !view.message;
    const key = JSON.stringify([game?.league, game?.id, mode, view]);
    if (key === renderKey) return;
    renderKey = key;
    layer.replaceChildren();
    legend.replaceChildren();
    for (const entry of view.teams) {
      const row = document.createElement("div");
      row.className = "court-shot-team";
      row.style.setProperty("--shot-team-color", entry.color);
      const name = document.createElement("strong");
      name.textContent = entry.team.abbreviation;
      const side = document.createElement("span");
      side.textContent = entry.side === "away" ? "← Away" : "Home →";
      row.append(name, side);
      if (mode === "all") {
        const stats = document.createElement("span");
        stats.textContent = `Shots ${entry.made}/${entry.fieldGoals.length}`;
        stats.title = "Reported field-goal makes/attempts, including heaves; official FG statistics may exclude heaves";
        const ft = document.createElement("span");
        ft.textContent = `FT ${entry.freeThrowsMade}/${entry.freeThrows}`;
        row.append(stats, ft);
      }
      legend.append(row);
    }
    if (view.enabled) {
      const key = document.createElement("div");
      key.className = "court-shot-key";
      key.textContent = "● Made\n○ Missed";
      legend.append(key);
    }
    for (const shot of view.shots) {
      const group = element("g", { class: "court-shot", "data-shot-id": shot.play.id,
        "data-team-id": shot.team.id, "data-made": shot.play.shot.made,
        transform: `translate(${shot.x} ${shot.y})`, tabindex: 0, role: "button",
        "aria-label": shotLabel(shot) });
      const title = element("title", {});
      title.textContent = shotLabel(shot);
      group.append(title,
        element("circle", { r: 18, fill: "transparent", class: "court-shot-hit" }),
        element("circle", { r: 7, fill: "none", stroke: "#16212a", "stroke-width": 6.5 }),
        element("circle", { r: 7, fill: "none", stroke: "#ffffff", "stroke-width": 4.5 }),
        element("circle", { r: 7, fill: shot.play.shot.made ? shot.color : "none",
          stroke: shot.color, "stroke-width": 2.5 }));
      layer.append(group);
    }
    if (!view.shots.some(({ play }) => play.id === selectedId)) selectedId = null;
    updateDetail();
  }

  toggle.addEventListener("click", () => {
    if (!view?.enabled) return;
    mode = mode === "all" ? "live" : "all";
    selectedId = null;
    try { storage?.setItem(SHOT_CHART_VIEW_KEY, mode); }
    catch { /* Retain the in-memory choice if storage is blocked. */ }
    render();
  });
  layer.addEventListener("click", (event) => {
    const marker = event.target.closest("[data-shot-id]");
    if (marker) select(marker.dataset.shotId);
  });
  layer.addEventListener("keydown", (event) => {
    const marker = event.target.closest("[data-shot-id]");
    if (marker && ["Enter", " "].includes(event.key)) {
      event.preventDefault();
      select(marker.dataset.shotId);
    } else if (event.key === "Escape") {
      selectedId = null;
      updateDetail();
    }
  });
  detail.addEventListener("click", () => { selectedId = null; updateDetail(); });
  return { update(nextGame) {
    if (game?.id !== nextGame?.id || game?.league !== nextGame?.league) selectedId = null;
    game = nextGame;
    render();
  } };
}
