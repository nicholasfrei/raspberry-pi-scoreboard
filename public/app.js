import { createHighlightTracker, highlightDetail, highlightDuration, HIGHLIGHT_LABELS } from "./highlights.js";
import { endzoneTextLayout, fieldBranding } from "./field-branding.js";
import { logoNeedsOutline } from "./logo-contrast.js";
import { bindThemeLogo, uiLogoCandidates } from "./team-logos.js";
import { possessionBranding } from "./possession-branding.js";
import { scoringPlayColor } from "./scoring-style.js";
import { teamRecordLabel } from "./team-record.js";
import { kickoffCountdown, halftimeCountdown, createRefreshLoop } from "./game-timing.js";
import { COUNTDOWN_CHANGE_EVENT, getCountdownDays } from "./countdown-settings.js";
import { ballPositionFallback, createBallPositionTracker } from "./ball-position.js";
import { DISPLAY_WIDTH, DISPLAY_HEIGHT, displayScale } from "./display-size.js";
import { leaderCardTeams, showGameLeaders } from "./leader-layout.js";
import { illustratedDrive, lastDriveSnap } from "./drive-illustration.js";
import { driveSummaryLabel, playDownDistance } from "./drive-summary.js";
import { createBallPlacement, ROUTE_DURATION_MS, RETURN_DELAY_MS, RETURN_DURATION_MS } from "./field-animation.js";
import { startTeamPicker } from "./team-picker.js";
import { favoriteGameStatuses, statusFromFavoriteSchedule, favoriteTeam, belongsTo } from "./favorite-status.js";
import { favoriteUpcomingGames, renderFavoriteUpcoming } from "./favorite-upcoming.js";
import { createFavoriteHold, createWatchedGameHold, FAVORITE_HOLD_KEY, selectFavoriteKey, watchedGameReturnUrl, WATCHED_GAME_HOLD_KEY } from "./favorite-scheduler.js";
import { winChanceTeams } from "./win-chance.js";
import { CELEBRATION_TEAMS, celebrationPreview, renderTouchdownCelebration } from "./touchdown-celebrations.js";
import { BASKETBALL_GOALS, basketballShotGeometry, createBasketballGoal, createBasketballShot } from "./basketball-shot.js";
import { createBasketballShotChart } from "./basketball-shot-chart.js";

function fitDisplay() {
  const scale = displayScale(window.innerWidth, window.innerHeight);
  const stage = document.querySelector(".stage");
  stage.style.width = `${DISPLAY_WIDTH * scale}px`;
  stage.style.height = `${DISPLAY_HEIGHT * scale}px`;
  document.querySelector(".mount").style.transform = `scale(${scale})`;
}

fitDisplay();
window.addEventListener("resize", fitDisplay);

let lastPayload = null;
let displayedGame = null;
let timeZone = "America/Chicago";
let selectedTeamId = null;
let favoriteTeams = [];
let favoriteStatuses = {};
let favoriteSchedulesByKey = {};
let favoriteStatusesReady = false;
let favoriteStatusTimes = {};
let favoriteStatusDeadlines = {};
let favoriteStatusTimer = null;
let favoriteStatusRunningVersion = null;
let favoriteRosterVersion = 0;
let favoriteNavigationPending = false;
const highlightTracker = createHighlightTracker();
const ballPositionTracker = createBallPositionTracker();
const ballPlacement = createBallPlacement({ render: updateFootballMarker });
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const basketballGoals = Object.fromEntries(Object.entries(BASKETBALL_GOALS).map(([side, geometry]) =>
  [side, createBasketballGoal({ svg: document.querySelector(".basketball-court"), geometry })]));
const basketballShot = createBasketballShot({ svg: document.querySelector(".basketball-court"),
  prefersReducedMotion: () => reducedMotion.matches });
const basketballShotChart = createBasketballShotChart({ svg: document.querySelector(".basketball-court"),
  layer: document.querySelector("#court-shot-chart"), toggle: document.querySelector("#court-shot-toggle"),
  legend: document.querySelector("#court-shot-legend"), note: document.querySelector("#court-shot-note"),
  detail: document.querySelector("#court-shot-detail"),
  storage: { getItem: (key) => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value) } });
let highlightTimer;
let activeHighlight = null;
let previewPending = new URLSearchParams(location.search).get("preview");
let driveGameId = null;
let selectedDriveId = null; // null follows the newest drive through live updates.
let renderedDriveId = null;
let renderedLastPlayId = null;
let renderedIllustrationKey = null;
let renderedIllustratedPlayId = null;
let renderedIllustrationView = null;
let renderedRouteAnimation = null;
let renderedPenaltyMotionKey = null;
const SVG_NS = "http://www.w3.org/2000/svg";

function svgElement(tag, attributes = {}) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

function overlapsCurrentBall(game, drive, x, y) {
  return game.ball && drive.id === game.drives?.at(-1)?.id && y === 220
    && Math.abs(x - (104 + game.ball.percent * 7.92)) < 0.5;
}

function renderFieldDrive(game, drive) {
  const layer = document.querySelector("#drive-illustration");
  const yacOverlay = document.querySelector("#drive-yac-overlay");
  const key = drive ? `${game.league}:${game.id}:${drive.id}:${JSON.stringify([
    drive.result, drive.description, game.state, game.currentDriveId,
    drive.plays.map((play) => [play.id, play.trajectory, play.snapPercent, play.penaltyMotion, play.type]),
  ])}` : null;
  // Repeated polls must not replay the same play or move the route backwards.
  if (key === renderedIllustrationKey) return renderedRouteAnimation;
  const previousIllustratedPlayId = renderedIllustratedPlayId;
  const previousPenaltyMotionKey = renderedPenaltyMotionKey;
  const view = `${game.league}:${game.id}:${game.homeAway}:${selectedDriveId ?? "current"}`;
  const animate = renderedIllustrationKey !== null && key !== null && renderedIllustrationView === view && !reducedMotion.matches;
  renderedIllustrationView = view;
  renderedRouteAnimation = null;
  renderedIllustrationKey = key;
  renderedIllustratedPlayId = null;
  renderedPenaltyMotionKey = null;
  layer.replaceChildren();
  yacOverlay.replaceChildren();
  if (!drive) return;
  const home = game.homeAway === "home" ? game.selectedTeam : game.opponent;
  const track = illustratedDrive({ ...drive, direction: drive.teamId === home.id ? "left" : "right" });
  const finalSnap = lastDriveSnap(drive.plays);
  const latest = drive.plays.at(-1);
  const penaltyMotion = latest === finalSnap ? finalSnap?.penaltyMotion : null;
  renderedPenaltyMotionKey = penaltyMotion ? `${game.league}:${game.id}:${drive.id}:${finalSnap.id}:${JSON.stringify(penaltyMotion)}` : null;
  if (!track.segment && !finalSnap) return;
  // If the last offensive snap is a kick or a penalty, do not replay an older
  // pass as if it were the final play. Keep only the net drive line.
  const current = track.segment;
  layer.style.setProperty("--route-duration", `${ROUTE_DURATION_MS}ms`);
  layer.style.setProperty("--return-delay", `${RETURN_DELAY_MS}ms`);
  layer.style.setProperty("--return-duration", `${RETURN_DURATION_MS}ms`);
  const rememberAnimation = (element, durationMs, start = current?.start) => {
    // The final animated leg determines when the ball may be placed.
    renderedRouteAnimation = { element, durationMs, start, playId: current?.id ?? finalSnap?.id };
  };
  renderedIllustratedPlayId = current?.id ?? null;
  if (track.progressPath) layer.append(svgElement("path", { d: track.progressPath, class: "drive-progress", fill: "none" }));
  for (const d of track.penaltyPaths) {
    const path = svgElement("path", { d, class: "drive-penalty", fill: "none" });
    if (animate && renderedPenaltyMotionKey !== previousPenaltyMotionKey) {
      const mask = svgElement("mask", { id: "penalty-reveal", maskUnits: "userSpaceOnUse",
        x: 0, y: 0, width: 1000, height: 440 });
      const reveal = svgElement("path", { d, class: "route-reveal", fill: "none", pathLength: 100 });
      mask.append(reveal);
      layer.append(mask);
      path.setAttribute("mask", "url(#penalty-reveal)");
      rememberAnimation(reveal, ROUTE_DURATION_MS, penaltyMotion.start);
    }
    layer.append(path);
  }
  if (current) {
    const group = svgElement("g", { class: "drive-latest" });
    const path = current.path && svgElement("path", { d: current.path,
      class: `drive-route is-${current.kind}${current.loss ? " is-loss" : ""}`, fill: "none" });
    if (path && animate && current.id !== previousIllustratedPlayId) {
      // Reveal a solid or dotted route with the same mask, regardless of direction.
      // Use field coordinates: the default object-bounding-box mask has zero
      // height for a horizontal rush (or pass) and hides its entire route.
      const mask = svgElement("mask", { id: "route-reveal", maskUnits: "userSpaceOnUse",
        x: 0, y: 0, width: 1000, height: 440 });
      const reveal = svgElement("path", { d: current.path, class: "route-reveal", fill: "none", pathLength: 100 });
      mask.append(reveal);
      rememberAnimation(reveal, ROUTE_DURATION_MS);
      group.append(mask);
      path.setAttribute("mask", "url(#route-reveal)");
    }
    if (path) group.append(path);
    if (current.yacPath) {
      const yac = svgElement("path", { d: current.yacPath, class: "drive-yac-route", fill: "none" });
      if (animate && current.id !== previousIllustratedPlayId) {
        yac.setAttribute("pathLength", "100");
        yac.classList.add("is-revealing");
        rememberAnimation(yac, RETURN_DELAY_MS + RETURN_DURATION_MS);
      }
      yacOverlay.append(yac);
      if (!overlapsCurrentBall(game, drive, current.to, current.y)) {
        yacOverlay.append(svgElement("circle", { cx: current.to, cy: current.y, r: 6, class: "drive-catch" }));
      }
      const label = svgElement("text", { x: (current.to + current.finish) / 2,
        y: current.y + 38, class: "drive-yac-label", "text-anchor": "middle" });
      label.textContent = current.kind === "punt" || current.kind === "kickoff"
        ? `${current.returnYards} YD RETURN` : `${current.yac} YAC`;
      yacOverlay.append(label);
    }
    if (current.kind === "interception" || current.kind === "fumble-return") {
      if (current.returnPath) {
        const returning = svgElement("path", { d: current.returnPath, class: "drive-return-route", fill: "none" });
        if (animate && current.id !== previousIllustratedPlayId) {
          returning.setAttribute("pathLength", "100");
          returning.classList.add("is-revealing");
          rememberAnimation(returning, RETURN_DELAY_MS + RETURN_DURATION_MS);
        }
        group.append(returning);
        if (current.kind === "interception") {
          const label = svgElement("text", { x: (current.to + current.finish) / 2,
            y: current.y + 38, class: "drive-return-label", "text-anchor": "middle" });
          label.textContent = `${current.returnYards} YD RETURN`;
          group.append(label);
        }
      }
      if (current.kind === "interception" && !overlapsCurrentBall(game, drive, current.to, current.y)) {
        group.append(svgElement("circle", { cx: current.to, cy: current.y, r: 7, class: "drive-pick" }));
      }
    }
    if (current.kind === "incomplete" || current.kind === "field-goal" && current.landingLabel === "MISSED") {
      const cross = svgElement("g", { class: "drive-miss" });
      const y = current.y;
      cross.append(svgElement("path", { d: `M ${current.to - 10} ${y - 10} L ${current.to + 10} ${y + 10} M ${current.to + 10} ${y - 10} L ${current.to - 10} ${y + 10}` }));
      group.append(cross);
    } else if (current.kind !== "interception" || current.returnPath) {
      const end = svgElement("circle", {
        cx: current.finish, cy: current.y, r: 8,
        class: "drive-end",
      });
      // Keep the YAC endpoint above the field markers with the YAC leg.
      if (!overlapsCurrentBall(game, drive, current.finish, current.y)) {
        (current.yacPath ? yacOverlay : group).append(end);
      }
    }
    layer.append(group);
  }
  return renderedRouteAnimation;
}

