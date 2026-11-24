import { COUNTDOWN_DAYS, COUNTDOWN_CHANGE_EVENT, getCountdownDays, setCountdownDays } from "./countdown-settings.js";

const themes = [
  ["github-dimmed", "Dark Dimmed", "#22272e", "#adbac7", "#539bf5"],
  ["espn-white", "White", "#ffffff", "#202124", "#d00a0a"],
  ["github-dark", "Dark Default", "#0d1117", "#e6edf3", "#4493f8"],
  ["catppuccin-frappe", "Catppuccin Light", "#303446", "#c6d0f5", "#ca9ee6"],
  ["catppuccin-macchiato", "Catppuccin Medium", "#24273a", "#cad3f5", "#c6a0f6"],
  ["catppuccin-mocha", "Catppuccin Dark", "#1e1e2e", "#cdd6f4", "#cba6f7"],
];

const settings = document.createElement("dialog");
settings.className = "app-dialog";
settings.id = "app-settings";
settings.setAttribute("aria-labelledby", "app-settings-title");
settings.innerHTML = `
  <div class="app-dialog-heading"><h2 id="app-settings-title">Settings</h2><button type="button" data-close aria-label="Close settings">×</button></div>
  <p>Choose a theme. Changes apply immediately on this device.</p>
  <div class="theme-options" role="group" aria-label="App theme"></div>
  <h3 id="countdown-settings-title">Heads-up countdown</h3>
  <p>Choose how early to show the next game's countdown. 1 day is 24 hours. Changes apply immediately on this device.</p>
  <div class="countdown-options" role="group" aria-labelledby="countdown-settings-title"></div>
  <p class="settings-status" role="status"></p>
  <div class="app-dialog-actions"><button type="button" data-close>Done</button></div>`;
const options = settings.querySelector(".theme-options");
const countdownOptions = settings.querySelector(".countdown-options");
const updateSelection = () => {
  for (const button of options.children) button.setAttribute("aria-pressed", String(button.dataset.theme === document.documentElement.dataset.theme));
  for (const button of countdownOptions.children) button.setAttribute("aria-pressed", String(Number(button.dataset.days) === getCountdownDays()));
};
for (const days of COUNTDOWN_DAYS) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.days = days;
  button.textContent = days === 1 ? "1 day" : `${days} days`;
  button.addEventListener("click", () => {
    const saved = setCountdownDays(days);
    updateSelection();
    settings.querySelector(".settings-status").textContent = saved
      ? `${button.textContent} countdown saved.`
      : `${button.textContent} countdown applied. This browser cannot save it after reload.`;
  });
  countdownOptions.append(button);
}
window.addEventListener(COUNTDOWN_CHANGE_EVENT, updateSelection);
for (const [id, label, background, foreground, accent] of themes) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "theme-option";
  button.dataset.theme = id;
  button.innerHTML = `<span class="theme-swatch" aria-hidden="true" style="--swatch-bg:${background};--swatch-fg:${foreground};--swatch-accent:${accent}"><b>24</b><i></i><b>17</b></span><span>${label}</span><span class="theme-selected" aria-hidden="true">✓</span>`;
  button.addEventListener("click", () => {
    document.documentElement.dataset.theme = id;
    updateSelection();
    try {
      localStorage.setItem("scoreboard-theme", id);
      settings.querySelector(".settings-status").textContent = `${label} saved.`;
    } catch {
      settings.querySelector(".settings-status").textContent = `${label} applied. This browser cannot save the theme after reload.`;
    }
  });
  options.append(button);
}

const exit = document.createElement("dialog");
exit.id = "app-exit";
exit.className = "app-dialog exit-dialog";
exit.setAttribute("aria-labelledby", "app-exit-title");
exit.setAttribute("aria-describedby", "app-exit-description");
exit.innerHTML = `
  <div class="app-dialog-heading"><h2 id="app-exit-title">Exit scoreboard?</h2></div>
  <p id="app-exit-description">This closes the app and returns to the desktop.</p>
  <p class="restart-note">To restart the app, turn the Raspberry Pi off and on again.</p>
  <p class="settings-status" role="status"></p>
  <div class="app-dialog-actions"><button type="button" data-close autofocus>Cancel</button><button type="button" class="shutdown-app">Shutdown app</button></div>`;
document.body.append(settings, exit);
for (const dialog of [settings, exit]) {
  for (const button of dialog.querySelectorAll("[data-close]")) button.addEventListener("click", () => dialog.close());
}
for (const button of document.querySelectorAll("[data-open-settings]")) {
  button.addEventListener("click", () => { updateSelection(); settings.showModal(); });
}
for (const button of document.querySelectorAll("[data-exit-app]")) {
  button.addEventListener("click", () => { exit.querySelector(".settings-status").textContent = ""; exit.showModal(); });
}
window.addEventListener("storage", updateSelection);

const shutdown = exit.querySelector(".shutdown-app");
let exiting = false;
exit.addEventListener("cancel", (event) => { if (exiting) event.preventDefault(); });
shutdown.addEventListener("click", async () => {
  if (exiting) return;
  exiting = true;
  for (const button of exit.querySelectorAll("button")) button.disabled = true;
  const status = exit.querySelector(".settings-status");
  status.textContent = "Closing the scoreboard…";
  try {
    const response = await fetch("/api/kiosk/exit", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(8_000),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not close the kiosk. Please try again.");
    status.textContent = "The scoreboard kiosk has closed. You can close this tab.";
  } catch (error) {
    status.textContent = error.name === "TimeoutError" || error.name === "TypeError"
      ? "Could not reach the local app server. Please try again." : error.message;
  } finally {
    exiting = false;
    for (const button of exit.querySelectorAll("button")) button.disabled = false;
  }
});
