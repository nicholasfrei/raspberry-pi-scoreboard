import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { normalizeGame } from "../src/scoreboard.js";
import { enrichBasketballGame } from "../src/basketball.js";
import { fixtureMetadata } from "../scripts/capture-game-fixtures.js";

const root = new URL("./fixtures/games/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("manifest.json", root), "utf8"));
const leagues = ["nba", "mens-college-basketball", "womens-college-basketball"];
const entries = manifest.filter((entry) => leagues.includes(entry.league));

test("the shared catalog contains 50 NBA, 50 NCAAM and 10 NCAAW complete games, without orphan files", async () => {
  assert.equal(manifest.length, 240);
  assert.equal(new Set(manifest.map((entry) => `${entry.league}:${entry.id}`)).size, manifest.length);
  assert.equal(manifest.filter((entry) => entry.league === "nfl").length, 62);
  assert.equal(manifest.filter((entry) => entry.league === "college-football").length, 68);
  for (const league of leagues) {
    const games = entries.filter((entry) => entry.league === league);
    const count = league === "womens-college-basketball" ? 10 : 50;
    assert.equal(games.length, count, league);
    assert.equal(new Set(games.map((entry) => entry.id)).size, count, league);
    assert.deepEqual((await readdir(new URL(`${league}/`, root))).sort(),
      games.map((entry) => `${entry.id}.json.gz`).sort());
  }
});

for (const entry of entries) {
  test(`${entry.league}:${entry.id} — raw integrity, complete periods, metadata and every normalized play`, async () => {
    assert.equal(entry.file, `${entry.league}/${entry.id}.json.gz`);
    assert.equal(entry.source,
      `https://site.api.espn.com/apis/site/v2/sports/basketball/${entry.league}/summary?event=${entry.id}`);
    assert.ok(Number.isFinite(Date.parse(entry.capturedAt)));
    const raw = gunzipSync(await readFile(new URL(entry.file, root)));
    assert.equal(createHash("sha256").update(raw).digest("hex"), entry.sha256);
    const summary = JSON.parse(raw);
    const metadata = fixtureMetadata(summary, entry.league, entry.id);
    for (const [key, value] of Object.entries(metadata)) assert.deepEqual(entry[key], value, key);
    assert.equal(entry.driveCount, 0);
    const plays = Array.isArray(summary.plays) ? summary.plays : summary.plays.items;
    const byId = new Map(plays.map((play) => [String(play.id), play]));
    assert.equal(byId.size, entry.playCount);
    const competition = summary.header.competitions[0];
    for (const teamId of [entry.homeTeamId, entry.awayTeamId]) {
      const game = normalizeGame({ id: entry.id, date: competition.date, competitions: [competition] },
        { league: entry.league, teamId });
      const result = enrichBasketballGame(game, summary);
      assert.equal(result.state, "final");
      assert.equal(result.selectedTeam.score, teamId === entry.homeTeamId ? entry.homeScore : entry.awayScore);
      assert.equal(result.opponent.score, teamId === entry.homeTeamId ? entry.awayScore : entry.homeScore);
      assert.equal(result.plays.length, entry.playCount);
      assert.equal(result.ball, null);
      assert.deepEqual(result.drives, []);
      assert.deepEqual(new Set(result.latestPlayOrder), new Set(byId.keys()));
      for (const play of result.plays) {
        const source = byId.get(play.id);
        assert.equal(play.text, source.text, play.id);
        assert.equal(play.type, source.type.text, play.id);
        assert.equal(play.clock, source.clock.displayValue, play.id);
        assert.equal(play.period, source.period.number, play.id);
        assert.equal(play.homeScore, Number(source.homeScore), play.id);
        assert.equal(play.awayScore, Number(source.awayScore), play.id);
        assert.deepEqual(play.participants.map((athlete) => athlete.id),
          (source.participants ?? []).filter((item) => item.athlete?.id != null)
            .map((item) => String(item.athlete.id)), play.id);
      }
      assert.ok(result.plays.some((play) => play.eventCategory === "foul"));
      assert.ok(result.plays.some((play) => play.eventCategory === "rebound"));
      assert.ok(result.plays.some((play) => play.eventCategory === "free-throw"));
      assert.ok(result.plays.some((play) => play.eventCategory === "three-pointer"));
      assert.ok(result.plays.some((play) => play.scoring && play.participants.length));
      assert.deepEqual(enrichBasketballGame(game, { ...summary, plays: [...plays].reverse() }).latestPlayOrder,
        result.latestPlayOrder, "ordering is independent of source array order");
      const end = result.plays.find((play) => /end of game/i.test(play.text)
        && play.period === Math.max(...entry.periods));
      assert.ok(end);
      assert.equal(end.homeScore, entry.homeScore);
      assert.equal(end.awayScore, entry.awayScore);
    }
  });
}

test("basketball capture refuses incomplete, mismatched or truncated summaries", async () => {
  const entry = entries.find((game) => game.league === "nba");
  assert.ok(entry);
  const original = JSON.parse(gunzipSync(await readFile(new URL(entry.file, root))));
  for (const corrupt of [
    (summary) => { summary.header.id = "0"; },
    (summary) => { summary.header.league.slug = "mens-college-basketball"; },
    (summary) => { summary.header.competitions[0].status.type.completed = false; },
    (summary) => { summary.header.competitions[0].playByPlaySource = "none"; },
    (summary) => { summary.header.competitions[0].competitors[0].score = ""; },
    (summary) => { summary.header.competitions[0].competitors[0].score = "999"; },
    (summary) => { summary.plays = summary.plays.slice(0, 20); },
    (summary) => { summary.plays = summary.plays.filter((play) => play.period.number !== 3); },
    (summary) => { summary.plays.push(summary.plays[0]); },
    (summary) => { summary.plays = summary.plays.filter((play) => !/end (?:of )?game/i.test(`${play.type.text} ${play.text}`)); },
  ]) {
    const summary = structuredClone(original);
    corrupt(summary);
    assert.throws(() => fixtureMetadata(summary, entry.league, entry.id), /expected/);
  }
});

// Independently transcribed source examples, rather than expectations generated
// by the capture validator or production classifier. Includes compact college
// types, an assisted three, a missed FT with positive scoreValue and a block.
for (const sample of [
  { league: "nba", id: "401809244", first: "4018092444", last: "401809244690", plays: [
    { id: "40180924420", text: "Jimmy Butler III makes 24-foot three point jumper (Brandin Podziemski assists)",
      type: "Jump Shot", category: "three-pointer", scoring: true, period: 1, clock: "10:08", home: 4, away: 5,
      athletes: ["6430", "4709138"] },
    { id: "40180924488", text: "Austin Reaves misses technical free throw", type: "Free Throw - Technical",
      category: "free-throw", scoring: false, period: 1, clock: "5:22", home: 11, away: 12, athletes: ["4066457"] },
  ] },
  { league: "mens-college-basketball", id: "401808208", first: "401808208118294570", last: "401808208118312200", plays: [
    { id: "401808208118294634", text: "Labaron Philon Jr. makes 25-foot three point jumper (Aiden Sherrell assists)",
      type: "JumpShot", category: "three-pointer", scoring: true, period: 1, clock: "19:13", home: 0, away: 3,
      athletes: ["4873090", "4873184"] },
    { id: "401808208118295779", text: "Aiden Sherrell misses free throw 2 of 2", type: "MadeFreeThrow",
      category: "free-throw", scoring: false, period: 1, clock: "13:10", home: 16, away: 13, athletes: ["4873184"] },
    { id: "401808208118294742", text: "Charles Bediako Block.", type: "Block Shot",
      category: "play", scoring: false, period: 1, clock: "18:17", home: 2, away: 3, athletes: ["4565203"] },
  ] },
]) {
  test(`${sample.league}: transcribed play IDs, boundaries, scoring and participant regressions`, async () => {
    const entry = entries.find((game) => game.league === sample.league && game.id === sample.id);
    assert.ok(entry);
    const summary = JSON.parse(gunzipSync(await readFile(new URL(entry.file, root))));
    const game = normalizeGame(summary.header, { league: entry.league, teamId: entry.awayTeamId });
    const result = enrichBasketballGame(game, summary);
    assert.equal(summary.plays[0].id, sample.first);
    assert.equal(summary.plays.at(-1).id, sample.last);
    assert.equal(result.latestPlayOrder[0], sample.first);
    assert.ok(result.latestPlayOrder.includes(sample.last));
    for (const expected of sample.plays) {
      const play = result.plays.find((item) => item.id === expected.id);
      assert.ok(play, expected.id);
      assert.equal(play.text, expected.text);
      assert.equal(play.type, expected.type);
      assert.equal(play.eventCategory, expected.category);
      assert.equal(play.scoring, expected.scoring);
      assert.equal(play.period, expected.period);
      assert.equal(play.clock, expected.clock);
      assert.equal(play.homeScore, expected.home);
      assert.equal(play.awayScore, expected.away);
      assert.deepEqual(play.participants.map((athlete) => athlete.id), expected.athletes);
    }
    if (entry.league === "mens-college-basketball") {
      const miss = summary.plays.find((play) => play.id === "401808208118295779");
      assert.equal(miss.scoreValue, 1, "positive scoreValue is not evidence of a made FT");
    }
  });
}
