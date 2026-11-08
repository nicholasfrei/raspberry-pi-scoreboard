// Apply before styles load to avoid a dark flash when a light theme is saved.
(() => {
  const themes = ["github-dimmed", "espn-white", "github-dark", "catppuccin-frappe", "catppuccin-macchiato", "catppuccin-mocha"];
  const apply = (value) => {
    document.documentElement.dataset.theme = themes.includes(value) ? value : themes[0];
  };
  try { apply(localStorage.getItem("scoreboard-theme")); }
  catch { apply(null); }
  window.addEventListener("storage", (event) => {
    if (event.key === "scoreboard-theme" || event.key === null) apply(event.newValue);
  });
})();
