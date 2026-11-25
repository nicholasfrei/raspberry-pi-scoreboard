import { bindThemeLogo, uiLogoCandidates, refreshThemeLogos } from "./team-logos.js";

export function selectedFavorite({ teams, defaultKey }, requested, remembered) {
  const keys = new Set(teams.map((team) => team.key).concat(defaultKey));
  return [requested, remembered, defaultKey].find((key) => keys.has(key));
}

function favoriteLeague(key) {
  return ({
    nfl: "NFL",
    "college-football": "NCAAF",
    nba: "NBA",
    "mens-college-basketball": "NCAAM",
    "womens-college-basketball": "NCAAW",
  })[String(key).split(":", 1)[0]] ?? "";
}

function setFavoriteColor(element, team) {
  element.style.setProperty("--favorite-color", /^#[0-9a-f]{6}$/i.test(team?.color) ? team.color : "var(--panel)");
}

/** A navigation starts a fresh view: no old game's scores, animations or requests. */
export function renderTeamPicker(container, catalog, activeKey, { document, remember = () => {}, onRemove, onEdit, onReorder, editing = false, isEditing = () => editing }) {
  container.replaceChildren();
  container.hidden = onRemove ? catalog.teams.length === 0 : catalog.teams.length < 2;
  for (const team of catalog.teams) {
    const link = document.createElement("a");
    link.className = "favorite-team";
    link.dataset.favoriteKey = team.key;
    setFavoriteColor(link, team);
    link.draggable = false;
    link.href = `/?team=${encodeURIComponent(team.key)}&manual=1`;
    link.title = team.name;
    link.setAttribute("aria-label", `Show ${team.name}`);
    if (team.key === activeKey) link.setAttribute("aria-current", "page");
    if (uiLogoCandidates(team).length) {
      const image = document.createElement("img");
      image.alt = "";
      image.draggable = false;
      bindThemeLogo(image, team, { document });
      link.append(image);
    }
    const label = document.createElement("span");
    label.textContent = team.mascot;
    link.append(label);
    const league = favoriteLeague(team.key);
    if (league) {
      const leagueLabel = document.createElement("span");
      leagueLabel.className = "favorite-league";
      leagueLabel.textContent = `· ${league}`;
      link.append(leagueLabel);
    }
    link.setAttribute("aria-label", `Show ${team.name} · ${league || "team"}`);
    link.addEventListener("click", (event) => {
      if (isEditing()) { event.preventDefault(); return; }
      remember(team.key);
    });
    if (onRemove) {
      const item = document.createElement("div");
      item.className = `favorite-item${editing ? " favorite-item-editing" : ""}`;
      item.favoriteKey = team.key;
      const dragHandle = document.createElement("button");
      dragHandle.type = "button";
      dragHandle.className = "favorite-drag-handle";
      dragHandle.hidden = !editing;
      dragHandle.title = `Reorder ${team.name}`;
      dragHandle.setAttribute("aria-label", `Drag to reorder ${team.name}`);
      dragHandle.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="6" cy="4" r="1.5"/><circle cx="14" cy="4" r="1.5"/><circle cx="6" cy="10" r="1.5"/><circle cx="14" cy="10" r="1.5"/><circle cx="6" cy="16" r="1.5"/><circle cx="14" cy="16" r="1.5"/></svg>';
      item.append(dragHandle);
      item.append(link);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "favorite-remove";
      remove.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg>';
      remove.hidden = !editing;
      remove.setAttribute("aria-label", `Remove ${team.name} from favorites`);
      remove.addEventListener("click", () => onRemove(team.key));
      item.append(remove);
      bindFavoriteHold(link, onEdit);
      bindFavoriteReorder(item, dragHandle, { editing: () => isEditing(), onReorder: () => {
        const orderedKeys = Array.from(container.children, (child) => child.favoriteKey);
        onReorder?.(orderedKeys);
      } });
      container.append(item);
    } else container.append(link);
  }
}

function bindFavoriteReorder(item, handle, { editing, onReorder }) {
  let pointerId = null;
  let originY = 0;
  let dragging = false;
  let container;
  let originalOrder;

  handle.addEventListener("pointerdown", (event) => {
    if (pointerId !== null || !editing() || event.button !== 0 || event.isPrimary === false) return;
    event.preventDefault();
    pointerId = event.pointerId;
    originY = event.clientY;
    dragging = false;
    container = item.parentElement;
    originalOrder = Array.from(container.children);
    // Capture on the stationary list: moving a captured handle's row with
    // insertBefore disconnects it and can lose the rest of the pointer stream.
    container.addEventListener("pointermove", move);
    container.addEventListener("pointerup", finish);
    container.addEventListener("pointercancel", finish);
    container.addEventListener("lostpointercapture", finish);
    container.setPointerCapture(pointerId);
  });
  const move = (event) => {
    if (pointerId !== event.pointerId || !editing()) return;
    if (!dragging && Math.abs(event.clientY - originY) > 6) {
      dragging = true;
      item.classList.add("favorite-item-dragging");
    }
    if (!dragging) return;
    event.preventDefault();
    const siblings = Array.from(container.children).filter((child) => child !== item);
    const next = siblings.find((sibling) => {
      const bounds = sibling.getBoundingClientRect();
      return event.clientY < bounds.top + bounds.height / 2;
    }) ?? null;
    if (item.nextSibling !== next) container.insertBefore(item, next);
  };
  const finish = (event) => {
    if (pointerId !== event.pointerId) return;
    const releasedId = pointerId;
    pointerId = null;
    dragging = false;
    item.classList.remove("favorite-item-dragging");
    container.removeEventListener("pointermove", move);
    container.removeEventListener("pointerup", finish);
    container.removeEventListener("pointercancel", finish);
    container.removeEventListener("lostpointercapture", finish);
    if (container.hasPointerCapture(releasedId)) container.releasePointerCapture(releasedId);
    if (originalOrder.some((child, index) => container.children[index] !== child)) onReorder();
  };
}

export function renderFavoriteToggle(button, teams, activeKey, { document, temporary = false, generic = false }) {
  button.replaceChildren();
  button.hidden = teams.length === 0;
  button.setAttribute("data-generic", String(generic));
  const team = generic ? null : teams.find((favorite) => favorite.key === activeKey) ?? teams[0];
  // The watched game's home team may be unrelated to this favorite.
  setFavoriteColor(button, team);
  if (generic) {
    const label = document.createElement("span");
    label.textContent = "Favorites";
    button.append(label);
    button.setAttribute("aria-label", "Choose favorite team");
    button.removeAttribute("aria-current");
    return;
  }
  if (!team) return;
  if (uiLogoCandidates(team).length) {
    const image = document.createElement("img");
    image.alt = "";
    bindThemeLogo(image, team, { document });
    button.append(image);
  }
  const label = document.createElement("span");
  label.textContent = team.mascot;
  button.append(label);
  button.setAttribute("aria-label", `Choose favorite team; ${team.name}`);
  if (!temporary && team.key === activeKey) button.setAttribute("aria-current", "page");
  else button.removeAttribute("aria-current");
}

export function bindFavoriteHold(link, onHold, { setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let timer, origin, held = false, touchId = null;
  const cancel = () => { clearTimer(timer); timer = undefined; };
  const start = (point) => {
    cancel();
    held = false;
    origin = { x: point.clientX, y: point.clientY };
    timer = setTimer(() => { timer = undefined; held = true; onHold(); }, 1500);
  };
  // Chromium may cancel pointer events when its native link long-press menu
  // starts. Track the actual touch lifecycle instead, without blocking swipes.
  link.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1) { touchId = null; cancel(); return; }
    const touch = event.touches[0];
    touchId = touch.identifier;
    start(touch);
  }, { passive: true });
  link.addEventListener("touchmove", (event) => {
    const touch = Array.from(event.touches).find((touch) => touch.identifier === touchId);
    if (!touch || Math.hypot(touch.clientX - origin.x, touch.clientY - origin.y) > 18) cancel();
  }, { passive: true });
  const endTouch = () => { touchId = null; cancel(); };
  link.addEventListener("touchend", endTouch, { passive: true });
  link.addEventListener("touchcancel", endTouch, { passive: true });
  link.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch" || touchId !== null) return;
    cancel();
    if (event.button !== 0 || event.isPrimary === false) return;
    start(event);
  });
  link.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" || touchId !== null) return;
    if (origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) cancel();
  });
  for (const name of ["pointerup", "pointercancel", "pointerleave"]) link.addEventListener(name, (event) => {
    if (event.pointerType !== "touch" && touchId === null) cancel();
  });
  link.addEventListener("blur", cancel);
  link.addEventListener("dragstart", (event) => { event.preventDefault(); });
  link.addEventListener("contextmenu", (event) => event.preventDefault());
  link.addEventListener("click", (event) => {
    if (held) { event.preventDefault(); event.stopImmediatePropagation(); held = false; }
  }, true);
}