function hideHighlight() {
  clearTimeout(highlightTimer);
  basketballShot.stop();
  activeHighlight = null;
  document.querySelector("#highlight").hidden = true;
  document.querySelector(".score-panel").classList.remove("has-highlight");
  for (const selector of [".score-topline", ".matchup", ".game-meta"]) {
    document.querySelector(selector).removeAttribute("aria-hidden");
  }
}

// Click bubbles from the artwork, text, or the keyboard-accessible dismiss button.
// Keep the highlight tracker's seen IDs intact so the next poll cannot replay it.
document.querySelector("#highlight").addEventListener("click", hideHighlight);

function showHighlight(event, game, demo = false, duration = highlightDuration(event.kind)) {
  hideHighlight();
  const team = [game.selectedTeam, game.opponent].find((team) => team.id === event.teamId);
  const overlay = document.querySelector("#highlight");
  overlay.dataset.kind = event.kind;
  document.querySelector("#highlight-context").textContent = event.kind === "penalty"
    ? demo ? "PENALTY · DEMO" : "PENALTY" : demo ? "DEMO · NOT A LIVE PLAY"
      : event.kind.startsWith("basketball-") ? "GAME EVENT" : "BIG PLAY";
  document.querySelector("#highlight-title").textContent = event.kind === "penalty"
    ? event.penaltyType ?? event.detail?.split(/\s+·\s+/)[0] ?? "Penalty" : HIGHLIGHT_LABELS[event.kind];
  document.querySelector("#highlight-team").textContent = team?.location.toUpperCase() ?? "";
  document.querySelector("#highlight-detail").textContent = highlightDetail(event, game);
  const logo = document.querySelector("#highlight-logo");
  logo.replaceChildren();
  if (team) setTeamLogo(logo, team);
  renderTouchdownCelebration(overlay, event, game);
  overlay.style.setProperty("--event-color", event.kind === "penalty" ? "#efc744" : team?.color ?? "#454545");
  overlay.style.setProperty("--event-duration", `${duration}ms`);
  overlay.hidden = false;
  overlay.classList.remove("is-animating");
  void overlay.offsetWidth;
  overlay.classList.add("is-animating");
  // Restart the progress animation if a newer play replaces this one.
  const progress = overlay.querySelector(".highlight-progress");
  progress.style.animation = "none";
  void progress.offsetWidth;
  progress.style.animation = "";
  document.querySelector(".score-panel").classList.add("has-highlight");
  for (const selector of [".score-topline", ".matchup", ".game-meta"]) {
    document.querySelector(selector).setAttribute("aria-hidden", "true");
  }
  activeHighlight = { ...event, gameId: game.id, league: game.league, demo,
    ballPercent: game.ball?.percent ?? null, possessionTeamId: game.possessionTeamId ?? null };
  highlightTimer = setTimeout(hideHighlight, duration);
}

// The scoring flag can come from a corrected score snapshot rather than this
// play. A highlight or score delta alone is not evidence of a made shot.
function isMadeBasketballShot(event, game) {
  if (event.id == null || !Array.isArray(game.plays)) return false;
  const matches = game.plays.filter((play) => play?.id === event.id);
  if (matches.length !== 1) return false;
  const play = matches[0];
  const words = (value) => typeof value === "string" ? value.replace(/([a-z])([A-Z])/g, "$1 $2") : "";
  const type = words(play.type);
  const text = words(play.text);
  const description = `${type} ${text}`;
  const shot = /\b(?:shot|lay[ -]?up|dunk|jumper|field[ -]?goal|free[ -]?throw|3[ -]?(?:pt|point(?:er)?)|three[ -]?point(?:er)?)\b/i;
  // A foul or rebound mentioned after a basket is not necessarily the event
  // itself. The provider can even classify a made shot as a foul from its text.
  if (/\b(?:rebound|foul|time[ -]?out)\b/i.test(type) || play.eventCategory === "rebound") return false;
  if (/\btime[ -]?out\b|\bmiss(?:ed|es)?\b|\b(?:not|no)\s+(?:a\s+)?(?:make|made|basket|shot)\b/i.test(description)
      || /^\s*(?:(?:team|offensive|defensive)\s+)?rebound\b/i.test(text)) return false;
  if (!shot.test(type) && /\b(?:rebound|foul)\b/i.test(text)) return false;
  const shotCategory = ["field-goal", "three-pointer", "dunk", "free-throw"].includes(play.eventCategory);
  if (!(shotCategory || play.eventCategory === "foul" && shot.test(type)) || !shot.test(description)) return false;
  return Number.isFinite(play.scoreValue) && play.scoreValue > 0 || /\b(?:made|makes)\b/i.test(description);
}

function updateHighlights(payload) {
  const game = payload.spotlight;
  // A preview may start on a non-live game for inspection, but must not keep
  // running after the displayed game or its feed becomes invalid.
  if (activeHighlight && (payload.stale || payload.gamecastUnavailable || !game || game.state !== "live"
      || game.id !== activeHighlight.gameId || game.league !== activeHighlight.league
      || !activeHighlight.demo && (!Array.isArray(game.highlights)
        || !Array.isArray(game.latestPlayOrder) && !Number.isFinite(game.latestPlaySequence)))) {
    basketballShot.stop();
  }
  if (activeHighlight && !activeHighlight.demo) {
    const stillValid = !payload.stale && !payload.gamecastUnavailable && game?.state === "live"
      && game.id === activeHighlight.gameId && game.league === activeHighlight.league && game.highlights?.some((event) =>
        event.id === activeHighlight.id && event.phase === activeHighlight.phase
        && event.kind === activeHighlight.kind && event.teamId === activeHighlight.teamId);
    const moved = activeHighlight.kind === "touchdown" && game.ball && (
      game.ball.percent !== activeHighlight.ballPercent || game.possessionTeamId !== activeHighlight.possessionTeamId);
    const timeoutEnded = activeHighlight.kind === "basketball-timeout"
      && game?.latestPlayOrder?.at(-1) !== activeHighlight.id;
    if (!stillValid || moved || timeoutEnded) hideHighlight();
    else if (["touchdown", "field-goal", "basketball-score", "basketball-three-pointer", "basketball-dunk", "basketball-free-throw"].includes(activeHighlight.kind)) {
      document.querySelector("#highlight-detail").textContent = highlightDetail(activeHighlight, game);
    }
  }
  const event = highlightTracker.observe(payload);
  if (event) {
    showHighlight(event, game);
    if (game.sport === "basketball" && ["basketball-score", "basketball-three-pointer", "basketball-dunk", "basketball-free-throw"].includes(event.kind)
        && isMadeBasketballShot(event, game)) {
      const geometry = basketballShotGeometry(game.plays.find((play) => play.id === event.id), game);
      if (geometry) basketballShot.start({ geometry, goal: basketballGoals[geometry.side] });
    }
  }
  if (previewPending && game) {
    const noPenaltyYards = previewPending === "penalty-no-yards";
    const kind = noPenaltyYards ? "penalty" : previewPending;
    previewPending = null;
    if (Object.hasOwn(HIGHLIGHT_LABELS, kind)) {
      const event = kind === "penalty"
        ? { kind, teamId: null, penaltyType: noPenaltyYards ? "False Start" : "Defensive Pass Interference",
          penaltyYards: noPenaltyYards ? null : 15 }
        : { kind, teamId: game.selectedTeam.id, detail: `Score returns after ${highlightDuration(kind) / 1000} seconds` };
      showHighlight(event, game, true);
      if (!payload.stale && !payload.gamecastUnavailable && game.sport === "basketball"
          && ["basketball-score", "basketball-three-pointer", "basketball-dunk", "basketball-free-throw"].includes(kind)) {
        const play = game.plays?.findLast((play) => play.teamId === event.teamId && basketballShotGeometry(play, game));
        const geometry = basketballShotGeometry(play, game);
        if (geometry) basketballShot.start({ geometry, goal: basketballGoals[geometry.side] });
      }
    }
  }
}

