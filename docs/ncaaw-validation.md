# NCAAW FBS validation

Retrieved ten complete ESPN women's basketball summaries on November 24, 2026.
All games started February 1, 2026 UTC. The responses contain **4,664 plays**;
one game includes overtime. Original JSON is saved, gzip-compressed, under
`test/fixtures/games/womens-college-basketball/`. The shared manifest records
each source URL, capture timestamp, uncompressed SHA-256, score and play count.

## Retrieved games

Scores below are away–home.

| ESPN ID | Away at home | Final | Plays | Periods |
| --- | --- | --- | ---: | --- |
| 401817391 | Tennessee at UConn | 66–96 | 536 | Q1–Q4 |
| 401825312 | Iowa at UCLA | 65–88 | 439 | Q1–Q4 |
| 401807597 | Oklahoma at Texas | 70–78 | 448 | Q1–Q4 |
| 401807595 | Florida at Vanderbilt | 66–82 | 419 | Q1–Q4 |
| 401807593 | Alabama at LSU | 63–103 | 502 | Q1–Q4 |
| 401819692 | Louisville at California | 71–59 | 385 | Q1–Q4 |
| 401825313 | Michigan at Michigan State | 94–91 | 529 | Q1–Q4, OT |
| 401825314 | Nebraska at Ohio State | 71–90 | 481 | Q1–Q4 |
| 401827369 | TCU at Texas Tech | 60–62 | 450 | Q1–Q4 |
| 401827370 | Baylor at West Virginia | 60–70 | 475 | Q1–Q4 |

Discovery used the public scoreboard:
`https://site.api.espn.com/apis/site/v2/sports/basketball/womens-college-basketball/scoreboard?dates=20260201&groups=50&limit=1000`.
Summaries use the same site API as NCAAM, replacing the league slug with
`womens-college-basketball` and requesting `summary?event=<id>`.

The production team directory was also called against ESPN. Its women's
directory intersected with season-2026 football FBS group 80 returned **138
teams**, and both competitor IDs in all ten games belonged to that intersection.
This uses school IDs, not name matching; women's names such as Texas Tech
**Lady Raiders** are retained. As with NCAAM, FBS limits the team-search tab,
not opponents, existing configured favorites or directly opened games. Scores
uses a date-based **Top 25** view, matching NCAAM's existing behavior.

## Similarity to NCAAM

Both leagues use the existing basketball adapter, not separate women's parsing:

- Flat plays (including compact types such as `JumpShot`, `LayUpShot`, and
  `MadeFreeThrow`), ordered by the shared period/sequence comparator.
- The same scoring detection, team attribution, points, assists, rebounds,
  broadcasts, highlights and missing-data behavior.
- Preserved play IDs, text, scores, clocks and athlete IDs; both home and away
  perspectives are checked. Reversing the source array gives the same order.
- Every game covers fouls, field goals, threes, free throws, assists, rebounds,
  score transitions, period transitions and ordering corrections using the
  existing NCAAM research audit.
- Every game's normalized plays, leaders, highlights, ordering, broadcasts and
  probability fields are compared with the same input run through NCAAM logic.
- Independent source-play expectations check an Iowa assisted three and a missed
  free throw whose `MadeFreeThrow` type and positive `scoreValue` must not imply a make. Final
  scores agree with the source end-game marker in all ten games.
- NCAA court markings and no football possession/field position are shared.
  NCAAM and NCAAW also share the NBA-style last/all-shots controls: valid provider
  coordinates take priority, with labeled randomized distance-based estimates
  when college shot coordinates are missing. See the [shot-location audit](data-sources.md#college-shot-location-audit-november-24-2026).

The intentional timing differences are **four ten-minute quarters** rather than
two twenty-minute halves, halftime after **Q2** rather than H1, and first
overtime at **period 5** rather than period 3. Overtime clocks are five minutes.
Tests cover the actual overtime fixture and ensure Q1/Q3/Q4 breaks are not
misidentified as halftime. No estimated basketball halftime clock is invented.

## Reproduce offline

```sh
node --test test/ncaaw.test.js test/basketball-fixtures.test.js test/basketball-replay.test.js
npm test
npm start
```

Open `http://localhost:4173/?demo=basketball&game=ncaaw` for the bundled
Oklahoma–Texas replay, or the **NCAAW · FBS** tab in team search to add a favorite.
The capture maintenance command accepts `womens-college-basketball:<id>`; it
refuses duplicate fixtures and validates full games before appending them.

Validation run: `npm test` reported **1,308 passed, zero failed, two skipped**
(the optional Chromium rendering checks). The updated HTTP favorite route and
NCAAW source-play assertions also passed targeted reruns; `git diff --check`
passed. Browser checks confirmed the 138-team NCAAW search, historical Top 25
Scores page, and Oklahoma–Texas replay at a 1440 × 900 CSS-pixel preview viewport.
That scaled preview does not establish physical readability on the installed panel.

This is a small convenience sample, not coverage of all teams, multi-overtime,
postponements or real-time delivery behavior. Historical summaries do not
establish live-feed latency or a stable API contract. Public access does not
grant redistribution rights; see [data-source limitations](data-sources.md).
