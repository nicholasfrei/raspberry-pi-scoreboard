import test from "node:test";
import assert from "node:assert/strict";
import { favoriteGameStatuses, statusFromFavoriteSchedule } from "../public/favorite-status.js";

const game = (id, league, home, away, kickoffAt, state = "scheduled", extra = {}) => ({
  id, league, kickoffAt, state, timeTbd: false, status: state,
  selectedTeam: home, opponent: away, ...extra,
});

test("favorite statuses match ESPN IDs and NFL abbreviations and prefer upcoming/current games", () => {
  const favorites = [
    { key: "college-football:8", name: "Arkansas" },
    { key: "college-football:245", id: "245", name: "Texas A&M" },
    { key: "nfl:dal", name: "Dallas Cowboys" },
  ];
  const slates = [
    { league: "college-football", games: [
      game("past", "college-football", { id: "8" }, { id: "2" }, "2026-10-10T17:00:00Z", "final"),
      game("ark", "college-football", { id: "8" }, { id: "245" }, "2026-10-17T17:00:00Z"),
      game("tam", "college-football", { id: "4" }, { id: "245" }, "2026-10-18T17:00:00Z", "live"),
    ] },
    { league: "nfl", games: [
      game("dal", "nfl", { id: "6", abbreviation: "DAL" }, { id: "1", abbreviation: "NYG" }, "2026-10-18T23:00:00Z"),
    ] },
  ];
  assert.deepEqual(favoriteGameStatuses(favorites, slates), {
    "college-football:8": { id: "ark", league: "college-football", kickoffAt: "2026-10-17T17:00:00Z",
      state: "scheduled", timeTbd: false, status: "scheduled" },
    "college-football:245": { id: "tam", league: "college-football", kickoffAt: "2026-10-18T17:00:00Z",
      state: "live", timeTbd: false, status: "live" },
    "nfl:dal": { id: "dal", league: "nfl", kickoffAt: "2026-10-18T23:00:00Z",
      state: "scheduled", timeTbd: false, status: "scheduled" },
  });
});

test("missing, TBD, and unsupported team games stay unknown rather than inventing kickoff state", () => {
  const favorites = [{ key: "college-football:8" }, { key: "nfl:dal" }];
  const slates = [{ league: "college-football", games: [
    game("tbd", "college-football", { id: "8" }, { id: "2" }, null, "scheduled", { timeTbd: true }),
  ] }];
  assert.deepEqual(favoriteGameStatuses(favorites, slates), {
    "college-football:8": null,
    "nfl:dal": null,
  });
});

test("temporarily delayed or suspended games remain in the live rotation", () => {
  const favorites = [{ key: "college-football:8" }];
  const status = favoriteGameStatuses(favorites, [{ league: "college-football", games: [
    game("delay", "college-football", { id: "8" }, { id: "2" }, "2026-10-17T17:00:00Z", "unknown",
      { status: "Suspended" }),
  ] }]);
  assert.equal(status["college-football:8"].state, "live");
});

test("displayed game's final is retained for rotation even when its next game is scheduled", () => {
  const team = { key: "college-football:2636" };
  const slate = { league: "college-football", games: [
    game("current", "college-football", { id: "2636" }, { id: "1" }, "2026-11-05T18:00:00Z", "final"),
    game("next", "college-football", { id: "2636" }, { id: "1" }, "2026-11-14T18:00:00Z"),
  ] };
  assert.equal(statusFromFavoriteSchedule(team, slate, { id: "current", state: "live" }, team.key).state, "final");
  assert.equal(statusFromFavoriteSchedule(team, slate, { id: "current", state: "live" }, "nfl:dal").id, "next");
});

test("an automatic game identity retains its upcoming slot rather than the previous final", () => {
  const team = { key: "college-football:251" };
  const slate = { league: "college-football", games: [
    game("past", "college-football", { id: "251" }, { id: "1" }, "2026-11-05T18:00:00Z", "final"),
    game("selected", "college-football", { id: "251" }, { id: "1" }, "2026-11-14T18:00:00Z"),
    game("later", "college-football", { id: "251" }, { id: "1" }, "2026-11-21T18:00:00Z"),
  ] };
  for (const previous of [undefined, { id: "past", state: "final" }]) {
    assert.equal(statusFromFavoriteSchedule(team, slate, previous, team.key, "selected").id, "selected");
  }
  slate.games[1].state = "final";
  assert.equal(statusFromFavoriteSchedule(team, slate, undefined, team.key, "selected").state, "final");
  assert.equal(statusFromFavoriteSchedule(team, slate, undefined, "nfl:dal", "selected").id, "later",
    "another favorite's automatic selection cannot retain this team's final");
  assert.equal(statusFromFavoriteSchedule(team, slate, undefined, team.key, "missing").id, "later");
});