export function restoreFavorites(saved, catalog) {
  try {
    const teams = JSON.parse(saved);
    if (Array.isArray(teams) && teams.every((team) => team && /^(nfl|college-football|nba|mens-college-basketball|womens-college-basketball):[a-z0-9]+$/.test(team.key)
      && typeof team.name === "string" && typeof team.mascot === "string"
      && (!team.logo || /^https:\/\//.test(team.logo)))) {
      const metadata = new Map(catalog.teams.map((team) => [team.key, team]));
      return [...new Map(teams.map((team) => {
        const current = metadata.get(team.key);
        const updated = { ...team };
        for (const key of ["color", "defaultLogo", "darkLogo", "logos"]) {
          if (current?.[key] !== undefined) updated[key] = current[key];
        }
        return [team.key, updated];
      })).values()];
    }
  } catch { /* Fall back to configured favorites if storage is damaged. */ }
  return catalog.teams;
}

/** Upgrade older saved favorites without loading or borrowing any game's colors. */
export async function hydrateFavoriteColors(teams, { fetchImpl = fetch, includeLogos = false } = {}) {
  let changed = false;
  const missing = teams.filter((team) => !/^#[0-9a-f]{6}$/i.test(team.color)
    || (includeLogos && (team.defaultLogo === undefined || team.darkLogo === undefined)));
  const leagues = [...new Set(missing.map((team) => team.key.split(":")[0]))];
  await Promise.allSettled(leagues.map(async (league) => {
    const response = await fetchImpl(`/api/teams/search?league=${encodeURIComponent(league)}`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return;
    const { teams: directory } = await response.json();
    const metadata = new Map(directory.map((team) => [team.key, team]));
    for (const team of missing) {
      const current = metadata.get(team.key);
      const color = current?.color;
      if (/^#[0-9a-f]{6}$/i.test(color)) { team.color = color; changed = true; }
      if (includeLogos && current) {
        for (const key of ["defaultLogo", "darkLogo", "logos"]) {
          if (current[key] !== undefined) { team[key] = current[key]; changed = true; }
        }
      }
    }
  }));
  return changed;
}

export function filterTeams(teams, query, league = "") {
  const words = query.trim().toLowerCase().split(/\s+/);
  return teams.filter((team) => (!league || team.key.startsWith(`${league}:`))
    && words.every((word) => `${team.name} ${team.mascot} ${team.abbreviation ?? ""}`.toLowerCase().includes(word)));
}

export const teamSearchTabs = {
  nfl: { label: "NFL", query: "league=nfl" },
  fbs: { label: "NCAAF · FBS", query: "league=college-football&division=fbs" },
  fcs: { label: "NCAAF · FCS", query: "league=college-football&division=fcs" },
  nba: { label: "NBA", query: "league=nba" },
  ncaam: { label: "NCAAM · FBS", query: "league=mens-college-basketball&division=fbs" },
  ncaaw: { label: "NCAAW · FBS", query: "league=womens-college-basketball&division=fbs" },
};

export async function startTeamPicker({ temporary = false, onFavoritesChange = () => {} } = {}) {
  const params = new URLSearchParams(location.search);
  const requested = params.get("team");
  // Scores navigation is a game selection, not a favorite selection. Keep
  // Upcoming Games' explicit favorite identity while neutralizing Scores.
  const generic = temporary && (params.get("source") === "scores" || !requested);
  const container = document.querySelector("#team-picker");
  const toggle = document.querySelector("#team-picker-toggle");
  const menu = document.querySelector("#team-menu");
  const dialog = document.querySelector("#team-search");
  const status = document.querySelector("#team-search-status");
  const edit = document.querySelector("#favorites-edit");
  edit.disabled = true;
  status.textContent = "Loading teams… Settings and Exit are available below.";
  // Device controls must remain reachable before the catalog loads or while offline.
  let openSearch = () => dialog.showModal();
  document.querySelector("#team-search-open").addEventListener("click", () => openSearch());
  document.querySelector("#team-search-close").addEventListener("click", () => dialog.close());
  try {
    const response = await fetch("/api/teams", { cache: "no-store", signal: AbortSignal.timeout(5_000) });
    if (!response.ok) throw new Error("Favorites unavailable");
    const catalog = await response.json();
    let remembered, saved;
    try {
      remembered = localStorage.getItem("scoreboard-favorite");
      saved = localStorage.getItem("scoreboard-favorites");
    } catch { /* Storage may be disabled. */ }
    let teams = restoreFavorites(saved, catalog);
    onFavoritesChange(teams);
    const activeKey = selectedFavorite({ teams, defaultKey: teams[0]?.key ?? catalog.defaultKey }, requested, remembered);
    const remember = (key) => { try { localStorage.setItem("scoreboard-favorite", key); } catch { /* Still allow navigation. */ } };
    if (!temporary) remember(activeKey);
    const input = document.querySelector("#team-search-input");
    const leagueButtons = dialog.querySelectorAll("[data-league]");
    const results = document.querySelector("#team-search-results");
    const done = document.querySelector("#favorites-done");
    let editing = false;
    const setOpen = (value) => {
      menu.hidden = !value || (teams.length === 0 && !editing);
      toggle.setAttribute("aria-expanded", String(!menu.hidden));
    };
    let activeLeague = activeKey?.startsWith("college-football:") ? "fbs"
      : activeKey?.startsWith("nba:") ? "nba"
        : activeKey?.startsWith("mens-college-basketball:") ? "ncaam"
          : activeKey?.startsWith("womens-college-basketball:") ? "ncaaw" : "nfl";
    const directories = new Map();
    const pending = new Map();
    const setEditing = (value) => {
      editing = value;
      done.hidden = !editing;
      // Keep the pressed link mounted until release. Replacing it mid-touch
      // can cancel the gesture or deliver the release to the newly shown X.
      for (const remove of container.querySelectorAll(".favorite-remove")) remove.hidden = !editing;
      for (const handle of container.querySelectorAll(".favorite-drag-handle")) handle.hidden = !editing;
      for (const item of container.querySelectorAll(".favorite-item")) item.classList?.toggle("favorite-item-editing", editing);
    };
    const save = () => {
      try { localStorage.setItem("scoreboard-favorites", JSON.stringify(teams)); }
      catch { return " This browser cannot save favorites after reload."; }
      return "";
    };
    const render = () => {
      done.hidden = !editing;
      renderFavoriteToggle(toggle, teams, activeKey, { document, temporary, generic });
      renderTeamPicker(container, { teams }, temporary ? null : activeKey, { document, remember, editing, isEditing: () => editing,
        onEdit: () => setEditing(true),
        onReorder: (orderedKeys) => {
          const byKey = new Map(teams.map((team) => [team.key, team]));
          teams = orderedKeys.map((key) => byKey.get(key)).filter(Boolean);
          onFavoritesChange(teams);
          save();
        },
        onRemove: (key) => {
          teams = teams.filter((team) => team.key !== key);
          onFavoritesChange(teams);
          save();
          render();
          setOpen(true);
          done.focus();
          // Removing the current favorite does not interrupt its game feed.
          showResults();
        },
      });
      if (!teams.length && !editing) setOpen(false);
    };
    const showResults = () => {
      const directory = directories.get(activeLeague);
      if (!directory) return;
      results.replaceChildren();
      const matches = filterTeams(directory, input.hidden ? "" : input.value);
      status.textContent = matches.length ? `${matches.length} ${matches.length === 1 ? "team" : "teams"}` : "No teams available in this list.";
      for (const team of matches) {
        const row = document.createElement("div");
        row.className = "team-search-result";
        if (uiLogoCandidates(team).length) {
          const image = document.createElement("img");
          image.alt = ""; image.loading = "lazy";
          bindThemeLogo(image, team, { document });
          row.append(image);
        }
        const label = document.createElement("span");
        label.textContent = team.name;
        row.append(label);
        const add = document.createElement("button");
        const added = teams.some((favorite) => favorite.key === team.key);
        add.type = "button"; add.textContent = added ? "Added ✓" : "+ Add"; add.disabled = added;
        add.setAttribute("aria-label", `${added ? "Added" : "Add"} ${team.name} to favorites`);
        add.addEventListener("click", () => {
          if (!teams.some((favorite) => favorite.key === team.key)) teams.push(team);
          onFavoritesChange(teams);
          const warning = save(); render();
          add.disabled = true; add.textContent = "Added ✓";
          add.setAttribute("aria-label", `Added ${team.name} to favorites`);
          status.textContent = `${team.name} added to favorites.${warning}`;
        });
        row.append(add); results.append(row);
      }
    };
    const loadLeague = async () => {
      const league = activeLeague;
      for (const button of leagueButtons) button.setAttribute("aria-pressed", String(button.dataset.league === league));
      results.replaceChildren();
      if (directories.has(league)) { showResults(); return; }
      status.textContent = `Loading ${teamSearchTabs[league].label} teams…`;
      try {
        if (!pending.has(league)) {
          pending.set(league, (async () => {
            const params = teamSearchTabs[league].query;
            const response = await fetch(`/api/teams/search?${params}`, { signal: AbortSignal.timeout(25_000) });
            if (!response.ok) throw new Error("Search unavailable");
            directories.set(league, (await response.json()).teams);
          })().finally(() => pending.delete(league)));
        }
        await pending.get(league);
        if (activeLeague === league) showResults();
      } catch {
        if (activeLeague === league) status.textContent = "Team list is unavailable. Select the tab again to retry.";
      }
    };
    for (const button of leagueButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.league === activeLeague));
      button.addEventListener("click", () => { activeLeague = button.dataset.league; results.scrollTop = 0; loadLeague(); });
    }
    toggle.addEventListener("click", () => {
      if (editing) return;
      setOpen(menu.hidden);
      if (!menu.hidden) container.querySelector(".favorite-team")?.focus();
    });
    openSearch = () => {
      setOpen(false);
      dialog.showModal(); dialog.querySelector(`[data-league="${activeLeague}"]`).focus(); loadLeague();
    };
    document.querySelector("#favorites-edit").addEventListener("click", () => {
      if (!teams.length) { status.textContent = "Add a favorite first."; return; }
      dialog.close(); setEditing(true); setOpen(true);
      (container.querySelector(".favorite-remove") ?? done).focus();
    });
    done.addEventListener("click", () => { setEditing(false); setOpen(false); toggle.focus(); });
    document.addEventListener("click", (event) => {
      if (!editing && event.target !== document.querySelector("#favorites-edit")
        && !document.querySelector(".favorite-tools").contains(event.target)
        && !menu.contains(event.target)) setOpen(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !menu.hidden) {
        if (editing) return;
        setOpen(false); toggle.focus();
        event.preventDefault();
      }
    });
    input.addEventListener("input", showResults);
    edit.disabled = false;
    render();
    if (dialog.open) loadLeague();
    // Do not delay the scoreboard or replace menu links during a touch gesture.
    void hydrateFavoriteColors(teams, { includeLogos: true }).then((changed) => {
      if (!changed) return;
      renderFavoriteToggle(toggle, teams, activeKey, { document, temporary, generic });
      for (const link of container.querySelectorAll(".favorite-team")) {
        setFavoriteColor(link, teams.find((team) => team.key === link.dataset.favoriteKey));
      }
      refreshThemeLogos(document);
      if (!temporary) save();
    });
    return activeKey;
  } catch {
    // A catalog failure must not prevent the original single-team display loading.
    container.hidden = true;
    toggle.hidden = true;
    status.textContent = "Teams are unavailable. Settings and Exit are available below.";
    return requested;
  }
}
