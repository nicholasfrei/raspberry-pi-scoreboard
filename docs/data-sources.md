# Data sources and access terms

[Documentation](README.md) · [Display behavior](display-behavior.md)

## What the app uses

Football Scoreboard uses ESPN's publicly reachable, **unofficial** JSON endpoints
for NFL and NCAA football schedules, team metadata, game summaries, and matchup
details. The backend also normalizes NBA and men's or women's college basketball schedules,
team metadata, summaries, play-by-play, and leaders for explicitly configured
favorites.
No API key is required. Endpoint paths follow this pattern:

```text
https://site.api.espn.com/apis/site/v2/sports/football/{league}/teams/{teamId}
https://site.api.espn.com/apis/site/v2/sports/football/{league}/teams/{teamId}/schedule
https://site.api.espn.com/apis/site/v2/sports/football/{league}/summary?event={eventId}
```

`{league}` is `nfl` or `college-football`. The app discovers game IDs from the
selected team's schedule rather than hard-coding a matchup. Returned fields
vary by game: play-by-play, field position, predictions, broadcasts, and artwork
may be missing. These endpoints have no established support contract, schema
guarantee, or verified live-latency guarantee for this project. The app's
10-second pregame/live (five-minute otherwise) browser polling interval is not a
provider freshness or access guarantee.

Basketball uses the corresponding first-party paths:

```text
https://site.api.espn.com/apis/site/v2/sports/basketball/{nba|mens-college-basketball|womens-college-basketball}/teams/{teamId}
https://site.api.espn.com/apis/site/v2/sports/basketball/{nba|mens-college-basketball|womens-college-basketball}/teams/{teamId}/schedule
https://site.api.espn.com/apis/site/v2/sports/basketball/{nba|mens-college-basketball|womens-college-basketball}/summary?event={eventId}
```

