import test from "node:test";
import assert from "node:assert/strict";
import { getScoreboard } from "../src/espn.js";
import { createGameBrowser } from "../src/game-browser.js";
import { createScoreboardCache } from "../src/scoreboard-cache.js";
import { createFavoriteSchedules } from "../src/favorite-schedules.js";

for (const league of ["nfl", "college-football", "nba", "mens-college-basketball", "womens-college-basketball"]) {
  test(`${league}: favorite and Scores perspectives share raw feeds without stacking cache lifetimes`, async () => {
    let time = Date.parse("2026-11-08T18:00:00Z"), summaries = 0, schedules = 0, failSummary = false;
    const clock = () => time;
    const team = (id) => ({ id, displayName: `Team ${id}`, location: `City ${id}`, name: `Mascot ${id}`, abbreviation: `T${id}` });
    const event = { id: "123", date: "2026-11-08T17:00:00Z", name: "Away at Home", competitions: [{
      date: "2026-11-08T17:00:00Z", status: { period: 3, displayClock: "10:00", type: { state: "in", detail: "Live" } },
      competitors: [{ homeAway: "home", score: "14", team: team("1") }, { homeAway: "away", score: "7", team: team("2") }],
    }] };
    const response = (data) => ({ ok: true, json: async () => data });
    const fetchImpl = async (url) => {
      if (url.includes("/summary?")) {
        summaries++;
        if (failSummary) throw new Error("summary offline");
        return response({ header: event });
      }
      if (url.includes("/schedule?")) { schedules++; return response({ team: team("1"), events: [event] }); }
      const id = /\/teams\/([12])$/.exec(url)?.[1];
      if (id) return response({ team: team(id) });
      return { ok: false, status: 503 };
    };
    const browser = createGameBrowser({ fetchImpl, now: clock });
    const favorite = createScoreboardCache(() => getScoreboard({ fetchImpl, clock, now: new Date(time),
      config: { league, teamKey: "1", timeZone: "America/Chicago" } }), { now: clock, random: () => 0 });
    const statuses = createFavoriteSchedules({ fetchImpl, now: clock });
    const [home, watched, slate] = await Promise.all([favorite(), browser.watch(league, "123"), statuses(`${league}:1`)]);
    assert.equal(summaries, 1);
    assert.equal(schedules, 1, "favorite selection and status-only schedules share their raw schedule");
    assert.equal(slate.games[0].id, "123");
    assert.equal(home.spotlight.selectedTeam.id, "1");
    assert.equal(watched.spotlight.selectedTeam.id, "1");
    time += 8_000;
    const away = await browser.watch(league, "123", { teamKey: `${league}:2` });
    assert.equal(away.spotlight.selectedTeam.id, "2");
    assert.equal(summaries, 1);
    time += 2_000;
    await browser.watch(league, "123", { teamKey: `${league}:2` });
    await favorite();
    assert.equal(summaries, 2, "the perspective opened at second 8 must not extend raw freshness to second 18");
    assert.equal(schedules, 2);

    time += 10_000;
    failSummary = true;
    const stale = await browser.watch(league, "123", { teamKey: `${league}:2` });
    assert.equal(stale.stale, true);
    assert.equal(stale.refreshedAt, new Date(time - 10_000).toISOString());
    const partial = await favorite();
    assert.equal(partial.stale, false, "a healthy schedule remains usable when only the summary fails");
    assert.equal(partial.gamecastUnavailable, true);
    await assert.rejects(browser.watch(league, "123", { teamKey: "unrelated:3" }), /summary offline/);
    assert.equal(summaries, 3, "new views share resource backoff instead of starting another failing request");
  });
}
