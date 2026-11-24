import { getScoreboard, getTeamChoice } from "./espn.js";
import { createScoreboardCache } from "./scoreboard-cache.js";
import { createTeamDirectory } from "./team-directory.js";
import { normalizeCountdownDays } from "../public/countdown-settings.js";

export function teamSelectionKey(config) {
  return `${config.league}:${config.teamKey}`;
}

/** Configured and directory-verified teams each have an isolated feed/cache. */
export function createTeamSelection(config, { load = getScoreboard, lookup = getTeamChoice, directory = createTeamDirectory() } = {}) {
  const defaultKey = teamSelectionKey(config);
  const configurations = new Map([[defaultKey, config]]);
  const choices = new Map();
  for (const team of config.favorites ?? []) {
    const key = teamSelectionKey(team);
    configurations.set(key, team);
    const slug = new URL(team.teamUrl).pathname.split("/").filter(Boolean).at(-1);
    const name = slug === team.teamKey ? key : slug.replaceAll("-", " ");
    choices.set(key, { key, name: team.name ?? name, mascot: team.mascot ?? team.name ?? name, logo: team.logo });
  }
  // Preserve access to the original team even when favorites do not include it.
  if (choices.size && !choices.has(defaultKey)) {
    const slug = new URL(config.teamUrl).pathname.split("/").filter(Boolean).at(-1);
    const name = slug.replaceAll("-", " ");
    choices.set(defaultKey, { key: defaultKey, name, mascot: "Default team", logo: null });
  }
  const loaders = new Map([...configurations].map(([key, team]) =>
    [key, createScoreboardCache(() => load({ config: team }))]));
  // A device's heads-up setting must not change another device's spotlight.
  const countdownLoaders = new Map();
  function loaderFor(key, days) {
    const countdownDays = normalizeCountdownDays(days);
    if (countdownDays === 1) return loaders.get(key);
    if (!configurations.has(key)) return undefined;
    const cacheKey = `${key}:${countdownDays}`;
    if (!countdownLoaders.has(cacheKey)) {
      countdownLoaders.set(cacheKey, createScoreboardCache(() => load({ config: configurations.get(key), countdownDays })));
    }
    return countdownLoaders.get(cacheKey);
  }
  const metadata = new Map();
  return {
    catalog: { defaultKey, teams: [...choices.values()] },
    async getCatalog() {
      const teams = await Promise.all([...choices.values()].map(async (choice) => {
        const team = configurations.get(choice.key);
        if (!metadata.has(choice.key)) {
          metadata.set(choice.key, Promise.resolve().then(() => lookup(team)).catch(() => {
            metadata.delete(choice.key);
            return null;
          }));
        }
        const resolved = await metadata.get(choice.key);
        return resolved ? {
          key: choice.key, name: team.name ?? resolved.name,
          mascot: team.mascot ?? resolved.mascot, logo: team.logo ?? resolved.logo,
          defaultLogo: resolved.defaultLogo, darkLogo: resolved.darkLogo, logos: resolved.logos,
          ...(resolved.color ? { color: resolved.color } : {}),
        } : choice;
      }));
      return { defaultKey, teams };
    },
    get(key = defaultKey) { return loaders.get(key); },
    async resolve(key = defaultKey, { countdownDays = 1 } = {}) {
      if (loaders.has(key)) return loaderFor(key, countdownDays);
      const choice = await directory.find(key);
      if (!choice) return undefined;
      if (!loaders.has(choice.key)) {
        const team = { ...choice, timeZone: config.timeZone,
          teamUrl: `https://www.espn.com/${choice.league}/team/_/id/${choice.id}` };
        configurations.set(choice.key, team);
        loaders.set(choice.key, createScoreboardCache(() => load({ config: team })));
      }
      return loaderFor(choice.key, countdownDays);
    },
    searchTeams: (league, division) => directory.list(league, division),
  };
}