const elements = {
  panel: document.querySelector(".score-panel"),
  gameLabel: document.querySelector("#game-label"),
  gameStatus: document.querySelector("#game-status"),
  gameStatusText: document.querySelector("#game-status-text"),
  gameDetail: document.querySelector("#game-detail"),
  gameClock: document.querySelector("#game-clock"),
  gameVenue: document.querySelector("#game-venue"),
  nextOpponent: document.querySelector("#next-opponent"),
  nextDetail: document.querySelector("#next-detail"),
  feedDot: document.querySelector("#feed-dot"),
  feedLabel: document.querySelector("#feed-label"),
  refreshButton: document.querySelector("#refresh-button"),
};

function formatKickoff(value, options) {
  if (!value) return "TIME TBD";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "TIME TBD";
  return new Intl.DateTimeFormat("en-US", { timeZone, ...options }).format(date);
}

function formatDate(value) {
  return formatKickoff(value, { weekday: "short", month: "short", day: "numeric" }).toUpperCase();
}

function formatTime(value) {
  return formatKickoff(value, { hour: "numeric", minute: "2-digit" }).toUpperCase();
}

function kickoffText(game) {
  // ESPN's TBD timestamps are date placeholders; converting them to Central
  // can incorrectly display the previous calendar day.
  if (game.timeTbd) {
    const day = new Date(`${game.kickoffAt?.slice(0, 10)}T12:00:00Z`);
    return Number.isNaN(day.getTime()) ? "DATE / TIME TBD" : `${formatDate(day)} · TIME TBD`;
  }
  return `${formatDate(game.kickoffAt)} · ${formatTime(game.kickoffAt)}`;
}

function logoCandidates(team) {
  return [...new Set([team?.defaultLogo, team?.logo, ...(team?.logos ?? [])].filter(Boolean))];
}

function setTeamLogo(container, team) {
  container.replaceChildren();
  if (!uiLogoCandidates(team).length) {
    container.textContent = team.abbreviation;
    return;
  }
  const image = document.createElement("img");
  image.alt = `${team.name} logo`;
  const fallback = document.createElement("span");
  fallback.textContent = team.abbreviation;
  bindThemeLogo(image, team, {
    document,
    onUnavailable: () => { fallback.hidden = false; },
    onAvailable: () => { fallback.hidden = true; },
  });
  container.append(image, fallback);
}

function updateBrand(payload) {
  const team = payload.team;
  const basketball = ["nba", "mens-college-basketball", "womens-college-basketball"].includes(payload.league);
  timeZone = payload.timeZone ?? "America/Chicago";
  selectedTeamId = team.id;
  document.title = `${team.name} ${basketball ? "Basketball" : "Football"} Scoreboard`;
  document.querySelector(".mount").classList.toggle("is-basketball", basketball);
  document.querySelector(".basketball-court").dataset.league = payload.league;
  document.querySelector(".mount").setAttribute("aria-label", `${team.name} ${basketball ? "basketball" : "football"} scoreboard`);
  document.querySelector(".mount h1").textContent = `${basketball ? "Basketball" : "Football"} scoreboard`;
  document.querySelector(".field-wrap").setAttribute("aria-label", basketball ? "Basketball court illustration" : "Football field illustration");
  document.querySelector(".play-panel").setAttribute("aria-label", basketball ? "Basketball play-by-play" : "Drive history and play-by-play");
  document.documentElement.style.setProperty("--team-color", team.color);
  document.querySelector(".countdown-label").textContent = basketball ? "UNTIL TIPOFF" : "UNTIL KICKOFF";
}

function fitEndzoneLabels() {
  const labels = [...document.querySelectorAll(".endzone-text text")];
  // Measure untransformed glyphs again when the local font finishes loading.
  for (const label of labels) label.removeAttribute("transform");
  const layout = endzoneTextLayout(labels.map((label) => label.getBBox()));
  labels.forEach((label, index) => {
    const fit = layout[index];
    if (fit) label.setAttribute("transform", `matrix(${fit.scale} 0 0 ${fit.scale} ${fit.x} ${fit.y})`);
  });
}

document.fonts.load('400 100px "Graduate"').then(fitEndzoneLabels).catch(() => {});

function updateField(game) {
  basketballShotChart.update(game);
  const home = game.homeAway === "home" ? game.selectedTeam : game.opponent;
  const away = game.homeAway === "home" ? game.opponent : game.selectedTeam;
  const field = document.querySelector(".field-wrap");
  const homeBranding = fieldBranding(home);
  const awayBranding = fieldBranding(away, home);
  field.style.setProperty("--home-color", homeBranding.color);
  field.style.setProperty("--away-color", awayBranding.color);
  field.style.setProperty("--home-ink", homeBranding.ink);
  field.style.setProperty("--away-ink", awayBranding.ink);
  if (game.sport === "basketball") {
    document.querySelector(".basketball-court").dataset.league = game.league;
    const logo = document.querySelector("#court-logo");
    const fallback = document.querySelector("#court-logo-fallback");
    const logos = logoCandidates(home);
    let index = 0;
    fallback.textContent = logos.length ? "" : home.abbreviation;
    logo.onerror = () => {
      if (++index < logos.length) logo.setAttribute("href", logos[index]);
      else { logo.removeAttribute("href"); fallback.textContent = home.abbreviation; }
    };
    if (logos.length) logo.setAttribute("href", logos[0]);
    else logo.removeAttribute("href");
    document.querySelector("#court-play-marker").setAttribute("visibility", "hidden");
    updateBallMarkers(game);
    return;
  }
  for (const [selector, text] of [["#endzone-school", away.mascot], ["#endzone-mascot", home.mascot]]) {
    const label = document.querySelector(selector);
    label.textContent = text.toUpperCase();
  }
  fitEndzoneLabels();
  const logo = document.querySelector("#field-logo");
  const fallback = document.querySelector("#field-logo-fallback");
  const logos = logoCandidates(home);
  fallback.textContent = logos.length ? "" : home.abbreviation;
  let logoIndex = 0;
  logo.onerror = () => {
    if (++logoIndex < logos.length) logo.setAttribute("href", logos[logoIndex]);
    else { fallback.textContent = home.abbreviation; logo.removeAttribute("href"); }
  };
  if (logos.length) logo.setAttribute("href", logos[0]);
  else logo.removeAttribute("href");
  const conference = game.league === "college-football" ? game.fieldConference : null;
  const conferenceLogos = conference?.logos ?? [];
  for (const selector of ["#field-conference-left", "#field-conference-right"]) {
    const mark = document.querySelector(selector);
    let index = 0;
    mark.setAttribute("visibility", conferenceLogos.length ? "visible" : "hidden");
    mark.setAttribute("aria-label", `${conference?.name ?? "Home conference"} logo`);
    mark.onerror = () => {
      if (++index < conferenceLogos.length) mark.setAttribute("href", conferenceLogos[index]);
      else { mark.removeAttribute("href"); mark.setAttribute("visibility", "hidden"); }
    };
    if (conferenceLogos.length) mark.setAttribute("href", conferenceLogos[0]);
    else mark.removeAttribute("href");
  }
  updateBallMarkers(game);
}

function updateBallMarkers(game) {
  const home = game.homeAway === "home" ? game.selectedTeam : game.opponent;
  const away = game.homeAway === "home" ? game.opponent : game.selectedTeam;
  const lineToGain = document.querySelector("#first-down-marker");
  const redzone = document.querySelector("#redzone-tint");
  const inRedzone = Boolean(game.ball && ((game.ball.direction === "left" && game.ball.percent <= 20)
    || (game.ball.direction === "right" && game.ball.percent >= 80)));
  redzone.setAttribute("visibility", inRedzone ? "visible" : "hidden");
  redzone.setAttribute("x", game.ball?.direction === "left" ? "104" : "737.6");
  const hasLineToGain = game.ball && Number.isFinite(game.ball.firstDownPercent);
  lineToGain.setAttribute("visibility", hasLineToGain ? "visible" : "hidden");
  const isFourthDown = /^4th\b/i.test(game.ball?.downDistance ?? "");
  lineToGain.classList.toggle("is-fourth-down", isFourthDown);
  if (hasLineToGain) lineToGain.style.transform = `translateX(${104 + game.ball.firstDownPercent * 7.92}px)`;
  const pin = document.querySelector("#possession-pin");
  const team = game.state === "live" && game.ball
    ? [home, away].find((candidate) => candidate.id === game.possessionTeamId) : null;
  pin.setAttribute("visibility", team ? "visible" : "hidden");
  const pinLogo = document.querySelector("#possession-pin-logo");
  const pinFallback = document.querySelector("#possession-pin-fallback");
  const logos = logoCandidates(team);
  let pinLogoIndex = 0;
  pinFallback.textContent = logos.length ? "" : team?.abbreviation ?? "";
  function showPinLogo(url) {
    if (pinLogo.getAttribute("href") !== url) {
      pinLogo.removeAttribute("filter");
      pinLogo.setAttribute("href", url);
    }
    logoNeedsOutline(url).then((white) => {
      if (pinLogo.getAttribute("href") !== url) return;
      if (white) pinLogo.setAttribute("filter", "url(#pin-logo-outline)");
      else pinLogo.removeAttribute("filter");
    });
  }
  pinLogo.onerror = () => {
    if (++pinLogoIndex < logos.length) showPinLogo(logos[pinLogoIndex]);
    else {
      pinFallback.textContent = team?.abbreviation ?? "";
      pinLogo.removeAttribute("href");
      pinLogo.removeAttribute("filter");
    }
  };
  if (logos.length) showPinLogo(logos[0]);
  else { pinLogo.removeAttribute("href"); pinLogo.removeAttribute("filter"); }
  if (game.ball) {
    const possession = document.createElement("span");
    possession.className = "possession-team";
    possession.textContent = game.ball.possession;
    const down = document.createElement("span");
    down.className = "down-distance";
    down.textContent = game.ball.downDistance?.split(/\s+at\s+/i)[0] ?? "Ball position";
    down.classList.toggle("is-fourth-down", isFourthDown);
    const position = game.ball.label ?? (game.ball.percent === 50 ? "50-yard line"
      : game.ball.percent < 50 ? `${away.abbreviation} ${game.ball.percent}` : `${home.abbreviation} ${100 - game.ball.percent}`);
    const pause = game.ballHeld && /timeout/i.test(game.fieldContext?.lastPlayType ?? "") ? "TIMEOUT · " : "";
    document.querySelector("#ball-detail").replaceChildren(pause, possession, " · ", down, ` · ${position}`);
  } else {
    document.querySelector("#ball-detail").textContent = game.sport === "basketball" && game.state !== "scheduled"
      ? game.state === "live" ? "Game in progress" : "Basketball court · play-by-play below"
      : game.state === "live" && game.period === 2 && /halftime/i.test(game.status)
        ? "Halftime · awaiting second-half kickoff" : ballPositionFallback(game);
  }

}

