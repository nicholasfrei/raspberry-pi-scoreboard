import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createReplayFrames } from "../src/replay.js";
import { createBallPositionTracker } from "../public/ball-position.js";
import { illustratedDrive, lastDriveSnap } from "../public/drive-illustration.js";

// Unmodified ESPN summary captured 2026-11-06 from:
// https://site.api.espn.com/apis/site/v2/sports/football/college-football/summary?event=401862817
// Completed-game prefixes exercise recorded plays, not saved live situations.
const summary = JSON.parse(gunzipSync(await readFile(new URL("fixtures/utsa-fau-timeouts.json.gz", import.meta.url))));
const frames = createReplayFrames(summary, { id: "401862817", league: "college-football", teamId: "2636" });
const timeouts = frames.flatMap((frame, index) => frame.spotlight.fieldContext.lastPlayType === "Timeout" ? [index] : []);
const drive = (frame) => frame.spotlight.drives.find((item) => item.id === frame.spotlight.currentDriveId);
const illustration = (frame) => {
  const current = drive(frame);
  return illustratedDrive({ ...current, direction: current.teamId === "2636" ? "right" : "left" });
};

test("UTSA–FAU: all seven timeouts preserve the ball, line to gain and last actual snap", () => {
  assert.equal(timeouts.length, 7);
  for (const index of timeouts) {
    const before = frames[index - 1];
    const paused = frames[index];
    const label = paused.caption;
    assert.deepEqual(paused.spotlight.ball, before.spotlight.ball, label);
    assert.equal(paused.spotlight.possessionTeamId, before.spotlight.possessionTeamId, label);
    assert.equal(drive(paused).plays.at(-1).snapPercent, null, `${label}: timeout is not a snap`);
    assert.equal(drive(paused).plays.at(-1).down, null, `${label}: timeout has no snap down`);
    assert.equal(drive(paused).plays.at(-1).distance, null, `${label}: timeout has no snap distance`);
    assert.equal(lastDriveSnap(drive(paused).plays)?.id, lastDriveSnap(drive(before).plays)?.id, label);
    assert.deepEqual(illustration(paused), illustration(before), `${label}: completed route must not retreat`);
  }
});

test("UTSA–FAU: cached timeout snap metadata cannot erase the preceding run", () => {
  const index = frames.findIndex((frame) => frame.spotlight.fieldContext.lastPlayId === "401862817896");
  const current = structuredClone(drive(frames[index]));
  // Older server responses can still contain the timeout's copied snap spot.
  current.plays.at(-1).snapPercent = 42;
  assert.equal(lastDriveSnap(current.plays)?.id, "401862817889");
  assert.deepEqual(illustratedDrive({ ...current, direction: "left" }), illustration(frames[index - 1]));
});

test("UTSA–FAU: a poll that skips the 34-yard run uses its confirmed endpoint during the timeout", () => {
  const index = frames.findIndex((frame) => frame.spotlight.fieldContext.lastPlayId === "401862817896");
  const tracker = createBallPositionTracker();
  assert.equal(tracker.observe(frames[index - 2]).ball.label, "UTSA 42");
  for (let poll = 0; poll < 2; poll++) {
    const paused = tracker.observe(frames[index]);
    assert.equal(paused.ball.label, "UTSA 8");
    assert.equal(paused.ball.percent, 8);
    assert.equal(paused.ball.firstDownPercent, 0);
  }
  assert.equal(tracker.observe(frames[index + 1]).ball.label, "UTSA 9", "the next real snap moves the ball normally");
});

test("UTSA–FAU: an adjacent timeout holds a confirmed spot, including first load and repeated polls", () => {
  for (const index of timeouts) {
    const tracker = createBallPositionTracker();
    tracker.observe(frames[index - 1]);
    for (let poll = 0; poll < 2; poll++) {
      const paused = tracker.observe(frames[index]);
      assert.deepEqual(paused.ball, frames[index - 1].spotlight.ball, frames[index].caption);
      assert.equal(paused.ballHeld, true);
    }
    assert.deepEqual(createBallPositionTracker().observe(frames[index]).ball, frames[index - 1].spotlight.ball);
  }
});
