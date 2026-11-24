import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createReplayFrames, REPLAY_GAMES } from "../src/replay.js";
import { comparePlays } from "../src/play-order.js";

for (const key of ["nba", "ncaam", "ncaaw"]) {
  test(`${REPLAY_GAMES[key].label}: basketball replay reveals only recorded plays and scores`, async () => {
    const option = REPLAY_GAMES[key];
    const summary = JSON.parse(gunzipSync(await readFile(new URL(`fixtures/games/${option.file}`, import.meta.url))));
    const source = [...summary.plays].sort(comparePlays);
    const frames = createReplayFrames(summary, option);
    assert.equal(frames.length, source.length);
    assert.ok(frames.length > 400);
    assert.equal(frames[0].spotlight.state, "live");
    assert.equal(frames[0].spotlight.selectedTeam.score, 0);
    assert.equal(frames[0].spotlight.opponent.score, 0);
    assert.equal(frames.at(-1).spotlight.state, "final");
    assert.equal(frames.at(-1).spotlight.sport, "basketball");
    assert.ok(frames.some((frame) => frame.event?.kind === "basketball-three-pointer"));
    const competitors = summary.header.competitions[0].competitors;
    for (const [index, frame] of frames.entries()) {
      const play = source[index];
      const game = frame.spotlight;
      assert.equal(game.plays.length, index + 1);
      assert.equal(game.fieldContext.lastPlayId, String(play.id));
      assert.equal(game.plays.at(-1).text, frame.caption);
      assert.equal(game.period, play.period.number);
      assert.equal(game.clock, play.clock.displayValue);
      assert.equal(game.homeAway === "home" ? game.selectedTeam.score : game.opponent.score, Number(play.homeScore));
      assert.equal(game.homeAway === "home" ? game.opponent.score : game.selectedTeam.score, Number(play.awayScore));
      assert.equal(game.leaders.every((category) => category.leaders.length === 0), true,
        "final box-score leaders must not leak into earlier frames");
      assert.ok(game.highlights.every((event) => game.plays.some((entry) => entry.id === event.id)));
      if (frame.event) {
        assert.equal(frame.event.id, String(play.id));
        if (frame.event.teamId === null) {
          assert.equal(frame.event.kind, "basketball-timeout");
          assert.match(play.text, /official.*timeout/i);
          assert.equal(play.team?.id, undefined, "official timeouts must not invent a team");
        } else {
          assert.ok(competitors.some((team) => String(team.team.id) === frame.event.teamId));
        }
      }
      if (index !== frames.length - 1) assert.equal(game.state, "live");
    }
    const selected = competitors.find((team) => String(team.team.id) === option.teamId);
    assert.equal(frames.at(-1).spotlight.selectedTeam.score, Number(selected.score));
  });
}