function updateFootballMarker(game, { hidden = false } = {}) {
  const visibility = !hidden && game.ball ? "visible" : "hidden";
  for (const selector of ["#football-marker", "#ball-marker"]) {
    const marker = document.querySelector(selector);
    // No hide/show cycle or transform reset when an incompletion keeps the spot.
    if (marker.getAttribute("visibility") !== visibility) marker.setAttribute("visibility", visibility);
    if (game.ball) {
      const transform = `translateX(${104 + game.ball.percent * 7.92}px)`;
      if (marker.style.transform !== transform) marker.style.transform = transform;
    }
  }
}

// Retain the original storage key for existing panel preferences.
const PLAY_VIEW_KEY = "scoreboard-final-play-view";
let replayMode = false;
let playView = "plays";
try { if (localStorage.getItem(PLAY_VIEW_KEY) === "upcoming") playView = "upcoming"; }
catch { /* Keep the in-memory preference when storage is unavailable. */ }

function showUpcomingFavorites(game) {
  return !replayMode && (game?.state === "scheduled" || (["live", "final"].includes(game?.state) && playView === "upcoming"));
}

function renderUpcomingFavorites() {
  if (document.querySelector("#favorite-upcoming").hidden) return;
  const schedules = { ...favoriteSchedulesByKey };
  // The active feed can update a game before the shared schedule refreshes.
  // Include its next matchup as well, without discarding other schedule games.
  if (lastPayload && !lastPayload.stale) {
    for (const team of favoriteTeams) {
      const saved = schedules[team.key];
      if (Date.parse(saved?.refreshedAt) > Date.parse(lastPayload.refreshedAt)) continue;
      const games = [lastPayload.spotlight, lastPayload.nextGame].filter((game) => game
        && game.league === team.key.split(":")[0] && belongsTo(game, favoriteTeam(team)));
      if (!games.length) continue;
      const ids = new Set(games.map((game) => `${game.league}:${game.id}`));
      schedules[team.key] = { ...saved, games: [...games,
        ...(saved?.games ?? []).filter((game) => !ids.has(`${game.league}:${game.id}`))] };
    }
  }
  const content = document.querySelector("#favorite-upcoming");
  const scroll = content.scrollTop;
  renderFavoriteUpcoming(document.querySelector("#favorite-upcoming-list"), favoriteUpcomingGames(favoriteTeams, schedules),
    { document, kickoffText, selectedGame: lastPayload?.spotlight });
  content.scrollTop = scroll;
}

function renderDrives(game) {
  const key = `${game.league}:${game.id}`;
  if (key !== driveGameId) { driveGameId = key; selectedDriveId = null; }
  const drives = game.drives ?? [];
  if (selectedDriveId && !drives.some((drive) => drive.id === selectedDriveId)) selectedDriveId = null;
  const selected = drives.find((drive) => drive.id === selectedDriveId) ?? drives.at(-1);
  if (selected && selected.id !== drives.at(-1)?.id) {
    // The pin's explicit SVG visibility overrides its hidden parent marker.
    for (const selector of ["#ball-marker", "#possession-pin", "#first-down-marker", "#redzone-tint"]) {
      document.querySelector(selector).setAttribute("visibility", "hidden");
    }
  }
  const animation = renderFieldDrive(game, selected);
  const playId = game.fieldContext?.lastPlayId ?? game.latestPlayOrder?.at(-1);
  const startGame = { ...game, ball: animation ? { ...game.ball, percent: animation.start } : null };
  ballPlacement.update({
    key: `${game.league}:${game.id}:${game.homeAway}:${selected?.id}:${playId}`,
    game, startGame,
    animation: animation?.playId === playId ? animation : null,
    visible: (!selected || selected.id === drives.at(-1)?.id)
      && !document.querySelector(".field-wrap").classList.contains("is-feed-delayed"),
    reducedMotion: reducedMotion.matches,
  });
  const upcoming = showUpcomingFavorites(game);
  const viewToggle = document.querySelector("#final-view-toggle");
  viewToggle.hidden = replayMode || !["live", "final"].includes(game.state);
  viewToggle.textContent = upcoming ? "Play-by-Play" : "Upcoming Games";
  document.querySelector("#favorite-upcoming").hidden = !upcoming;
  document.querySelector("#drive-content").hidden = upcoming;
  document.querySelector(".play-panel").setAttribute("aria-label", upcoming ? "Favorites upcoming games"
    : game.sport === "basketball" ? "Basketball play-by-play" : "Drive history and play-by-play");
  if (upcoming) {
    document.querySelector("#plays-heading").textContent = "FAVORITES UPCOMING";
    document.querySelector("#drive-current").hidden = true;
    document.querySelector("#drive-title").hidden = true;
    document.querySelector("#drive-summary").textContent = "";
    document.querySelector("#drive-history").hidden = true;
    renderedDriveId = renderedLastPlayId = null;
    renderUpcomingFavorites();
    return;
  }
  const index = drives.indexOf(selected);
  const history = document.querySelector("#drive-history");
  const driveList = document.querySelector("#drive-list");
  history.hidden = drives.length === 0;
  driveList.replaceChildren();
  document.querySelector("#drive-count").textContent = drives.length ? `· ${drives.length}` : "";
  for (const [position, drive] of drives.entries()) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.driveId = drive.id;
    button.className = "drive-item";
    button.setAttribute("aria-pressed", String(drive.id === selected?.id));
    const title = document.createElement("strong");
    title.textContent = `${drive.team} · ${drive.result ?? (position === drives.length - 1 && game.state === "live" ? "IN PROGRESS" : "DRIVE")}`;
    const detail = document.createElement("span");
    detail.textContent = driveSummaryLabel(drive);
    button.append(title, detail);
    driveList.prepend(button);
  }
  document.querySelector("#drive-current").hidden = !selected || index === drives.length - 1;
  document.querySelector("#plays-heading").textContent = game.sport === "basketball" ? "PLAY-BY-PLAY" : selected
    ? index === drives.length - 1 ? (game.state === "live" ? "CURRENT DRIVE" : "LAST DRIVE") : "PREVIOUS DRIVE"
    : game.state === "final" ? "LAST PLAYS · COMPLETED GAME" : "RECENT PLAYS";
  const title = document.querySelector("#drive-title");
  title.hidden = !selected || index === drives.length - 1;
  title.textContent = title.hidden ? "" : `${selected.team} · ${selected.result ?? "DRIVE"}`;
  document.querySelector("#drive-summary").textContent = driveSummaryLabel(selected);
  const list = document.querySelector("#recent-plays");
  const content = document.querySelector("#drive-content");
  const sameDrive = selected?.id === renderedDriveId;
  const oldScroll = content.scrollTop;
  const browsingHistory = oldScroll > Math.max(0, list.offsetTop + list.offsetHeight - content.clientHeight) + 12;
  const newPlay = selected?.plays.at(-1)?.id !== renderedLastPlayId;
  list.replaceChildren();
  const plays = selected ? [...selected.plays].reverse()
    : game.sport === "basketball" ? [...(game.plays ?? [])].reverse() : game.plays ?? [];
  for (const play of plays) {
    const item = document.createElement("li");
    item.dataset.playId = play.id;
    const time = document.createElement("span");
    const period = game.sport === "basketball" ? play.periodLabel?.toUpperCase()
      ?? (game.league === "mens-college-basketball" ? play.period > 2 ? `OT${play.period - 2}` : `H${play.period ?? "—"}`
        : play.period > 4 ? `OT${play.period - 4}` : `Q${play.period ?? "—"}`)
      : play.period > 4 ? `OT${play.period - 4}` : `Q${play.period ?? "—"}`;
    time.textContent = `${period} · ${play.clock ?? "—"}${game.sport === "basketball" ? "" : playDownDistance(play)}`;
    const text = document.createElement("span");
    const description = document.createElement("span");
    description.className = "play-description";
    description.textContent = /^END QUARTER 2\.?$/i.test(play.text.trim()) ? "HALFTIME" : play.text;
    text.append(description);
    if (play.penalty) {
      const badge = document.createElement("b");
      badge.className = "penalty-badge";
      badge.textContent = `FLAG · ${play.penalty}`;
      text.prepend(badge);
      item.classList.add("penalty-play");
    }
    item.classList.toggle("scoring-play", play.scoring);
    const scoringColor = scoringPlayColor(game, play);
    if (scoringColor) item.style.setProperty("--scoring-team-color", scoringColor);
    item.append(time, text);
    list.append(item);
  }
  if (!list.children.length) {
    const item = document.createElement("li");
    item.textContent = game.state === "scheduled" ? "Play-by-play begins at kickoff." : "Play-by-play unavailable. Scores will continue updating.";
    list.append(item);
  }
  content.scrollTop = sameDrive && (selectedDriveId || !newPlay || browsingHistory) ? oldScroll : 0;
  renderedDriveId = selected?.id ?? null;
  renderedLastPlayId = selected?.plays.at(-1)?.id ?? null;
}

