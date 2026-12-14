# Complete game fixtures

**240 complete ESPN game summaries**: 62 NFL, 68 NCAAF,
**50 NBA, 50 NCAAM and 10 NCAAW**, gzip-compressed to keep the repository small. Football
includes every reported drive and play; basketball retains the complete flat
`plays` array. Nine summaries use direct AP News links in article text instead
of redirects containing recipient information. No game data was changed.
`manifest.json` records source/game URLs, capture times, SHA-256 hashes of the
uncompressed stored fixtures, final scores, drive/play counts, periods, and play types.

The Cowboys–Eagles game (`nfl/401873009.json.gz`, 187 plays, Dallas 38–21
Philadelphia) is a separate bundled replay source. It is intentionally not in
the test corpus manifest; `test/replay.test.js` validates its replay.

## 10 NCAAW games (captured November 24, 2026)

`womens-college-basketball/<eventId>.json.gz` adds **10 games, 4,664 plays**
(385–536 per game), all starting February 1, 2026 UTC. Both competitors in every
matchup were confirmed as FBS schools using ESPN's current football group 80.
Michigan–Michigan State (`401825313`) includes a fifth-period overtime.
The complete raw responses and their hashes are appended to the shared manifest;
the original 230 entries are unchanged. See the
[validation report](../../../docs/ncaaw-validation.md) for all ten games and the
NCAAM parity checks. `test/ncaaw.test.js` and the shared basketball fixture tests
check these offline, including all four quarters, Q2 halftime, scoring, leaders,
play ordering, and exact source fields from both team perspectives.

## Original 100 basketball games (captured November 6, 2026)

The basketball snapshots follow the existing per-league catalog structure:

- `nba/<eventId>.json.gz`: **50 games, 23,678 plays** (419–541 per game).
- `mens-college-basketball/<eventId>.json.gz`: **50 games, 24,350 plays**
  (369–598 per game).
- The shared `manifest.json` appends their 100 entries after the original 130
  football entries. Every original football entry and all 131 football gzip
  files (including the separate replay) were verified unchanged against a
  pre-capture SHA-256 baseline.

Actual game-start windows, in **UTC**, are discontinuous:

- NBA: 49 Lakers games from **October 22, 2025–February 6, 2026**, plus
  Orlando at Phoenix on **November 6, 2026** (November 5 locally).
- NCAAM: 17 games from **February 1–5, 2026** and 33 from
  **November 1–6, 2026**. Some November 6 UTC starts were November 5 locally.

