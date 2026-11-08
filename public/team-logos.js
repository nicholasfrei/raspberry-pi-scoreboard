const updates = new WeakMap();
const observed = new WeakSet();

export function refreshThemeLogos(document) {
  for (const image of document.querySelectorAll("img[data-theme-logo]")) updates.get(image)?.();
}

export function uiLogoCandidates(team, theme) {
  const color = [team?.defaultLogo, team?.logo, ...(team?.logos ?? [])];
  return [...new Set((theme === "espn-white" ? [...color, team?.darkLogo]
    : [team?.darkLogo, ...color]).filter(Boolean))];
}

// Update only UI images when the theme changes: no game rerender, animation
// restart, or field/court logo changes. Weak references avoid retaining old rows.
export function bindThemeLogo(image, team, { document, onUnavailable = () => {}, onAvailable = () => {} }) {
  let candidates, index;
  const refresh = () => {
    const next = uiLogoCandidates(team, document.documentElement?.dataset.theme);
    if (candidates && JSON.stringify(candidates) === JSON.stringify(next)) return;
    candidates = next;
    index = 0;
    image.hidden = !candidates.length;
    if (candidates.length) {
      image.src = candidates[0];
      onAvailable();
    } else onUnavailable();
  };
  image.setAttribute("data-theme-logo", "");
  image.addEventListener("error", () => {
    if (++index < candidates.length) image.src = candidates[index];
    else { image.hidden = true; onUnavailable(); }
  });
  updates.set(image, refresh);
  const Observer = document.defaultView?.MutationObserver;
  if (Observer && !observed.has(document)) {
    new Observer(() => refreshThemeLogos(document))
      .observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    observed.add(document);
  }
  refresh();
}