document.querySelector("#final-view-toggle").addEventListener("click", () => {
  if (replayMode || !["live", "final"].includes(displayedGame?.state)) return;
  playView = playView === "upcoming" ? "plays" : "upcoming";
  try { localStorage.setItem(PLAY_VIEW_KEY, playView); }
  catch { /* The preference still lasts for this page. */ }
  renderDrives(displayedGame);
});

document.querySelector("#drive-current").addEventListener("click", () => {
  selectedDriveId = null;
  if (displayedGame) { updateField(displayedGame); renderDrives(displayedGame); }
});
reducedMotion.addEventListener("change", () => {
  if (reducedMotion.matches) basketballShot.stop();
  if (displayedGame) renderDrives(displayedGame);
});
document.querySelector("#drive-list").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-drive-id]");
  if (!button || !displayedGame?.drives?.some((drive) => drive.id === button.dataset.driveId)) return;
  selectedDriveId = button.dataset.driveId === displayedGame.drives.at(-1).id ? null : button.dataset.driveId;
  updateField(displayedGame);
  renderDrives(displayedGame);
});

function updatePossession(game) {
  const branding = possessionBranding(game);
  const detail = document.querySelector("#ball-detail");
  detail.style.setProperty("--possession-color", branding.color);
  detail.style.setProperty("--possession-ink", branding.ink);
  const home = game?.homeAway === "home" ? game.selectedTeam : game?.opponent;
  const away = game?.homeAway === "home" ? game.opponent : game?.selectedTeam;
  for (const [side, team] of [["home", home], ["away", away]]) {
    const football = document.querySelector(`#${side}-possession`);
    football.toggleAttribute("hidden", !team || game?.state !== "live" || game.possessionTeamId !== team.id);
    football.setAttribute("aria-label", `${team?.location ?? side} has possession`);
  }
}

function statusLabel(game) {
  if (game.state === "live") return "LIVE";
  if (game.state === "final") return "FINAL";
  if (game.state === "scheduled") return "UPCOMING";
  return game.status.toUpperCase();
}

function setStatus(game) {
  const label = statusLabel(game);
  elements.gameStatusText.textContent = label;
  elements.gameStatus.classList.toggle("is-live", game.state === "live");
  elements.gameStatus.classList.toggle("is-upcoming", game.state === "scheduled");
}

let lastGameState = null;

function rankedName(team) {
  const rank = Number.isInteger(team.rank) && team.rank >= 1 && team.rank <= 25 ? `#${team.rank} ` : "";
  return `${rank}${team.location ?? team.shortName}`;
}

function renderTeam(side, team, league) {
  document.querySelector(`#${side}-team`).dataset.teamId = team.id;
  document.querySelector(`#${side}-team`).classList.toggle("is-selected", team.id === selectedTeamId);
  const name = document.querySelector(`#${side}-name`);
  const basketball = ["nba", "mens-college-basketball", "womens-college-basketball"].includes(league);
  name.textContent = league === "nfl" || basketball ? team.name ?? rankedName(team) : rankedName(team);
  name.title = team.rank ? team.rankSource ?? "ESPN event ranking" : "";
  const record = document.querySelector(`#${side}-record`);
  record.textContent = teamRecordLabel(team, league);
  record.title = league === "nfl" && team.divisionStanding
    ? "Current division standing from ESPN; matchup record shown when available"
    : league === "nba" && team.conferenceStanding
      ? "Current conference standing from ESPN; matchup record shown when available" : "";
  document.querySelector(`#${side}-score`).textContent = team.score ?? "—";
  setTeamLogo(document.querySelector(`#${side}-seal`), team);
}

function renderPredictor(predictor, game, { includeSource = true } = {}) {
  const live = game?.state === "live";
  const label = live ? "Win probability" : "Win chance";
  const prediction = live ? game.liveWinProbability : game?.matchupPredictor;
  const chanceGame = live ? { ...game, matchupPredictor: prediction } : game;
  const teams = winChanceTeams(chanceGame);
  if (!teams) {
    predictor.textContent = game ? `${label}: unavailable` : `${label}: no game listed`;
    return;
  }
  const labels = teams.map(({ text, color, ink }) => {
    const label = document.createElement("span");
    label.textContent = text;
    if (color) {
      label.className = "win-chance-favorite";
      label.style.setProperty("--win-chance-color", color);
      label.style.setProperty("--win-chance-ink", ink);
    }
    return label;
  });
  predictor.replaceChildren(`${label}: `, labels[0], " · ", labels[1], ...(includeSource && !live ? [` · ${prediction.source}`] : []));
}

function renderNextDetails(game) {
  renderPredictor(document.querySelector("#next-predictor"), game, { includeSource: false });
  if (!game) {
    document.querySelector("#next-detail").replaceChildren();
    return;
  }

  const detail = document.querySelector("#next-detail");
  const kickoff = document.createElement("span");
  kickoff.textContent = kickoffText(game);
  const divider = document.createElement("span");
  divider.className = "meta-divider";
  divider.textContent = "·";
  const broadcast = document.createElement("span");
  broadcast.className = "broadcast-badge";
  broadcast.textContent = game.broadcasts?.join(" / ") || "TBD";
  broadcast.title = broadcast.textContent;
  detail.replaceChildren(kickoff, divider, broadcast);
}

function renderLeaders(game, demo = false, hasNextMatchup = false) {
  // Historical basketball summaries only supply final box scores; do not show
  // empty leader cards (or reveal those final totals before the last play).
  const visible = !(demo && game?.sport === "basketball") && showGameLeaders(game, demo);
  document.querySelector(".next-game").hidden = visible && !hasNextMatchup;
  const section = document.querySelector("#game-leaders");
  section.hidden = !visible;
  const leaderPredictor = document.querySelector("#leader-predictor");
  // The footer already owns the relevant predictor. Never repeat the completed
  // game's obsolete pregame odds beside the next matchup.
  leaderPredictor.hidden = true;
  const list = document.querySelector("#leader-list");
  list.replaceChildren();
  if (!visible) return;
  const [away, home] = leaderCardTeams(game);
  for (const { category, leaders } of game.leaders ?? []) {
    const basketball = game.sport === "basketball";
    const card = document.createElement("section");
    card.className = "leader-card";
    const label = document.createElement("h3");
    label.className = "leader-category";
    label.textContent = (basketball ? { points: "Points", assists: "Assists", rebounds: "Rebounds" }
      : { passingYards: "Passing", rushingYards: "Rushing", receivingYards: "Receiving" })[category] ?? category;
    card.setAttribute("aria-label", `${label.textContent} leaders`);
    card.append(label);
    for (const [side, team] of [away, home].entries()) {
      const leader = leaders.find((item) => item.teamId === team.id);
      const cell = document.createElement("div");
      cell.className = "leader-cell";
      cell.dataset.side = side === 0 ? "away" : "home";
      cell.setAttribute("aria-label", `${team.name} · ${side === 0 ? "Away" : "Home"}`);
      const teamIdentity = document.createElement("div");
      teamIdentity.className = "leader-team";
      const teamLogo = document.createElement("span");
      teamLogo.className = "leader-team-logo";
      setTeamLogo(teamLogo, team);
      teamIdentity.append(teamLogo);
      const portrait = document.createElement("span");
      portrait.className = "leader-portrait";
      portrait.textContent = leader?.name?.[0] ?? "—";
      if (leader?.headshot) {
        const image = document.createElement("img");
        image.alt = "";
        image.src = leader.headshot;
        image.onerror = () => image.remove();
        portrait.append(image);
      }
      const name = document.createElement("div");
      name.className = "leader-name";
      name.textContent = leader?.shortName ?? "Stats unavailable";
      const position = document.createElement("span");
      position.className = "leader-position";
      position.textContent = leader?.position ?? "";
      const attempts = document.createElement("span");
      attempts.className = "leader-metric";
      attempts.textContent = basketball ? "" : leader?.attempts ?? "—";
      const yards = document.createElement("span");
      yards.className = "leader-metric";
      yards.textContent = basketball
        ? `${leader?.displayValue ?? leader?.value ?? "—"} ${{ points: "PTS", assists: "AST", rebounds: "REB" }[category]}`
        : `${leader?.yards ?? leader?.value?.match(/\b(\d+)\s+YDS?\b/i)?.[1] ?? "—"} YDS`;
      const touchdowns = document.createElement("span");
      touchdowns.className = "leader-metric";
      touchdowns.textContent = basketball ? leader?.summary ?? ""
        : `${leader?.touchdowns ?? "—"} TD`;
      const extras = document.createElement("span");
      extras.className = "leader-extras";
      extras.textContent = basketball ? "" : [leader?.interceptions > 0 ? `${leader.interceptions} INT` : null,
        leader?.fumbles > 0 ? `${leader.fumbles} FUM` : null].filter(Boolean).join(" · ");
      yards.classList.add("leader-yards");
      const identity = document.createElement("div");
      identity.className = "leader-identity";
      identity.append(name, position);
      const stats = document.createElement("div");
      stats.className = "leader-stats";
      stats.append(attempts, yards, touchdowns, extras);
      const details = document.createElement("div");
      details.className = "leader-details";
      details.append(identity, stats);
      cell.append(teamIdentity, portrait, details);
      card.append(cell);
    }
    list.append(card);
  }
}

function matchupTeamName(team) {
  const fullName = team?.name ?? [team?.location, team?.mascot].filter(Boolean).join(" ");
  return fullName || team?.shortName || "Unknown team";
}

