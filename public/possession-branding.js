import { badgeInk, fieldBranding } from "./field-branding.js";

export { badgeInk } from "./field-branding.js";

export function possessionBranding(game) {
  const team = game?.state === "live"
    ? [game.selectedTeam, game.opponent].find((team) => team?.id === game.possessionTeamId)
    : null;
  const home = game?.homeAway === "home" ? game.selectedTeam : game?.opponent;
  const away = game?.homeAway === "home" ? game.opponent : game?.selectedTeam;
  const color = team && fieldBranding(team, team.id === away?.id ? home : null).color;
  if (!/^#[0-9a-f]{6}$/i.test(color ?? "")) return { color: "#373e47", ink: "#cdd9e5" };
  return { color, ink: badgeInk(color) };
}
