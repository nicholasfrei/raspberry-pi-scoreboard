import test from "node:test";
import assert from "node:assert/strict";
import { createFavoriteSchedules } from "../src/favorite-schedules.js";
import { favoriteUpcomingGames, renderFavoriteUpcoming } from "../public/favorite-upcoming.js";

function element(tagName) {
  const classes = new Set();
  return { tagName, children: [], dataset: {}, attributes: {}, style: { values: {}, setProperty(key, value) { this.values[key] = value; } },
    classList: { add(name) { classes.add(name); }, contains(name) { return classes.has(name); } },
    replaceChildren(...children) { this.children = children; },
    append(...children) { this.children.push(...children); },
    setAttribute(key, value) { this.attributes[key] = value; },
    addEventListener() {},
    set innerHTML(value) { assert.fail(`Broadcast rendering must use safe text, not HTML: ${value}`); } };
}
const document = { createElement: element };
const favorite = { key: "college-football:8", name: "Arkansas Razorbacks" };
const game = { id: "next", league: "college-football", state: "scheduled", kickoffAt: "2026-11-07T18:00:00Z",
  selectedTeam: { id: "8" }, opponent: { id: "142", name: "Missouri Tigers" }, homeAway: "home" };
const kickoffText = () => "SAT, NOV 7 · 12:00 PM";
function render(schedule) {
  const list = element("ol");
  renderFavoriteUpcoming(list, favoriteUpcomingGames([favorite], { [favorite.key]: schedule }), { document, kickoffText });
  return list.children[0].children[0];
}
const channel = (content) => content.children.find((child) => child.className?.includes("favorite-upcoming-broadcast"));

test("favorites upcoming displays the boxed TV channel beside kickoff", async () => {
  for (const [league, teamId] of [["nfl", "6"], ["college-football", "8"], ["nba", "24"], ["mens-college-basketball", "8"], ["womens-college-basketball", "8"]]) {
    const team = { key: `${league}:${teamId}`, name: "Favorite" };
    const calls = [];
    const load = createFavoriteSchedules({ now: () => Date.parse("2026-11-06T18:00:00Z"), fetchImpl: async (url) => {
      calls.push(url);
      return { ok: true, json: async () => ({ team: { id: teamId }, events: [{ id: "next", date: game.kickoffAt,
        competitions: [{ status: { type: { state: "pre" } }, broadcasts: [
          { type: { shortName: "TV" }, media: { shortName: "ABC" } },
          { names: ["ABC", "ESPN+"] },
          { type: { shortName: "Radio" }, media: { shortName: "Local radio" } },
        ], competitors: [{ team: { id: teamId }, homeAway: "home" }, { team: { id: "142" }, homeAway: "away" }] }],
      }] }) };
    } });
    const schedule = await load(team.key);
    assert.equal(schedule.stale, false);
    const list = element("ol");
    renderFavoriteUpcoming(list, favoriteUpcomingGames([team], { [team.key]: schedule }), { document, kickoffText });
    const content = list.children[0].children[0];
    const startIndex = content.children.findIndex((child) => child.className === "favorite-upcoming-start");
    assert.equal(content.children[startIndex + 1], channel(content));
    assert.ok(channel(content).className.includes("broadcast-badge"));
    assert.equal(channel(content).textContent, "ABC / ESPN+");
    assert.match(content.attributes["aria-label"], /12:00 PM, ABC \/ ESPN\+$/);
    assert.equal(calls.length, 1, "channels use schedule data without extra summary requests");
  }
});

test("favorites upcoming omits missing or invalid broadcasts without separators or placeholders", () => {
  for (const broadcasts of [undefined, null, [], "ESPN", [null, {}, 4, "", "  "]]) {
    const content = render({ games: [{ ...game, broadcasts }] });
    assert.equal(channel(content), undefined);
    assert.equal(content.children.at(-1).textContent, kickoffText());
    assert.ok(content.attributes["aria-label"].endsWith(kickoffText()));
  }
  for (const schedule of [undefined, { games: [] }, { stale: true }]) {
    assert.equal(channel(render(schedule)), undefined);
  }
});

test("the displayed upcoming game, not the first row, receives its team's tint", () => {
  const arkansas = { ...favorite, color: "#9d2235" };
  const other = { key: "college-football:99", name: "Other" };
  const rows = favoriteUpcomingGames([other, arkansas], {
    [other.key]: { games: [{ ...game, id: "other", selectedTeam: { id: "99" } }] },
    [arkansas.key]: { games: [game] },
  });
  const list = element("ol");
  renderFavoriteUpcoming(list, rows, { document, kickoffText, selectedGame: game });
  assert.equal(list.children[0].classList.contains("is-selected"), false);
  assert.equal(list.children[1].classList.contains("is-selected"), true);
  assert.equal(list.children[1].style.values["--upcoming-team-color"], "#9d2235");
});

test("favorites upcoming treats channel names as safe text and retains stale schedule channels", () => {
  const unsafe = '<img src=x onerror="alert(1)">';
  const broadcasts = [" ABC ", "ABC", unsafe, "ESPN+"];
  const content = render({ games: [{ ...game, broadcasts }], stale: true });
  assert.equal(channel(content).textContent, `ABC / ${unsafe} / ESPN+`);
  assert.equal(channel(content).children.length, 0);
  assert.equal(content.children.at(-1).className, "favorite-upcoming-warning");
  assert.deepEqual(broadcasts, [" ABC ", "ABC", unsafe, "ESPN+"], "rendering must not mutate cached channels");
});