function updateGame(game, nextGame, demo = false) {
  displayedGame = game;
  updateCountdown();
  lastGameState = game?.state ?? null;
  elements.gameClock.hidden = true;
  elements.gameClock.textContent = "";
  elements.gameClock.ariaLabel = game?.sport === "basketball" ? "Period and game clock" : "Quarter and game clock";
  updatePossession(game);
  const featuredGame = game && game.state !== "final" ? game : nextGame;
  document.querySelector(".next-label").textContent = demo && game?.sport === "basketball" ? "RECORDED GAME"
    : featuredGame === game && game ? "MATCHUP" : "NEXT UP";
  renderNextDetails(featuredGame);
  renderLeaders(game, demo, Boolean(featuredGame) && !demo);
  if (!game) {
    basketballShotChart.update(null);
    ballPlacement.reset();
    document.querySelector("#football-marker").setAttribute("visibility", "hidden");
    renderFieldDrive({ league: "", id: "" }, null);
    elements.gameDetail.hidden = true;
    driveGameId = null;
    selectedDriveId = null;
    renderedDriveId = null;
    renderedLastPlayId = null;
    document.querySelector("#drive-history").hidden = true;
    document.querySelector("#favorite-upcoming").hidden = true;
    document.querySelector("#drive-content").hidden = false;
    document.querySelector("#final-view-toggle").hidden = true;
    document.querySelector("#plays-heading").textContent = "RECENT PLAYS";
    document.querySelector("#recent-plays").replaceChildren();
    elements.gameLabel.textContent = "SEASON SCHEDULE";
    elements.gameVenue.textContent = "No game is currently available";
    return;
  }

  const upcoming = game.state === "scheduled";
  elements.gameDetail.hidden = true;
  const isHome = game.homeAway === "home";

  elements.gameLabel.textContent = kickoffText(game);
  renderTeam("away", isHome ? game.opponent : game.selectedTeam, game.league);
  renderTeam("home", isHome ? game.selectedTeam : game.opponent, game.league);
  document.querySelector("#away-side").textContent = game.neutralSite ? "DESIGNATED AWAY" : "AWAY";
  document.querySelector("#home-side").textContent = game.neutralSite ? "DESIGNATED HOME" : "HOME";
  updateField(game);
  renderDrives(game);
  elements.gameVenue.textContent = game.venue ?? "VENUE TBD";
  document.querySelector("#game-broadcast").textContent = game.broadcasts?.join(" / ") || "TBD";
  document.querySelector("#game-broadcast").title = document.querySelector("#game-broadcast").textContent;

  if (game.state === "live") {
    const quarter = game.sport === "basketball"
      ? /halftime/i.test(game.status) ? "HALFTIME"
        : game.league === "mens-college-basketball" ? game.period > 2 ? `OT${game.period - 2}`
          : game.period === 1 ? "1ST HALF" : game.period === 2 ? "2ND HALF" : "LIVE"
          : game.period > 4 ? `OT${game.period - 4}` : game.period ? `Q${game.period}` : "LIVE"
      : game.period === 2 && /end (?:of )?(?:quarter )?2|halftime|end of (?:the )?(?:2nd|second) quarter|end of half/i.test(game.status)
        ? "HALFTIME" : game.period > 4 ? `OT${game.period - 4}` : game.period ? `Q${game.period}` : "LIVE";
    const period = document.createElement("span");
    period.className = "clock-period";
    period.textContent = quarter;
    elements.gameClock.replaceChildren(period);
    const breakTime = quarter === "HALFTIME" ? halftimeCountdown(game) : null;
    if (quarter === "HALFTIME") elements.gameClock.ariaLabel = breakTime === null ? "Halftime" : "Estimated time until second half";
    if (breakTime !== null || (quarter !== "HALFTIME" && game.clock)) {
      const clock = document.createElement("strong");
      clock.className = "clock-time";
      clock.textContent = breakTime ?? game.clock;
      const remaining = /^(\d{1,2}):([0-5]\d)$/.exec(game.clock ?? "");
      clock.classList.toggle("is-two-minute-warning", quarter !== "HALFTIME"
        && (game.period === 2 || game.period === 4) && remaining !== null
        && Number(remaining[1]) * 60 + Number(remaining[2]) <= 120);
      elements.gameClock.append(clock);
    }
    elements.gameClock.hidden = false;
    elements.gameDetail.textContent = "";
  } else if (upcoming) {
    elements.gameDetail.textContent = kickoffText(game);
  } else {
    elements.gameDetail.textContent = `${formatDate(game.kickoffAt)} · ${game.status.toUpperCase()}`;
  }

  setStatus(game);

  if (featuredGame) {
    const away = featuredGame.homeAway === "home" ? featuredGame.opponent : featuredGame.selectedTeam;
    const home = featuredGame.homeAway === "home" ? featuredGame.selectedTeam : featuredGame.opponent;
    elements.nextOpponent.textContent = `${matchupTeamName(away)} @ ${matchupTeamName(home)}`;
    elements.nextOpponent.title = elements.nextOpponent.textContent;
  } else if (upcoming) {
    elements.nextOpponent.textContent = "SCHEDULE LOADING";
    elements.nextDetail.textContent = "Check back for the next matchup";
  } else {
    elements.nextOpponent.textContent = "NO NEXT GAME LISTED";
    elements.nextDetail.textContent = "Waiting for schedule updates";
  }
}

function updateCountdown() {
  const countdown = kickoffCountdown(displayedGame);
  const container = document.querySelector("#kickoff-countdown");
  container.hidden = countdown === null;
  document.querySelector(".score-readout").hidden = countdown !== null;
  // The surrounding score panel is a live region; do not announce every second.
  if (countdown !== null) document.querySelector("#kickoff-countdown-value").textContent = countdown;
  if (displayedGame && document.querySelector("#favorite-upcoming").hidden !== !showUpcomingFavorites(displayedGame)) {
    renderDrives(displayedGame);
    updateBallMarkers(displayedGame);
  }
  if (displayedGame?.state === "live" && elements.gameClock.textContent.includes("HALFTIME")) {
    const remaining = halftimeCountdown(displayedGame);
    const clock = elements.gameClock.querySelector(".clock-time");
    if (clock && remaining !== null && !elements.gameClock.hidden) clock.textContent = remaining;
  }
}

function setFeedState(state, refreshedAt) {
  elements.feedDot.classList.toggle("is-stale", state === "stale");
  elements.feedDot.classList.toggle("is-error", state === "error");

  if (state === "fresh") {
    const time = formatKickoff(refreshedAt, { hour: "numeric", minute: "2-digit" });
    elements.feedLabel.textContent = `UPDATED ${time}`;
  } else if (state === "stale") {
    elements.feedLabel.textContent = "SHOWING LAST KNOWN SCORE";
  } else {
    elements.feedLabel.textContent = "SCORE FEED UNAVAILABLE";
  }
}

let refreshing = false;
let activeTeamKey = null;
const watchParams = new URLSearchParams(location.search);
const watchedGame = watchParams.has("game") ? { id: watchParams.get("game"), league: watchParams.get("league") } : null;
let watchedGameHold = null;
let favoriteHold = null;
let autoSelectedGameId = null;

function currentFavoriteStatus(payload, teams = favoriteTeams) {
  if (!payload?.spotlight || !activeTeamKey) return null;
  // Far-out selections can still have the previous final in the scoreboard
  // spotlight. Only the automatically selected game can complete this slot.
  if (autoSelectedGameId && String(payload.spotlight.id) !== autoSelectedGameId) return null;
  return favoriteGameStatuses(teams, [{
    league: payload.spotlight.league,
    // The active team's spotlight carries the current game's state. Do not
    // replace its just-final result with a much later schedule entry here.
    games: [payload.spotlight],
  }])[activeTeamKey] ?? null;
}

function updateFavoriteStatusFromPayload(payload) {
  if (payload?.stale || !payload?.refreshedAt || Date.parse(payload.refreshedAt) < (favoriteStatusTimes[activeTeamKey] ?? 0)) return;
  const status = currentFavoriteStatus(payload);
  if (status) {
    favoriteStatuses[activeTeamKey] = status;
    favoriteStatusTimes[activeTeamKey] = Date.parse(payload.refreshedAt);
    if (autoSelectedGameId) {
      // Once the spotlight catches up, normal displayed-game tracking takes
      // over; do not pin this game ID into subsequent weeks or reloads.
      autoSelectedGameId = null;
      const url = new URL(location.href);
      url.searchParams.delete("autoGame");
      history.replaceState(null, "", url.href);
    }
  }
  if (lastPayload) lastPayload.favoriteGames = Object.values(favoriteStatuses).filter(Boolean);
}

function maybeAutoSelectFavorite() {
  if (watchedGame || favoriteHold?.active || favoriteNavigationPending || !favoriteStatusesReady || favoriteTeams.length < 2 || !activeTeamKey) return;
  const nextKey = selectFavoriteKey({
    favorites: favoriteTeams,
    gamesByFavorite: favoriteStatuses,
    now: Date.now(),
    currentKey: activeTeamKey,
    countdownDays: getCountdownDays(),
  });
  if (!nextKey || nextKey === activeTeamKey) return;
  const url = new URL(location.href);
  url.searchParams.set("team", nextKey);
  const nextGameId = favoriteStatuses[nextKey]?.id;
  if (nextGameId) url.searchParams.set("autoGame", nextGameId);
  else url.searchParams.delete("autoGame");
  url.searchParams.delete("game");
  url.searchParams.delete("league");
  url.searchParams.delete("manual");
  favoriteNavigationPending = true;
  location.replace(url.href);
}

function setFavoriteTeams(teams) {
  favoriteTeams = Array.isArray(teams) ? [...teams] : [];
  favoriteRosterVersion++;
  favoriteStatuses = {};
  favoriteSchedulesByKey = {};
  favoriteStatusTimes = {};
  favoriteStatusDeadlines = {};
  favoriteStatusesReady = false;
  clearTimeout(favoriteStatusTimer);
  if (lastPayload) lastPayload.favoriteGames = [];
  renderUpcomingFavorites();
  if (activeTeamKey) void refreshFavoriteStatuses(true);
}