All were downloaded afresh from ESPN's public, unofficial
`https://site.api.espn.com/apis/site/v2/sports/basketball/{league}/summary?event={id}`
endpoint, with one-second pauses between basketball summary requests within a
batch. The IDs came from the earlier research list in
[data sources](../../../docs/data-sources.md#basketball-probe-and-collection-status-november-56-2026):
NCAAM single-day scoreboards and the Lakers' `teams/13/schedule?season=2026`.
That public schedule was fetched again to select replacement NBA game
`401810595` (Philadelphia at Los Angeles). Candidate `401810234` was excluded:
its header reported Los Angeles 143–135 Utah, while the final play reported
141–135. No scores or plays were fabricated, repaired, pruned, or reordered in
the stored responses. Fresh captures may differ from the earlier research;
for example, `401906770` now contains 440 plays rather than the earlier 437.

The manifest retains source/game URLs, capture times, fixture SHA-256,
team IDs, final scores, play counts, periods and play types. For compatibility,
`kickoffAt` means the scheduled game start for basketball too, and `driveCount`
is zero. The raw basketball plays preserve IDs, text, clocks, periods, score
snapshots, participant IDs, shot metadata, and original provider ordering.

`node --test test/basketball-fixtures.test.js` runs entirely offline. It checks
exact league/file counts and uniqueness, gzip/JSON integrity and SHA-256,
matching event/league IDs, completed status, `playByPlaySource: "full"`, all
regulation periods, final-score agreement with an end-game marker, and manifest
metadata. Every play is passed through the basketball adapter from **both team
perspectives**, checking text, type, clock, period, scores and participant IDs;
reversing the input must produce the same normalized order. Independently
transcribed NBA/NCAAM play IDs cover assisted threes, missed free throws
(including a miss with positive `scoreValue`), compact college types, blocks,
and opening/closing source markers. Capture rejection cases cover incomplete,
wrong-league, duplicate-play, score-mismatched and truncated responses. Capture-day
validation passed **104/104 basketball fixture tests**; the full `npm test` run
reported **1,030 passed, zero failed, two skipped** (the optional Chromium
rendering tests require `BASKETBALL_CHROME_BIN`). `git diff --check` also passed.

Limitations: this is a convenience sample, not a representative league sample;
NBA is Lakers-heavy, NCAAM includes some non-Division-I opponents, and neither
league's sample includes overtime. Historical summaries do not prove live
polling behavior, correction timing or delivery order. Provider sequence reuses,
corrections, missing athlete names, and invalid/sentinel shot coordinates are
preserved, not fixed. The existing shared play comparator puts `End Period`
after ESPN's basketball `End Game` type within a period; the tests verify the
source end-game marker without claiming that the adapter's last event is that
marker. No production adapter changes are included in this fixture addition.
ESPN reachability does not grant redistribution rights or a stable API contract;
see [data-source access limitations](../../../docs/data-sources.md).

## Original 50 saved games

NFL (2026):
- Patriots–Bears, October 22 — **401873010**, 180 plays (requested example).
- Giants–Texans, October 25 — **401873016**, 182 plays, overtime.
- Bengals–Ravens, October 25 — **401873012**, 170 plays.
- Packers–Lions, October 25 — **401873020**, 183 plays, blocked field goal and fumbles.
- Chiefs–Seahawks, October 25 — **401873022**, 173 plays.
- Steelers–Saints, October 25 — **401873011**, 168 plays.
- Browns–Titans, October 25 — **401873013**, 183 plays.
- Colts–Vikings, October 25 — **401873014**, 168 plays.
- Buccaneers–Panthers, October 25 — **401873018**, 165 plays, defensive PAT return and muffed-punt recovery.
- Broncos–Cardinals, October 25 — **401873019**, 197 plays.
- Texans–Jaguars, October 18 — **401872996**, 186 plays.
- Bears–Falcons, October 18 — **401872999**, 182 plays.
- Ravens–Browns, October 18 — **401872997**, 183 plays.
- Titans–Colts, October 18 — **401873003**, 180 plays.
- Jets–Patriots, October 18 — **401873001**, 187 plays.
- Saints–Giants, October 18 — **401873000**, 212 plays.
- Panthers–Eagles, October 18 — **401872998**, 199 plays.
- Steelers–Buccaneers, October 18 — **401873002**, 221 plays.
- Cardinals–Rams, October 18 — **401873004**, 187 plays.
- Chargers–Chiefs, October 18 — **401873006**, 178 plays.
- Bills–Raiders, October 18 — **401873005**, 189 plays.
- Cowboys–Packers, October 18 (local) — **401873007**, 206 plays.
- 49ers–Falcons, October 25 — **401873017**, 179 plays.
- Dolphins–Jets, October 25 — **401873015**, 167 plays.
- Rams–Raiders, October 25 — **401873021**, 192 plays.

NCAAF (October 24, 2026 local time):
- Ole Miss–Texas — **401856732**, 215 plays (requested example).
- BYU–UCF — **401856835**, 194 plays, double overtime.
- Indiana–Michigan — **401858496**, 174 plays, overtime and reused play sequences.
- Texas A&M–Alabama — **401856727**, 180 plays, interception-return touchdown.
- Tennessee–South Carolina — **401856731**, 198 plays.
- Texas Tech–Cincinnati — **401856840**, 198 plays.
- Vanderbilt–Kentucky — **401856729**, 154 plays.
- LSU–Auburn — **401856728**, 194 plays.
- Oregon–Illinois — **401858495**, 176 plays.
- USC–Wisconsin — **401858500**, 165 plays.
- Pittsburgh–Miami — **401858274**, 186 plays, safety.
- Michigan State–UCLA — **401858499**, 175 plays.
- Houston–Utah — **401856837**, 173 plays, interception touchback.
- Iowa–Minnesota — **401858497**, 176 plays.
- Boise State–Washington State — **401860907**, 174 plays.
- California–SMU — **401858270**, 178 plays.
- Rutgers–Northwestern — **401858498**, 171 plays.
- Iowa State–Arizona — **401856838**, 177 plays.
- West Virginia–TCU — **401856841**, 179 plays.
- Rice–Florida Atlantic — **401862809**, 185 plays, safety.
- Western Michigan–Toledo — **401866450**, 194 plays.
- Baylor–Kansas — **401856834**, 200 plays, conversion-only nullification.
- Akron–Kent State — **401866446**, 173 plays.
- Miami (OH)–Central Michigan — **401866476**, 187 plays.
- Oklahoma–Mississippi State — **401856730**, 178 plays.

## 50 additional saved games

Twenty-five NFL games from October 4–11 and twenty-five NCAAF games from
October 10–24, 2026. The new college snapshots include UTSA–Tulane
(`401862811`), whose TLN 28 incompletion provides a named-target regression.
The new NFL snapshots include defensive fumble-return touchdowns and a
kickoff-return touchdown. The [manifest](manifest.json) lists every matchup,
source URL, capture timestamp, hash, and play count.

## October 29–November 1, 2026 ranked slate

Added 18 completed NCAAF Top 25 matchups from October 31 (including the
Texas State–Boise State game that kicked off November 1 UTC) and 12 completed
NFL games from October 29–November 1: **5,470 additional plays**. The two
remaining NFL games on this slate, Eagles–Commanders (`401873035`) and
Bears–Seahawks (`401873036`), were still scheduled when captured and cannot
yet meet the completed-game fixture requirements. The [manifest](manifest.json)
lists every captured matchup. The new plays include NFL overtime and a safety,
college overtime, nullified punt-return touchdowns with enforced penalties,
and a declined foul followed by a separately enforced identical foul.

Football total: **23,849 unique plays**. The football corpus includes holding, false starts,
pass interference, roughing the passer, offsetting penalties, intentional
grounding, nullified plays, sacks, interceptions, own/opponent fumble recoveries,
punts/returns, missed/blocked field goals, touchdowns with bundled XP/two-point
attempts, a separate defensive two-point conversion, safeties, blocked-punt
touchdowns, timeouts, and period/game endings. It does not contain every possible
event; synthetic tests still cover separate extra points and non-scoring blocked punts,
current live situations, and missing/corrected data.

## Tests and limitations

`npm test` reads these files locally and **never fetches ESPN**. The football full-game
tests check file integrity, all four quarters, known final scores through the
API adapter, then every play from both teams' perspectives: recent-play text,
scores, clock/period, ball/line-to-gain bounds, possession, and highlight safety.
Every confirmed spot is also tested with the current drive temporarily omitted
to verify that a feed gap retains the spot without treating older scoring
entries from previous drives as new touchdowns. Timeout and period markers
use the latest real play within the current drive, not placeholder coordinates.

Historical summaries are not archived live polls. The replay builds current-drive
prefixes and header scores from real play data; it cannot prove live situation
availability, polling latency, delivery order, or later provider corrections.
USC–Wisconsin includes revised, untimed duplicate-sequence entries around the
first quarter break; several saved play endpoints also differ from the following
snap by a yard. A separate next-snap spot audit also finds larger discrepancies
on some penalty and punt entries (for example, Iowa–Minnesota `401858497731`
and Rice–FAU `401862809242`). A historical replay cannot use a future snap
to correct a live display; these are source limits and potential fallback work,
not evidence of live-feed timing.
Pittsburgh–Miami incompletion `401858274811` has a named MIA 5 start but numeric
goal-line coordinates that contradict it. Without a trustworthy live situation
the fallback deliberately leaves its ball unavailable rather than guessing.
Some play sequences are duplicated or reset: the Indiana–Michigan overtime end
marker has sequence `42`, while the preceding OT play is `158`. In Texas–Ole
Miss, the Q3 14:58 incompletion has a wallclock timestamp from after the quarter.
The adapter and replay order by period, terminal-marker status, and valid play
sequence, using wallclock and game clock to break reused-sequence ties without
modifying the saved source. Entries without valid sequences use a separate
deterministic fallback group: clock first in regulation and wallclock first in
overtime. This preserves clock corrections and untimed college overtime, while
keeping reused-sequence terminal markers last. End-period entries must not invent a
live ball position. The replay corrects an isolated stale score on a revised
non-scoring play when both adjacent plays confirm the same score.

Independent regression checks record expected play IDs, succeeding spots, and
penalty types/yardage instead of deriving all expectations from the production
sorter or provider endpoints. They cover reused-sequence alerts, 93 individually
transcribed text-only college Penalty plays and 36 enforced fouls attached to
actual plays with live/replay parity. Expanded corpus checks cover all 142
reported kneels (without defensive loss alerts) and 133 confirmed turnovers on
downs. Invalid nullified results and ambiguous blocked-kick endpoints do not
establish ball spots. A timeout misattached to an old drive
cannot revive its earlier possession's endpoint. Controlled adjacent fresh polls
also verify that every newly classified event actually reaches the browser
tracker, separately from historical delivery timing and event-age suppression.
All 2,228 ordinary incompletions with trustworthy starts are independently
checked against their starting scrimmage spot. Texas–Ole Miss play
`401856732698` has a bad goal-line endpoint
and a spurious 70-yard end distance; its valid start confirms MISS 27, and the
replay must show third-and-three there rather than MISS 0.

To inspect a complete response:

```sh
gunzip -c test/fixtures/games/nfl/401873010.json.gz
```

To append a completed game without replacing the existing snapshots:

```sh
node scripts/capture-game-fixtures.js college-football:401856726
```

The example ID is not in this corpus; duplicate IDs are rejected. Supply
multiple `league:ID` arguments to add several games at once.
Basketball uses the same command with `nba:ID`,
`mens-college-basketball:ID` or `womens-college-basketball:ID`. Normal append mode refuses to overwrite an
existing gzip file, even if that file is absent from the manifest. All requested
summaries must validate before a batch is written. For a new basketball capture,
use small batches and verify the target league counts afterwards.
`--refresh-all` deliberately recaptures every existing game instead. The script
is network-dependent, validates complete play-by-play, and records the source,
capture time, and hash. It is not part of the tests or app startup.
These fixtures are test samples, not an open-data license or a production feed;
see [data-source access limitations](../../../docs/data-sources.md).