Basketball summaries use a flat `plays` array (rather than football's drives)
and report points, assists, and rebounds leaders. The adapter orders events by
period and sequence, preserves score snapshots and participant IDs, and does
not infer football-style possessions. Shot metadata preserves valid provider
coordinates and explicit `foot`/`feet` distances separately. The browser prefers
the coordinates, with labeled distance-based randomized locations for unlocated
college field goals; it never writes those estimates back as provider coordinates.

### FBS yard-line aliases

`public/fbs-yardline-aliases.js` records a 2026 ESPN game ID, header
abbreviation, and *observed play-text yard-line label* for each of 138 FBS
teams. Labels are not always the header abbreviation: Arizona has `ARIZ` in
event `401856838` and `ARI` in event `401856842`; other feeds use names such
as `Jax St` or `State`. `public/play-trajectory.js` resolves these only for
participants in the current matchup, and rejects labels shared by both teams.
To check the 138 representative observations against ESPN's live summaries,
run `node scripts/audit-fbs-yardline-aliases.js` (90 event requests). The
ordinary test suite uses the recorded evidence and does not make API requests.

## Background: ESPN and StatBroadcast research

The following college-football comparison was researched **October 26, 2026**,
using provider pages, terms, and first-party responses. It preserves the
Arkansas-based evidence behind the feed selection, not a statement that this
project supports only Arkansas or a fresh verification of every NFL field.
Endpoint observations are snapshots, not an API contract or live latency measurement.

**ESPN's summary response was the stronger technical fit:** structured plays,
possession-team IDs, down/distance, and field position can drive a schematic
football field. This is a technical comparison, not an access/reuse recommendation. [5]

### StatBroadcast and StatMonitr

The [Arkansas calendar](https://www.statbroadcast.com/events/schedule.php?live=0&gid=ark)
belongs to **StatBroadcast**. **StatMonitr** is its media product;
**StatBroadcast Live** is its fan-facing product. The calendar is an event-listing
page, not documented API access. Arkansas's StatMonitr page says feeds are for
working media/event staff and “not meant to be shared with the public viewing
audience”; some require a passcode from on-site media relations. StatBroadcast
requires written consent for custom clients. It is not integrated into this app. [1][2][3]


## Reproducible ESPN evidence

### College shot-location audit (November 24, 2026)

Searching the saved college play descriptions for `foot`/`feet` found **4,214**
distance-bearing NCAAM attempts across 50 games and **717** NCAAW attempts across
10 games. All observed descriptions use the hyphenated `N-foot` spelling; the
parser also accepts `N foot`, `N feet` and decimal distances. Examples include
NCAAM `401906770120749284`, “Jamie Phillips Jr. misses 24-foot three point jumper,”
and NCAAW `401825312118320892`, “Chazadi Wright makes 24-foot three point jumper
(Hannah Stuelke assists).”

Every **6,028 NCAAM** and **1,210 NCAAW** field-goal attempt in this saved sample
already has valid coordinates. This establishes support in both college feeds,
not a guarantee for every game or live snapshot. The offline regression
`test/college-basketball-shots.test.js` checks all of them, then removes coordinates
to verify the fallback against each explicitly reported distance. Attempts with
neither coordinates nor distance remain unavailable; free throws are not estimated.

### NCAAW FBS validation (November 24, 2026)

Ten completed women's summaries were retrieved and appended to the shared catalog:
**4,664 plays**, including Michigan–Michigan State overtime. Both competitors in
each game were confirmed against ESPN's season-specific FBS directory. NCAAW uses
the same normalization as NCAAM, with four ten-minute quarters, halftime after Q2,
and overtime beginning at period 5 instead of period 3. See the
[ten-game validation report](ncaaw-validation.md) for IDs, results and checks.
The ordinary regression tests use these saved responses without network access.

### Bundled basketball regression catalog (November 6, 2026)

Following the explicit fixture-catalog request, **50 NBA and 50 NCAAM completed
summaries** were downloaded afresh and added to the existing gzip catalog and
shared manifest under `test/fixtures/games/`. This supersedes the earlier
external-only/synthetic-only collection status below, without changing the
external research script or its output rules. The ordinary tests remain offline.

The new snapshots preserve **48,028 plays** and every other returned field.
NBA starts span October 22, 2025–February 6, 2026 (49 Lakers games), plus
Orlando–Phoenix on November 6, 2026 UTC. NCAAM starts cover February 1–5 and
November 1–6, 2026 UTC. These are discontinuous sample windows, not complete
slates. Source summary URLs, capture times and SHA-256 hashes are in the
manifest; all 130 existing football entries and all 131 football gzip files
were verified unchanged against the pre-capture baseline.

Candidate NBA summary `401810234` returned HTTP 200 but disagreed internally:
header 143–135, end-game play 141–135. It was excluded, not corrected. A fresh
HTTP 200 fetch of the public Lakers `teams/13/schedule?season=2026` supplied
replacement `401810595`; all 100 accepted summaries passed full-play, period,
team, final-score and integrity checks. No API/network block prevented the
completed capture; no proxy, credentials or alternate/private endpoints were
used. Public access is not a redistribution license or permission from ESPN.

See the [fixture catalog README](../test/fixtures/games/README.md#original-100-basketball-games-captured-november-6-2026)
for counts, paths, selection bias, adapter/play-data limitations, offline
validation and the append-only capture command.

### Basketball probe and collection status (November 5–6, 2026)

The following describes the earlier external research capture, not the newly
bundled catalog above. Its ID list is the starting index for the bundled sample,
except for the excluded/replaced NBA game documented above.

Earlier shape probes observed NBA game `401909936` (160 plays; live at the time,
not completed) and men's-college game `401906770` (Florida 88–57 Jacksonville;
437 plays across both halves). Both were later re-fetched as completed summaries
and are included in their league's 50-feed capture, but neither is one of the ten
deep-inspection samples below.

The initial broad query form `dates=20261020-20261105&limit=1000` returned HTTP
400 for both leagues. A single-day men's-college scoreboard request with
`dates=20261104&limit=10` returned HTTP 200 and 10 events. An NBA scoreboard
request with a date filter returned HTTP 403, but this was specific to that
query: the ordinary NBA scoreboard (`?limit=10`) returned HTTP 200, and the
public team schedule already used by this app,
`/basketball/nba/teams/13/schedule?season=2026`, returned HTTP 200 with 82 Lakers
events. The collection used that schedule only as an ID index, then retrieved
each game through the regular public summary endpoint. No proxy, credentials,
private endpoint, or access-control workaround was used.

Collection completed in five batches of 10 unique game IDs per league, with
one-second pacing and SHA-256 verification. The men's-college feeds were
discovered from one-day scoreboards across **October 1–November 5, 2026** and
**February 1–10, 2026**. NBA IDs came from the Lakers' season schedule
(`teamId=13`, `season=2026`). All **100/100 full game summaries**—50 per league—
including complete play-by-play were saved outside the repository. Previously
observed probes `401906770` and `401909936` were fetched again and included as
the tenth game in their first batches. Every captured summary passed SHA-256
verification.

The completed-game audit inspected **10/10 games**, five per league:

| League | Game ID | Matchup | Plays | Periods |
| --- | --- | --- | ---: | --- |
| NCAAM | `401808208` | Alabama at Florida | 545 | 2 halves |
| NCAAM | `401825486` | Purdue at Maryland | 434 | 2 halves |
| NCAAM | `401827659` | Iowa State at Kansas State | 425 | 2 halves |
| NCAAM | `401825487` | Illinois at Nebraska | 410 | 2 halves |
| NCAAM | `401820714` | Syracuse at North Carolina | 477 | 2 halves |
| NBA | `401809244` | Golden State at LA Lakers | 477 | 4 quarters |
| NBA | `401809951` | Minnesota at LA Lakers | 462 | 4 quarters |
| NBA | `401809968` | LA Lakers at Sacramento | 513 | 4 quarters |
| NBA | `401809977` | Portland at LA Lakers | 518 | 4 quarters |
| NBA | `401809991` | LA Lakers at Minnesota | 466 | 4 quarters |

Across the ten inspected games, the deterministic audit counted 422 fouls,
1,465 field-goal events (including 578 three-point attempts), 459 free throws,
427 assist descriptions, 864 rebounds, and 1,054 score transitions. All audited
games had the expected halves or quarters. The audit flagged 527 sequence
regressions/reuses or explicit review/correction markers; ordering by period and
sequence moved 610 play positions relative to provider response order. Per-game
counts and moved-play IDs are in the external manifest. Feed-specific findings:

- Free throws use compact event types such as `MadeFreeThrow`; the description
  distinguishes makes from misses. Missed free throws still carry `scoreValue: 1`.
- `scoreValue: 3` and `pointsAttempted: 3` can describe a missed three; use
  `scoringPlay` and score deltas, not positive `scoreValue` alone, to identify a
  score. Three-point text includes forms such as “three point jumper.”
- `Block Shot` is a separate defensive-stat event, not another field-goal
  attempt; it is excluded from field-goal classification and counts.
- Assist text appears as “(Player Name assists)” and participant objects may
  contain athlete IDs without display names. The inspected examples did not
  include overtime, so overtime ordering remains covered by synthetic tests.

The research runner makes one-day scoreboard requests with `limit=10` for
NCAAM, discovers NBA IDs from a selected team's season schedule, fetches and
verifies summaries in batches of 10, checkpoints the external manifest between
batches, hashes raw files, and audits five complete games per league. HTTP
403/429 still stops that source and is recorded. Repeat the completed collection
with the same external output directory:

```sh
OUT=/absolute/path/outside/the/repository/ncaam-batches
node scripts/capture-basketball-research.js --allow-network \
  --start 20261001 --end 20261105 --output "$OUT" --league mens-college-basketball
node scripts/capture-basketball-research.js --allow-network \
  --start 20260201 --end 20260210 --output "$OUT" --league mens-college-basketball
node scripts/capture-basketball-research.js --allow-network \
  --start 20260201 --end 20260210 --output "$OUT" --league nba \
  --nba-team-id 13 --nba-season 2026
```

The output manifest combines the two leagues and resumes valid, hash-checked
captures. The NBA command uses the existing public schedule path; its date range
is retained for a uniform CLI but does not control NBA ID discovery. The
`--allow-network` flag is an explicit operator confirmation, **not a grant of
ESPN permission**. Raw summaries are copyrighted provider data; keep them
private and outside the repository unless separate permission and fixture
conventions allow otherwise. At that research stage, checked-in basketball
tests were synthetic and made no network requests; the later bundled catalog
adds real-game coverage without enabling network access in tests.

The 50 men's-college IDs, grouped by verified batch, are:

```text
NCAAM batch 1: 401906770, 401920982, 401920409, 401906769, 401909562, 401920679, 401924856, 401913525, 401906863, 401911390
NCAAM batch 2: 401918947, 401925811, 401909738, 401906848, 401921801, 401906757, 401920422, 401929372, 401920232, 401902276
NCAAM batch 3: 401920191, 401920410, 401922290, 401926142, 401928853, 401929450, 401927361, 401929438, 401909726, 401906864
NCAAM batch 4: 401909563, 401925754, 401913526, 401808208, 401825486, 401827659, 401825487, 401820714, 401820817, 401814556
NCAAM batch 5: 401808218, 401820715, 401822927, 401822928, 401820716, 401828407, 401820718, 401825493, 401827661, 401825492
```

The 50 NBA IDs, grouped by verified batch, are:

```text
NBA batch 1: 401909936, 401809244, 401809951, 401809968, 401809977, 401809991, 401809506, 401810010, 401810018, 401810034
NBA batch 2: 401810040, 401810053, 401810077, 401809787, 401810086, 401810108, 401810137, 401809801, 401809820, 401810163
NBA batch 3: 401810172, 401810191, 401810193, 401810217, 401809836, 401839699, 401810234, 401810250, 401810273, 401809241
NBA batch 4: 401810301, 401810315, 401810340, 401810356, 401810369, 401810378, 401810396, 401810417, 401810424, 401810441
NBA batch 5: 401810456, 401810462, 401810472, 401810488, 401810503, 401810516, 401810526, 401810543, 401810563, 401810574
```

The [2026 Arkansas schedule][4] identified **401856726**, Arkansas at Vanderbilt on October 17, as the latest completed game at research time. Its [summary][5] reports Arkansas 31–21 Vanderbilt. This is a historical sample, not the current matchup; use schedule-discovered event IDs when inspecting other games.

Observed paths in that summary:

- `header.competitions[0]`: final status, competitors and scores, plus `playByPlaySource: "full"`.
- `drives.previous[].plays[]`: detailed plays, with `id`, `sequenceNumber`, `text`, `period.number`, and `clock.displayValue`.
- Play `40185672612`: starts at `VAN 25` with `down: 1`, `distance: 10`, `yardLine: 25`, `yardsToEndzone: 75`, `team.id: "238"`; ends at `VAN 39` with `yardLine: 39` and `yardsToEndzone: 61`.
- The response's `header.links` supplies both Gamecast and Play-by-Play URLs; ESPN's rendered Play-by-Play page independently shows the matching 14-yard run. [5][8]

**Implementation implications:** treat positions as possession-aware football state, not a literal camera direction or player-tracking coordinate. Validate orientation against both teams and turnovers. Prefer a verified live situation when available; this final-game sample had no top-level `situation` or `drives.current`, so their live presence/shape remains unverified. Historical play endpoints can support replay or a clearly labeled last-play view, but must not silently become “current possession” after a final. Treat absent fields as unknown. Any refresh interval is an application choice, not proof of provider freshness or permission to poll.

## Primary sources

1. [Arkansas StatMonitr page](https://www.statbroadcast.com/events/statmonitr.php?gid=ark) — audience/access notice and calendar link.
2. [StatBroadcast platform overview](https://www.statbroadcast.com/stats.php) — product names, integrations, scoreboard outputs, public-feed delay footnote.
3. [StatBroadcast terms](https://www.statbroadcast.com/terms.php) — access restrictions and availability disclaimer.
4. [ESPN Arkansas 2026 schedule][4] — observed event discovery.
5. [ESPN summary, event 401856726][5] — observed JSON fields.
6. [Official StatBroadcast demos](https://www.statbroadcast.com/demos.php) → [football fan demo](https://stats.statbroadcast.com/broadcast/?id=1), which redirected in the research browser to the [mobile demo](https://stats.statbroadcast.com/mobile/?id=1); displayed Ohio State 34–23 Notre Dame, final.
7. [Disney/ESPN US terms](https://disneytermsofuse.com/english/) — §§2.A, 2.B.x, 3.A, and 6.
8. [ESPN Arkansas–Vanderbilt Play-by-Play](https://www.espn.com/college-football/playbyplay/_/gameId/401856726) — human-readable play evidence and terms link.

[4]: https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/8/schedule?season=2026
[5]: https://site.api.espn.com/apis/site/v2/sports/football/college-football/summary?event=401856726