async function refreshFavoriteStatuses() {
  if (!favoriteTeams.length) {
    favoriteStatusesReady = true;
    return;
  }
  const version = favoriteRosterVersion;
  if (favoriteStatusRunningVersion === version) return;
  favoriteStatusRunningVersion = version;
  const teams = [...favoriteTeams];
  const due = teams.filter((team) => (favoriteStatusDeadlines[team.key] ?? 0) <= Date.now());
  await Promise.all(due.map(async (team) => {
    // Reserve this key before awaiting, including while other refreshes run.
    favoriteStatusDeadlines[team.key] = Infinity;
    try {
      const response = await fetch(`/api/favorite-games?team=${encodeURIComponent(team.key)}`, {
        cache: "no-store", signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) throw new Error("Favorite game status unavailable");
      const slate = await response.json();
      if (version !== favoriteRosterVersion) return;
      const previous = favoriteSchedulesByKey[team.key];
      if (!previous || !(Date.parse(previous.refreshedAt) > Date.parse(slate.refreshedAt))) {
        favoriteSchedulesByKey[team.key] = { ...slate, games: slate.games ?? previous?.games };
      }
      renderUpcomingFavorites();
      favoriteStatusDeadlines[team.key] = Math.max(Date.now() + 1000, Number(slate.nextRefreshAt) || Date.now() + 60_000);
      const observed = Date.parse(slate.refreshedAt);
      if (!slate.stale && Array.isArray(slate.games) && Number.isFinite(observed)
          && observed >= (favoriteStatusTimes[team.key] ?? 0)) {
        if (team.key === activeTeamKey) favoriteHold?.observeGames(slate.games);
        // Retain the automatic target, or the displayed game's just-final
        // transition, even when the schedule also contains a later game.
        favoriteStatuses[team.key] = statusFromFavoriteSchedule(team, slate, favoriteStatuses[team.key], activeTeamKey, autoSelectedGameId);
        favoriteStatusTimes[team.key] = observed;
        if (favoriteStatusesReady) maybeAutoSelectFavorite();
      }
    } catch {
      if (version === favoriteRosterVersion) {
        favoriteStatusDeadlines[team.key] = Date.now() + 60_000;
        favoriteSchedulesByKey[team.key] = { ...favoriteSchedulesByKey[team.key], stale: true };
        renderUpcomingFavorites();
      }
    }
  }));
  if (favoriteStatusRunningVersion === version) favoriteStatusRunningVersion = null;
  if (version !== favoriteRosterVersion) return;
  favoriteStatusesReady = true;
  updateFavoriteStatusFromPayload(lastPayload);
  maybeAutoSelectFavorite();
  clearTimeout(favoriteStatusTimer);
  const deadline = Math.min(...teams.map((team) => favoriteStatusDeadlines[team.key] ?? Date.now() + 60_000));
  favoriteStatusTimer = setTimeout(() => void refreshFavoriteStatuses(), Math.max(1000, deadline - Date.now()));
}

async function refreshScoreboard() {
  if (refreshing) return;
  refreshing = true;
  elements.refreshButton.classList.add("is-spinning");
  try {
    const query = `?countdownDays=${getCountdownDays()}${activeTeamKey ? `&team=${encodeURIComponent(activeTeamKey)}` : ""}`;
    const endpoint = watchedGame
      ? `/api/game?league=${encodeURIComponent(watchedGame.league ?? "")}&id=${encodeURIComponent(watchedGame.id)}&team=${encodeURIComponent(watchParams.get("team") ?? activeTeamKey ?? "")}`
      : `/api/scoreboard${query}`;
    const response = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(35_000) });
    const payload = await response.json();
    if (!response.ok) throw Object.assign(new Error(payload.error ?? "Score feed request failed"), { retryAt: payload.retryAt });

    lastPayload = payload;
    if (watchedGame) {
      watchedGameHold?.observe(payload);
    } else {
      favoriteHold?.observe(payload);
      updateFavoriteStatusFromPayload(payload);
      maybeAutoSelectFavorite();
    }
    document.querySelector(".field-wrap").classList.toggle("is-feed-delayed", Boolean(payload.stale || payload.gamecastUnavailable));
    updateBrand(payload);
    updateGame(ballPositionTracker.observe(payload), payload.nextGame);
    updateHighlights(payload);
    setFeedState(payload.stale ? "stale" : "fresh", payload.refreshedAt);
    if (payload.gamecastUnavailable) elements.feedLabel.textContent += " · GAMECAST UNAVAILABLE";
    if (payload.stale) {
      elements.gameClock.hidden = true;
      document.querySelector("#ball-marker").setAttribute("visibility", "hidden");
      document.querySelector("#football-marker").setAttribute("visibility", "hidden");
      document.querySelector("#first-down-marker").setAttribute("visibility", "hidden");
      updatePossession(null);
      document.querySelector("#ball-detail").textContent = lastGameState === "final" ? "FINAL" : "Feed delayed · last known score and plays";
      elements.gameStatusText.textContent = "FEED DELAYED";
      elements.gameStatus.classList.remove("is-live");
    }
    return { ok: !payload.stale, retryAt: payload.retryAt };
  } catch (error) {
    document.querySelector(".field-wrap").classList.add("is-feed-delayed");
    ballPositionTracker.reset();
    ballPlacement.reset();
    elements.gameClock.hidden = true;
    hideHighlight();
    highlightTracker.observe(null);
    setFeedState("error");
    elements.gameStatusText.textContent = "OFFLINE";
    elements.gameStatus.classList.remove("is-live", "is-upcoming");
    elements.gameDetail.textContent = "Can’t reach the score feed. Retrying automatically.";
    document.querySelector("#ball-marker").setAttribute("visibility", "hidden");
    document.querySelector("#football-marker").setAttribute("visibility", "hidden");
    document.querySelector("#first-down-marker").setAttribute("visibility", "hidden");
    updatePossession(null);
    document.querySelector("#ball-detail").textContent = lastGameState === "final" ? "FINAL" : "Offline · last known score and plays";
    return { ok: false, retryAt: error.retryAt };
  } finally {
    elements.panel.setAttribute("aria-busy", "false");
    elements.refreshButton.classList.remove("is-spinning");
    refreshing = false;
  }
}

async function startDriveDemo(basketball = false) {
  // Recorded games have no favorite schedules; keep their plays visible without
  // changing the saved preference used by the normal dashboard.
  replayMode = true;
  let frames = [];
  let index = 0;
  let paused = true;
  let timer;
  let loadId = 0;
  const controls = document.querySelector("#demo-controls");
  const toggle = document.querySelector("#demo-toggle");
  const next = document.querySelector("#demo-next");
  const previous = document.querySelector("#demo-previous");
  const gameSelect = document.querySelector("#demo-game");
  const speed = document.querySelector("#demo-speed");
  controls.hidden = false;
  for (const option of [...gameSelect.options]) {
    if (option.dataset.sport !== (basketball ? "basketball" : "football")) option.remove();
  }
  elements.refreshButton.hidden = true;
  elements.panel.setAttribute("aria-busy", "false");

  function schedule() {
    clearTimeout(timer);
    if (!paused && index < frames.length - 1) timer = setTimeout(() => { index++; render(); }, 5_000 / Number(speed.value));
  }

  function render() {
    hideHighlight();
    document.querySelector(".field-wrap").classList.remove("is-feed-delayed");
    const frame = frames[index];
    updateGame(frame.spotlight, null, true);
    if (frame.event) showHighlight(frame.event, frame.spotlight, true, 3_200 / Number(speed.value));
    elements.gameStatusText.textContent = "REPLAY";
    elements.gameStatus.classList.remove("is-live");
    elements.feedLabel.textContent = "RECORDED GAME · NOT LIVE";
    if (basketball) {
      elements.nextOpponent.textContent = gameSelect.selectedOptions[0].textContent;
      elements.nextDetail.textContent = "Historical play-by-play · 5 seconds per play at 1×";
      document.querySelector("#next-predictor").textContent = "Scores and plays are reconstructed from a completed game, not a saved live feed";
    } else if (frame.league !== "nfl") {
      elements.nextOpponent.textContent = gameSelect.selectedOptions[0].textContent;
      elements.nextDetail.textContent = "Historical play-by-play · 5 seconds per play at 1×";
      document.querySelector("#next-predictor").textContent = "Field position is inferred from each recorded play, not a saved live feed";
    }
    document.querySelector("#demo-step").textContent = `Play ${index + 1} / ${frames.length} · ${frame.caption}`;
    document.querySelector("#demo-step").title = frame.caption;
    document.querySelector("#demo-progress").max = frames.length;
    document.querySelector("#demo-progress").value = index + 1;
    if (index === frames.length - 1) paused = true;
    toggle.textContent = paused ? "Play" : "Pause";
    toggle.disabled = next.disabled = index === frames.length - 1;
    previous.disabled = index === 0;
    schedule();
  }

  async function loadGame() {
    const requestId = ++loadId;
    clearTimeout(timer);
    ballPlacement.reset();
    paused = true;
    hideHighlight();
    toggle.disabled = next.disabled = previous.disabled = true;
    document.querySelector("#demo-step").textContent = "Loading recorded game…";
    const key = gameSelect.value;
    try {
      const response = await fetch(`/api/demo?game=${key}`);
      if (!response.ok) throw new Error("Replay unavailable");
      const loaded = await response.json();
      if (requestId !== loadId) return;
      frames = loaded;
      index = 0;
      driveGameId = null;
      selectedDriveId = null;
      renderedDriveId = null;
      renderedIllustrationKey = null;
      renderedIllustratedPlayId = null;
      updateBrand(frames[0]);
      document.title = `Game Replay · ${frames[0].team.name} ${basketball ? "Basketball" : "Football"} Scoreboard`;
      render();
    } catch {
      if (requestId !== loadId) return;
      document.querySelector("#demo-step").textContent = "Replay unavailable. Choose a game to retry.";
      elements.feedLabel.textContent = "RECORDED GAME UNAVAILABLE";
    }
  }

  toggle.addEventListener("click", () => {
    paused = !paused;
    toggle.textContent = paused ? "Play" : "Pause";
    schedule();
  });
  previous.addEventListener("click", () => {
    paused = true;
    index = Math.max(0, index - 1);
    selectedDriveId = null;
    render();
  });
  next.addEventListener("click", () => {
    paused = true;
    index = Math.min(index + 1, frames.length - 1);
    selectedDriveId = null;
    render();
  });
  document.querySelector("#demo-restart").addEventListener("click", () => { if (!frames.length) return; index = 0; paused = true; selectedDriveId = null; render(); });
  speed.addEventListener("change", schedule);
  gameSelect.addEventListener("change", () => {
    const url = new URL(location.href);
    url.searchParams.set("game", gameSelect.value);
    history.replaceState(null, "", url);
    loadGame();
  });
  const requested = new URLSearchParams(location.search).get("game");
  gameSelect.value = basketball ? ["ncaam", "ncaaw"].includes(requested) ? requested : "nba" : requested === "college" ? "college" : "nfl";
  loadGame();
}

async function startCountdownDemo() {
  const banner = document.querySelector("#countdown-demo");
  banner.hidden = false;
  elements.refreshButton.hidden = true;
  try {
    // Reuse the bundled Cowboys–Eagles matchup, but never show its recorded
    // result or plays as if they were part of an upcoming game.
    const response = await fetch("/api/demo?game=nfl");
    if (!response.ok) throw new Error("Sample game unavailable");
    const [frame] = await response.json();
    if (!frame) throw new Error("Sample game unavailable");
    const game = { ...frame.spotlight,
      state: "scheduled", status: "Scheduled", kickoffAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      timeTbd: false, period: null, clock: null, possessionTeamId: null,
      ball: null, ballHeld: false, fieldContext: null, drives: [], plays: [], highlights: [], leaders: [],
      matchupPredictor: null,
      selectedTeam: { ...frame.spotlight.selectedTeam, score: null },
      opponent: { ...frame.spotlight.opponent, score: null },
    };
    const key = `${game.league}:${game.selectedTeam.id}`;
    favoriteTeams = [{ ...frame.team, key }];
    favoriteSchedulesByKey = { [key]: { games: [game] } };
    updateBrand(frame);
    document.title = `Countdown Preview · ${frame.team.name} Football Scoreboard`;
    updateGame(game, game);
    elements.feedLabel.textContent = "SAMPLE MATCHUP · NOT LIVE";
    window.setInterval(updateCountdown, 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) updateCountdown(); });
  } catch {
    elements.feedLabel.textContent = "SAMPLE GAME UNAVAILABLE";
    banner.querySelector("span").textContent = "Could not load the bundled sample game. Try reloading.";
  } finally {
    elements.panel.setAttribute("aria-busy", "false");
  }
}

async function startHalftimeDemo() {
  const banner = document.querySelector("#countdown-demo");
  banner.hidden = false;
  banner.querySelector("strong").textContent = "SAMPLE GAME · HALFTIME PREVIEW";
  banner.querySelector("span").textContent = "Halftime is simulated; this is not a live game.";
  elements.refreshButton.hidden = true;
  try {
    const league = new URLSearchParams(location.search).get("league") === "college" ? "college" : "nfl";
    const response = await fetch(`/api/demo?game=${league}`);
    if (!response.ok) throw new Error("Sample game unavailable");
    const frames = await response.json();
    const frame = frames.find((item) => item.spotlight.period === 2 && /end (?:of )?(?:quarter )?2|end of half/i.test(item.caption))
      ?? frames.findLast((item) => item.spotlight.period === 2);
    if (!frame) throw new Error("Halftime sample unavailable");
    const game = { ...frame.spotlight, state: "live", status: "Halftime", period: 2, clock: "0:00",
      halftimeStartedAt: new Date(Date.now() - 2 * 60_000 - 17_000).toISOString(),
      ball: null, possessionTeamId: null, fieldContext: null, drives: [], highlights: [] };
    updateBrand(frame);
    document.title = `Halftime Preview · ${frame.team.name} Football Scoreboard`;
    updateGame(game, null);
    elements.gameStatusText.textContent = "PREVIEW";
    elements.gameStatus.classList.remove("is-live");
    elements.feedLabel.textContent = "SIMULATED HALFTIME · NOT LIVE";
    window.setInterval(updateCountdown, 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) updateCountdown(); });
  } catch {
    elements.feedLabel.textContent = "SAMPLE GAME UNAVAILABLE";
    banner.querySelector("span").textContent = "Could not load the bundled sample game. Try reloading.";
  } finally {
    elements.panel.setAttribute("aria-busy", "false");
  }
}

function startCelebrationDemo() {
  const controls = document.querySelector("#celebration-controls");
  const select = document.querySelector("#celebration-team");
  controls.hidden = false;
  elements.refreshButton.hidden = true;
  elements.panel.setAttribute("aria-busy", "false");
  for (const profile of CELEBRATION_TEAMS) {
    const option = document.createElement("option");
    option.value = profile.key;
    option.textContent = `${profile.location} ${profile.mascot}`;
    select.append(option);
  }
  const key = new URLSearchParams(location.search).get("team");
  select.value = CELEBRATION_TEAMS.some((profile) => profile.key === key) ? key : CELEBRATION_TEAMS[0].key;
  function render() {
    const preview = celebrationPreview(select.value);
    updateBrand(preview);
    updateGame(preview.spotlight, null);
    showHighlight(preview.event, preview.spotlight, true);
    document.title = `Touchdown Preview · ${preview.team.name}`;
    elements.gameStatusText.textContent = "PREVIEW";
    elements.gameStatus.classList.remove("is-live");
    elements.feedLabel.textContent = "SAMPLE SCORES · NOT LIVE";
    document.querySelector("#recent-plays").firstElementChild.textContent = "Choose a team above, then replay its touchdown celebration. Live games and recorded replays use the same illustrations.";
  }
  select.addEventListener("change", () => {
    const url = new URL(location.href);
    url.searchParams.set("team", select.value);
    history.replaceState(null, "", url);
    render();
  });
  document.querySelector("#celebration-replay").addEventListener("click", render);
  render();
}

const demo = new URLSearchParams(location.search).get("demo");
if (demo === "drive") {
  startDriveDemo();
} else if (demo === "basketball") {
  startDriveDemo(true);
} else if (demo === "countdown") {
  startCountdownDemo();
} else if (demo === "halftime") {
  startHalftimeDemo();
} else if (demo === "celebrations") {
  startCelebrationDemo();
} else {
  let holdStorage;
  try { holdStorage = sessionStorage; } catch { /* The hold still works without storage. */ }
  if (watchedGame) {
    try { holdStorage?.removeItem(FAVORITE_HOLD_KEY); } catch { /* Storage may be unavailable. */ }
    watchedGameHold = createWatchedGameHold({ watchedGame, storage: holdStorage,
      previewDeadline: watchParams.has("previewUntil") ? Number(watchParams.get("previewUntil")) : null, onExpire: () => {
      if (favoriteNavigationPending) return;
      favoriteNavigationPending = true;
      location.replace(watchedGameReturnUrl(location.href));
    } });
    watchedGameHold.start();
  } else {
    try { holdStorage?.removeItem(WATCHED_GAME_HOLD_KEY); } catch { /* Storage may be unavailable. */ }
  }
  activeTeamKey = await startTeamPicker({ temporary: Boolean(watchedGame), onFavoritesChange: setFavoriteTeams });
  if (!watchedGame && watchParams.get("team") === activeTeamKey) autoSelectedGameId = watchParams.get("autoGame");
  if (!watchedGame && activeTeamKey) {
    const selected = watchParams.get("manual") === "1" && watchParams.get("team") === activeTeamKey;
    favoriteHold = createFavoriteHold({ favoriteKey: activeTeamKey, selected, storage: holdStorage, onExpire: maybeAutoSelectFavorite });
    if (selected) {
      const url = new URL(location.href);
      url.searchParams.delete("manual");
      history.replaceState(null, "", url.href);
    }
    favoriteHold.start();
  }
  const browse = document.querySelector("#browse-games");
  const activeLeague = watchedGame?.league ?? activeTeamKey?.split(":")[0];
  browse.href = `/games?league=${["nba", "mens-college-basketball", "womens-college-basketball"].includes(activeLeague)
    ? activeLeague : activeLeague === "nfl" ? "nfl" : "college-football"}`;
  void refreshFavoriteStatuses();
  const polling = createRefreshLoop({
    refresh: refreshScoreboard,
    getPayload: () => lastPayload && { ...lastPayload, countdownDays: getCountdownDays(), favoriteGames: Object.values(favoriteStatuses).filter(Boolean) },
  });
  elements.refreshButton.addEventListener("click", polling.refreshNow);
  window.addEventListener(COUNTDOWN_CHANGE_EVENT, () => {
    updateCountdown();
    maybeAutoSelectFavorite();
    void polling.refreshNow().then((outcome) => {
      // A setting may change while a request for the old window is in flight.
      if (outcome?.ok && !watchedGame && lastPayload?.countdownDays !== getCountdownDays()) polling.refreshNow();
    });
  });
  polling.start();
  window.setInterval(updateCountdown, 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) { updateCountdown(); polling.refreshNow(); void refreshFavoriteStatuses(); }
  });
  window.addEventListener("online", () => {
    polling.refreshNow();
    favoriteStatusDeadlines = {};
    void refreshFavoriteStatuses();
  });
}
