# Display behavior

[Documentation](README.md) · [Choose your team](configuration.md)

## Games and updates

The display is laid out at a fixed **1920 × 1200 pixels (landscape)**.
It does not grow to fill a larger window or change layout at browser breakpoints.
In a smaller window, the entire canvas scales down uniformly to fit for preview;
its internal spacing and typography remain based on the 1920 × 1200 design.
The broadcast-style score panel groups each team with its score, puts the live
clock between the scores, and keeps possession/down/distance in a full-width strip.
Kickoff date and time remain at the top left beside the boxed broadcast listing.
The selected favorite normally appears as one button in that row; tapping it opens
the favorite-team list beneath the score panel. After removing the active favorite,
the game stays on screen and the button shows the first remaining favorite.
**Scores** sits beside the game status.
The field takes two-thirds of the gamecast width, with the full scrolling drive
panel in the remaining third. Both panels share a **550px row** at the native
1920 × 1200 canvas, including borders and inset; the 1206px-wide SVG viewport
stays about **532px high** in replay, live, halftime, countdown and between-game
views. The football field has no heading, legend, or footer caption. It preserves its
native **1000:440 aspect ratio** without stretching or cropping the field, logos,
or markers. The footer takes the remaining height; a genuine Next Up matchup
appears below the three game-leader columns when that height permits. With replay
controls or unusually tall score text, Next Up yields to leaders and feed status,
and the row can shrink as a last resort rather than clipping the footer. Replay
uses a compact two-column toolbar, and long drives scroll without enlarging the
row. A 12px bottom inset keeps the feed-status line inside the display.

When a basketball favorite is explicitly configured, that same row switches to
a branded court diagram and a full scrolling play-by-play list. Basketball does
not show football markers, down-and-distance, or drive controls. Its three
leader cards present points, assists, and rebounds. The court is a schematic,
not continuous tracking of players or the ball.

Both **NCAAM · FBS** and **NCAAW · FBS** team-search tabs use football FBS school
membership, while retaining each basketball team's own name and feed. NCAAM uses
two halves; NCAAW uses four ten-minute quarters, halftime after Q2, and overtime
starting at period 5. Both use NCAA court markings and the same play/leader logic.

### Basketball live context bar

For NBA, NCAAM and NCAAW, the full-width strip beneath the scores shows halftime
or a period break first, then team timeouts (`ALA TIMEOUT`) or official/TV timeouts.
Otherwise it highlights **6+ unanswered points in the current period**, including
free throws, such as `BAY 8–0 RUN · LAST 2:14`. The duration uses reported game
clocks, not wall-clock time; it is omitted when unavailable. Opponent points or
a new period end the run. Corrections, incomplete score history, or play-by-play
that trails the scoreboard do not produce a claimed run.

When no run or break applies, the strip shows `BAY LEADS BY 11` or `TIE GAME`.
It stays one large, stable line rather than rotating. Pregame remains `Countdown`,
and completed games always show **FINAL**. Existing offline/feed-delay notices
continue to override live context.

### Basketball shot charts

NBA, NCAAM and NCAAW courts default to **All shots**, showing every reported
field-goal attempt from both teams, including overtime, with a team-colored filled
circle for a make and a hollow circle for a miss. **Live** in the court's top-right
gutter switches to the last field-goal attempt. That marker remains through
timeouts, rebounds and free throws until the next field-goal attempt. The button
then says **All shots** to return to the full chart. The chosen mode stays across
polls for the current game; opening another game or reloading starts in All shots.
The controls use the existing button style without shrinking or covering the court.

Away shots are always plotted toward the left basket, home shots toward the right,
regardless of the selected favorite or quarter. ESPN's width/length coordinates
are rotated into the 94 × 50 ft court using its four-foot baseline offset. Valid
reported coordinates always take priority, including in college games. These
locations are not tracked trajectories or physical team direction.
Tap or keyboard-activate a marker to see its team, period, clock and play text;
tap the detail or press Escape on a marker to dismiss it.

The side key identifies each team and made/missed symbols. In All shots mode it
also shows cumulative shot and free-throw makes/attempts from the visible play
feed. Reported shots include heaves that may be excluded from official FG totals.
Free throws are counted separately, not plotted at invented locations.

For **college field goals only**, missing, out-of-court or placeholder coordinates
can fall back to an explicit distance in the play text, such as `24-foot` or
`24 feet`. A seeded randomized angle places the marker exactly that many feet
from the actual basket, across the wings, corners or top of the key. Angles are
restricted to the court boundaries without shortening the radius; long heaves
may extend beyond half court. The seed uses the league, game, play and shooting
team IDs, so refreshing, reloading, switching modes/favorites and replaying the
same shot do not relocate it. Provider corrections to distance or coordinates
still replace its location. Estimates have a dashed white ring, an **Estimated**
key, a status note, and an explicit distance/randomized-angle label in the marker's
accessible name and tap details. They are illustrative locations, not measured
shooting directions or a basis for spatial shot analytics.

Without either usable coordinates or an explicit usable college distance, the
shot remains unavailable. No distance is guessed from shot type or point value.
Unknown results are also omitted. An unlocated latest attempt clears the previous dot
rather than presenting an older shot as current. Refreshes replace the chart from
the current feed so corrections/removals take effect without duplicate dots. Replay
uses only shots taken through its selected play, including when stepping backward.
Existing feed-delay/offline notices apply to the last reported chart as well.
Pregame and football do not show shot-chart controls.
Both backboards, rims and nets remain visible on the basketball court at all
times. Only the basketball and its shadow appear during a made-score animation.
The ball launches from the scoring play's reported or labeled estimated location, using the same
coordinate transform as its shot marker, and enters the corresponding net (away
left, home right). The arc is illustrative, not a tracked flight path. Missing or
invalid locations without a usable college distance skip the ball animation;
the score highlight still appears. Misses remain hollow circles with no ball
animation. Makes retain filled shot markers. Reduced motion skips only the ball
animation, not the goals. Score previews use an available made-shot
location for the preview team, or omit the ball if none is available.

### Distance-first typography

The semantic `--type-*` tokens at the top of `public/styles.css` distinguish
distance-critical information from close-up detail. At native landscape size,
dashboard scores use 132px type, the clock 60px, quarter/halftime 32px, team
names 42px, and possession/down/distance 38px. Kickoff countdown digits use
104px; event headlines use 68px, with 84px updated scores for touchdown and
field-goal takeovers. The scores-page title, play-panel headings and drive
subheadings use 36px, 26px and 22px respectively. Play descriptions and full
player stats retain 22–25px detail type. The field diagram retains
SVG-coordinate lettering rather than inheriting the HTML type scale.

The **Scores** browser uses three columns at the target 1920px viewport, nearly
the full display width, and vertically scrolls to retain the full slate. Cards
use 76px scores, 36px team names, 24px status/kickoff/network text, and 52px logos;
league controls use 24px type. Long names and broadcast listings wrap. Only
this scrolling page reflows into two or one columns on smaller windows; the
main dashboard remains a uniformly scaled fixed canvas. The scores-page title,
league selector, refresh and Back controls remain at the top. The list scrolls
independently, with feed freshness or a delay/error warning pinned at the
bottom-right in the same style as the dashboard feed status. The week selector
shows regular-season weeks in ESPN's current season; it does not select past
seasons. Changing weeks cancels the previous browser request.

The **Favorites** scores tab combines every saved favorite's games across NFL,
NCAAF (including unranked/FCS teams), NBA and men's or women's college basketball. It uses
the current **Thursday–Wednesday** calendar week in the configured display time
zone, not each league's different week number. Completed games remain alongside
live and scheduled games through Wednesday; the window rolls at Thursday midnight.
The date range appears beside the tabs. Games are ordered by start time, and a
matchup between two favorites appears only once. Each card identifies its league
and opens that exact game without changing favorites. An empty saved roster stays
empty; new browsers use configured favorites (or the configured single team).
This view reuses the shared status-only favorite schedule cache and its adaptive
refresh/backoff policy, without requesting detailed summaries for every team.
Unavailable or stale schedules are reported rather than presented as an empty
successful week. The normal league tabs and their week/date controls are unchanged.

Surfaces retain the GitHub Dark Dimmed palette. Helper text, placeholders and
feed freshness share a stronger `--muted` foreground rather than the former
low-contrast gray. A larger pixel count or Retina screenshot does not establish
physical readability: check the 10-inch panel at the actual viewing distance.

The app prioritizes a live game for the selected team. Between games, it shows
the most recent final and previews the next matchup. **1 day (24 hours) before kickoff by default**,
the upcoming matchup replaces the final and shows a ticking **HH:MM:SS** countdown
in the score area, beginning at `24:00:00`. In **Settings → Next game countdown**,
choose **1, 3, 5, or 7 days**. The selection applies immediately on this device,
is saved across navigation and restarts, and also controls when scheduled favorites
enter the automatic display cycle. Longer windows keep the same total-hours format
(for example, 7 days starts at `168:00:00`). It ticks locally every second without
extra feed requests. At zero it waits at `00:00:00` until ESPN confirms play, then
restores the score. Unknown/TBD, postponed, and canceled kickoffs do not get a
countdown. If only an upcoming game is available, it can display that game instead.
Game Leaders remain beneath the last completed game when its player stats are
available; Next Up can appear beneath them when the next matchup is known and
space permits, and remains on its own when the upcoming matchup takes over for
the countdown. The season is fetched dynamically; no particular matchup is hard-coded.

During a pregame countdown, the play-by-play panel becomes **Favorites Upcoming**
for every league. It lists each saved favorite's live game, or its next scheduled
matchup and start date/time in the display's timezone, mixing NFL, NCAAF, NBA and
NCAAM and NCAAW favorites. Live games appear first with a **LIVE** status, followed by temporarily
delayed or suspended games with their provider status and current matchup link;
scheduled games follow in soonest-first order. A known date with a TBD time appears after timed games on
that date; undated games and favorites without an upcoming game appear last.
Missing schedules show loading/unavailable status rather than an invented start
time, and stale listings are labeled. The list scrolls within the existing panel;
normal drives/play-by-play return when the countdown ends and ESPN confirms play
unless the saved panel preference is upcoming games. During live games (including
halftime) and completed games, **Upcoming Games** / **Play-by-Play** switches between
the list and plays. The choice survives score/schedule refreshes, game changes and
page reloads; pregame always shows the list without changing that preference.
Recorded replays always show play-by-play and hide the upcoming-games toggle,
without changing the saved dashboard preference.

The browser polls every **five minutes** normally, switching to **10 seconds**
starting **five minutes before kickoff**, including while waiting for ESPN's
live status. It keeps that cadence throughout play, halftime, overtime, and
temporary delays/suspensions, returning to normal after a final. The manual
refresh button still works. Requests never overlap; a slow request can delay
the next poll, and a refresh that exceeds its interval gets at least a one-second
pause rather than an immediate catch-up request. Returning to the tab or the
browser reporting restored connectivity refreshes immediately.

Favorites and exact games opened from Scores share a **nine-second live cache
window**, expiring just ahead of the ten-second browser poll to tolerate timer
and network jitter without accidentally skipping every other poll.
Raw game summaries and schedules are shared by upstream URL across
views, while each team perspective receives an isolated copy. Different leagues,
events, seasons and date/week queries have separate keys. Metadata and standings
keep their existing longer resource-specific TTLs. Raw-cache memory is bounded.
Freshness is measured from the start of the upstream request; a second view
cannot extend an older snapshot's life by caching it again. Countdown/pregame
boundaries shorten both raw and normalized cache lifetimes. Between-games views
cache for at most 20 seconds, and the scores list for at most 15 seconds.
These are application refresh intervals, not a provider latency guarantee;
the feed may lag TV or radio.

If a refresh fails after a successful load, cached data is marked stale and
the live ball is hidden. If only the game summary fails, scores can still
update without play-by-play. Failed startup requests retry after about five
seconds instead of using the five-minute between-games interval. Repeated main
feed failures use approximately 5, 10, 20, 40, then 60 seconds, with up to 20%
positive jitter and a one-minute cap. A successful fresh response resets the
failure count; an HTTP-200 stale fallback does not. Manual refresh and reconnect
can request an earlier check, but cannot bypass the server's upstream cooldown.
Backoff is shared per upstream resource, so a failing game or optional metadata
endpoint does not block healthy resources. Cold API failures expose `retryAt`
and a `Retry-After` header; cached stale responses retain their original
`refreshedAt` and include the retry deadline. Favorite schedule failures use the
same capped backoff, while successful status-only schedules retain their
adaptive cadence. Caches are in memory: restarting while offline does not
preserve the previous game data.

## Teams, records, and the field

- The **away team is always on the left**, and the **home team is on the right**,
  including their scores.
- The favorite button normally follows your chosen team. Midfield displays the designated home
  team's logo. The left end zone uses the away team's color and mascot; the right
  uses the home team's color and mascot. End zones use each team's primary
  color, including green teams. When the primaries are perceptually close, only
  the away end zone uses its secondary color, and only if that color is farther
  from the home primary. A white away alternate uses that team's primary color
  for the lettering, falling back to black if the primary is too light on white.
  Other team branding is unchanged. Contrasting Graduate lettering leaves
  clear margins on all sides. Both end-zone
  names share a uniform scale without stretching the font, with a dark
  outline for bright backgrounds. Neutral-site
  games explicitly identify the designated home team.
- Opponents are resolved dynamically by ESPN team ID, including NFL and college
  FBS/FCS teams. No opponent-specific code change is needed. Team metadata is
  cached for 24 hours for college teams and one minute for NFL teams (whose metadata
  includes current division standings), with schedule/cached fallbacks during outages.
  Team and conference cache keys include the league to keep overlapping IDs separate.
- NCAAF fields paint the designated home team's conference logo at both 25-yard
  lines, between the numbers and hashes on opposite sidelines. Current ESPN team
  membership and conference artwork are resolved dynamically and cached for 24
  hours, including in recorded replays; old event affiliations never determine
  these marks. NFL games, independents and unavailable artwork leave them blank.
- W–L records appear without the word “Overall.” College teams retain conference
  records when supplied, for example `3-5 (1-4 SEC)`. NFL teams show the provider's
  current division standing, for example `2-4 · 2nd in NFC East`, instead of a
  conference record. When team metadata only reports a conference position, the
  app uses ESPN's published division-table order for that season, cached for one
  minute. Missing/incomplete division standings are omitted, never inferred from wins.
  The NFL record tooltip identifies the standing as current; historical matchup
  records still take precedence over current W–L records. NFL records can include ties.
- College matchup rankings from 1–25 appear before team names when ESPN supplies
  them. These are event rankings, not a separately selected AP/CFP poll. NFL
  teams, missing/unranked values, and ESPN's `99` sentinel have no rank badge.

The field is a **schematic**, not a replica of stadium paint or a video feed.
The fixed diagram direction is away offense → and home offense ←; it does not
guess real stadium direction or switch ends each quarter. The ball moves to
reported play positions, not continuously with players. Completed games show
the last plays with no live ball. The scoreboard identifies the home team and
venue above the field. No additional field heading or marker legend takes space
away from the diagram.

The brown, white-laced football is centered across the field's width, and the
**blue line** marks the reported ball spot. The approaching offense's red zone is
tinted red when the ball is at or inside the opponent's 20-yard line. The field fills its panel;
possession/down/yard-line details sit beneath the score.
Alternating ten-yard grass bands start at the goal line and line up with the
numbered yard lines, stopping before the end zones.
A **yellow line** marks the line to gain when the feed supplies a valid down
and distance. It resets after a first down and stops at the goal line for
goal-to-go situations. Both markers are hidden when the feed is stale or offline.
The caption under the score shows possession, down/distance, and the
yard-line spot (for example, `Arkansas · 4th & 4 · VAN 28`). Only the possessing
team's name has a team-colored background box; fourth-down text stays red on the
plain caption background. A football beside the
possessing team's score appears between its score and team name. The football
icons are 1.5× their original size (33px desktop, 24px tablet, 21px phone).
Possession indicators are hidden when possession is unknown, the game is not live, or the
feed is stale or offline.

The possession caption omits the “last reported play” suffix; source metadata remains
in the data model. During a fresh-feed timeout or temporary position gap, the
display holds the last confirmed ball spot, possession, and line to gain rather
than hiding them or jumping to a timeout marker's placeholder yardage. A pause
immediately following the last observed play also cannot replace the retained
drive or possession with placeholder data. If intervening plays are visible,
normal drive and possession checks still apply. A timeout
shows **TIMEOUT** beside the retained position. If there is no confirmed
spot yet, the waiting caption is **TIMEOUT · awaiting ball position**;
this is a display waiting state, not confirmation of a TV commercial break.
New confirmed spots still update immediately, including penalty enforcement.
Scores, new drives, confirmed possession changes, and kick/turnover events
prevent an old spot from carrying forward across a football-state change.
Scoring plays clear the markers until the next confirmed spot. Stale/offline
feeds and unavailable game summaries discard held positions; returning online
without a new spot does not resurrect the old one. A game/league switch, final,
or reload also clears this browser-only memory. Within a current drive, the
adapter can recover a real spot before timeout/period markers, but never from
an earlier drive or across a scoring play. For a touchback or fair catch on
the latest kickoff or punt, it can also use the receiving team's reported end
spot, or derive a spot when the outcome and team are unambiguous. College
kickoff touchbacks and fair catches inside the 25 use the 25; punt touchbacks
use the 20 in both leagues. NFL kickoff touchbacks depend on the season and
how the kick lands; the adapter does not guess when that information is missing.
The explicit college fair-catch spot takes precedence over a contradictory
endpoint. Interception touchbacks start at the receiving team's 20 in either
league when the outcome and team are confirmed.
Punt fair catches remain at the catch spot. A reported live situation takes
priority, including penalty enforcement; ambiguous or penalized kicks do not
get a rule-derived spot.
For a straightforward, unreturned field-goal miss, ESPN sometimes repeats the
line of scrimmage as a placeholder. College uses the previous spot; the NFL
uses the kick spot when the reported kick distance establishes it. Both use a
minimum of the receiving team's 20. The app does not infer a spot for a blocked
kick, a short kick or an ambiguous return; a different reported end spot or a
live situation takes precedence. See NCAA rule 8-4-2 in the
[2026 NCAA rulebook](https://ncaaorg.s3.amazonaws.com/championships/sports/football/rules/PRMFB_RulesBook.pdf).

A nullified play's invalid result coordinates cannot move the ball into the end
zone. A confirmed penalty enforcement can still change the spot; otherwise the
display uses a defensible unchanged spot or waits for confirmation. On blocked
field goals, the kick's ending location is not automatically the next scrimmage
spot. Ambiguous results leave the ball hidden until the feed supplies a reliable
succeeding spot, rather than inventing a blocked-kick placement rule.
When a complete text-only penalty enforcement disagrees with the play's end
coordinates, the fallback uses its reported spot if the field side can be
identified. Conflicting down/distance data is hidden; a valid live situation
still takes priority.

For an ordinary incomplete pass with an invalid or missing result spot, a valid
reported start can establish the unchanged line of scrimmage and distance with
the down advanced. This does not override live situations, penalty enforcement,
or a confirmed change of possession on fourth down.

During live games and the drive demo, the game clock is centered **between the
scores**, with the quarter beneath it. Kickoff date/time, venue and the boxed
broadcast listing share a single row at the top left. Halftime shows an estimated
countdown from ESPN's timestamped end-of-half play (13 minutes for NFL, 20 for
college), ticking locally every second. It is labeled as an estimate, stops at
zero until ESPN confirms the third quarter, and shows only HALFTIME if that play
has no valid timestamp. Preview it without a live game at `/?demo=halftime` or
`/?demo=halftime&league=college`. Overtime uses `OT1`, `OT2`, and so on. The central clock is hidden for scheduled/final games
and when the feed is stale or offline.

See [branding sources](branding.md) for artwork, verified college overrides,
and fallback behavior, including Graduate's open font license. The end-zone
font is bundled locally; the rest of the display uses system fonts. No external
font download is required at runtime.

## Next matchup and broadcasts

When a next matchup is available, Next Up shows kickoff details, the listed TV/streaming network, and compact
win-chance percentages from **ESPN Analytics' Matchup Predictor**, matched by
team ID. These are **pregame model probabilities**, not betting odds or a
live win-probability graph. Missing or invalid values show as unavailable;
the app does not infer percentages. NFL values may not total 100% because
of a tie probability.
Game Leaders compare passing, rushing, and receiving
yardage leaders in three columns: **Passing**, **Rushing**, and **Receiving**.
Each column stacks the away player above the home player, with team logos,
abbreviations, headshots, name and position, completions/attempts
or carries or receptions, yards, touchdowns, plus confirmed interceptions and
fumbles when present in the box score.
Each player's complete statistics sit below their name in the same reading order
for both teams. Content wraps within its column rather than being abbreviated
or hidden to fit.

The gamecast shows every reported play in the current drive, newest first, with a
running summary directly below **Current Drive**, formatted `7 plays, 28 yards, 2:30`.
The summary updates with each reported play and each replay step. Provider totals
take priority; when missing, the app derives progress from the visible drive's
offensive plays, confirmed net field position, and game clocks. Kickoff returns,
timeouts, and no-play penalties do not inflate the offensive play count; enforced
penalty yardage still affects net progress. Replay clock-based durations are
estimates, not archived time-of-possession snapshots. Unavailable yardage or time
uses a dash rather than an invented value. No drive summary is repeated below the field.

Drive history is at the bottom of the same scrolling play panel. Select
a drive in that history to read its plays; a left-side Current drive button appears
only while browsing an older drive and restores automatic following. Browsing an
older drive hides the current ball, line to gain, and red-zone tint so they do
not look like part of the selected history. Only older
drives display a small team/result title above the plays/yards/possession-time summary.
The 2D field also traces the selected drive from its first confirmed offensive
scrimmage spot. Earlier plays collapse into one static, straight line through
the center of the field up to the latest snap; only that play has its own route.
A run follows a centered dotted line; passes take a centered dotted arc of the
same height regardless of distance or left/right description. Even a catch at
the snap uses a small arc instead of a flat or zero-length flight.
NFL summaries usually supply structured yards after catch. When the reported
gain matches the confirmed start/end spots, the arc ends at the derived catch
yard line and a solid segment shows YAC. College play text usually supplies a
`caught at` spot instead; that spot establishes the catch line and YAC when the
reported gain agrees with the endpoints. Without a reliable split, the arc goes
to the final spot without claiming a catch point.
An incomplete pass uses the reported `thrown to` yard line (including college
team-name aliases) for its centered dotted route and red X. When no reliable
target spot is reported, depth-only `short`/`deep` descriptions (common in NFL)
draw a schematic arc (15/30 yards, clamped to the goal line), not a measured
landing spot. Spikes and other passes with no useful depth keep only the X at the
snap. Full play descriptions remain in the scrolling play panel rather than in
a separate field footer. An interception uses the same fixed-height pass arc
to the reported pick spot and, when its final spot and return yardage agree,
a solid red line back to the defender's final spot. A pick with no return ends
at the catch; a touchback shows the red pick dot in the end zone but no fictitious
runback to the 20. Copied snap metadata on a terminal end-of-period/game marker
does not erase the preceding interception arc. Nullified, overturned, and
ambiguous picks do not get an invented return. A punt with confirmed landing
and return spots arcs to the landing, then shows a solid return line to the
next possession spot. Without a confirmed split, an ordinary punt arcs directly
to ESPN's named receiving spot after the return, fair catch, or touchback.
Kickoffs arc to the reported landing spot; a confirmed return adds a solid line
to the receiving spot. Touchbacks have no return line.
An ordinary made or missed field goal
arcs to the back of the attacking end zone, not to the subsequent possession.
Blocked, short, nullified and enforced-penalty kicks have no invented full
flight. Kickoffs, timeouts, other turnovers, nullified and penalized results
are not drawn as offensive gains; an unillustrated scrimmage play gets a dashed snap
marker at its reported starting spot. Feed outages hide the illustration.
Opening a replay or completed game draws the selected drive without replaying
old movement. New plays reveal their route once; repeated polls do not restart
the animation, and reduced-motion preferences show the whole route immediately.
Route reveals take **1.1 seconds**, or **1.55 seconds** including a YAC/return
leg. During the reveal, the football and blue scrimmage line stay at the play's
snap spot. When the final leg finishes, both snap together to the latest confirmed
position without an additional sliding transition. Incompletions leave both
continuously visible at scrimmage, without resetting or blinking. The yellow
first-down line retains its normal immediate updates and 0.8-second transition;
it is never hidden or reset by a trajectory. Field labels and red-zone shading also
continue updating normally. A schematic pass target,
interception catch or kick endpoint never substitutes for that confirmed spot;
incompletions stay at scrimmage. Missing positions remain unavailable afterward.
Initial loads, history browsing and reduced-motion mode place the ball immediately.
New plays, game changes and feed outages cancel pending placements.
Penalty plays use gold text and a flag. Scoring plays keep light text and a
translucent white row background, with a thin left border matching the scorer's
end-zone color. This is the team's primary color, except that the away team uses
its more distinct secondary when the two primary colors are too similar.
Attribution comes from ESPN's scoring-play team rather than the drive's offense;
unconfirmed scorers keep a neutral border.

Broadcast listings also appear beside the displayed game's date and venue.
Unannounced networks show `TBD`. Listings may change and do not include local
cable channel numbers.

## Big-play takeovers

Tap or click anywhere on an active takeover to dismiss it immediately and return
to the normal scoreboard. Its dismiss button is also keyboard-accessible.
Dismissal cancels the event timer and any basketball animation; the same event
does not replay on the next refresh. Future events still appear normally, and
automatic durations are unchanged.

New live interceptions, fumble recoveries (including recovered muffed punts),
turnovers on downs, sacks, tackles for loss, accepted penalties, separately
recorded defensive two-point conversions, blocked field goals, and blocked punts replace the main score panel
for **15 seconds**. Penalties use the same dark fade as other takeovers, tinted
yellow, with the infraction as the headline and enforced yardage below only
when reported. The app does not guess the penalized team;
declined and offsetting penalties do not alert.
College feeds sometimes omit structured penalty metadata. A complete, unambiguous
enforcement statement on a penalty play or an underlying run, pass, or kick can
still produce the same alert in live mode and replay; ambiguous commentary does
not establish an accepted penalty.
If ESPN explicitly reports intentional grounding in play text without penalty
status, the app treats it as a penalty unless the text says it was declined or
offsetting, even when ESPN labels it a sack. It does not infer penalty yardage.
Touchdowns remain for up to **2 minutes 30 seconds**, ending earlier when the confirmed
ball position changes. **Made field goals and safeties** also show for **2 minutes 30 seconds**.
**First downs** show for **15 seconds**; **made extra points** show a kick through the uprights
for **6 seconds**. Made field goals use the same kick animation. **Punts** show a football
flight for **10 seconds**; blocked punts and field goals show a deflected football. The
event uses the scoring/recovering team's logo and color when attribution is
known. The event and team share a headline (for example, `TOUCHDOWN DALLAS`),
wrapping when needed on narrow screens or for long team names.
A pick-six produces one touchdown takeover, not two alerts. Scores
continue updating underneath. Touchdowns show the current game score instead of
“+6” (for example, `DAL 20-17 PHI`, selected team first). An active live touchdown
takeover also updates that score on refresh without restarting its timer.

### Basketball events

NBA and men's or women's college basketball use play text as well as ESPN's event type to
recognize timeouts, turnovers (including traveling and offensive-foul turnovers),
made dunks, made three-pointers, and free throws. Made and missed free throws have
distinct labels, including technical and flagrant attempts. Both show the play
description with the shooter's name and any reported attempt number (for example,
`Hannah Stuelke makes free throw 1 of 2`) rather than replacing it with the score.
Missed or blocked
dunks and three-point attempts do not trigger scoring celebrations; score
corrections on non-shot plays do not create baskets. Challenge results that
mention retaining or charging a timeout are not new timeout events.

Timeouts show for up to **two minutes**, ending as soon as a later play arrives,
even if that play is not another highlight. A timeout already followed by a play
in the same poll is not displayed. All other basketball events, including ordinary
made baskets, show for **five seconds**. Repeated polls do not restart timers;
initial loads and reconnects establish a silent baseline instead of replaying
old events. These changes arrive on the normal feed refresh, not in real time.

### Team-specific touchdown celebrations

Confirmed touchdowns for these teams add an original animated illustration in
a reserved **right-hand column**, leaving the headline, logo, and updated score
unobstructed:

- **Texas Longhorns:** Bevo trots in on four articulated legs and raises a
  matched pair of mirrored horns; **HOOK ’EM HORNS!**
- **Texas A&M Aggies:** a cannon recoils with a brief muzzle flash and smoke;
  **GIG ’EM, AGGIES!**
- **Arkansas Razorbacks:** a fuller boar silhouette with four articulated legs,
  a bouncing charge, and trailing dust; **WOO PIG SOOIE!**
- **Dallas Cowboys:** a stylized Zeke **#21** runs up, tucks his legs above the
  kettle rim, then drops vertically into the opening. The kettle's front wall
  hides the landing only after he is centered, rather than hiding a sideways
  crossing; **HOW ’BOUT THEM COWBOYS!** This is a throwback celebration for every
  Dallas touchdown, not a claim that Elliott scored the current play.

The illustration is selected from the **scoring team's league and ESPN ID**,
whether it is the favorite or the opponent. Defensive and special-teams
touchdowns use the same rule. Other teams and non-touchdown events retain their
standard takeover; unknown scoring attribution never guesses a mascot.
Each performance ends in under three seconds and settles into a still image
for the rest of the existing takeover. Score amendments do not replay it.
Reduced-motion preferences show the still illustration and chant immediately,
without a jump, charge, flash, or smoke animation. All four illustrations are
bundled SVG shapes; no GIF, video, third-party library, or artwork download is
needed for these effects. They are original schematic illustrations, not
official mascot assets or game footage.

Open the **offline celebration preview** at
[`/?demo=celebrations`](http://localhost:4173/?demo=celebrations). Choose a team
and press **Replay animation** to restart it. Direct links are available for
[`team=texas`](http://localhost:4173/?demo=celebrations&team=texas),
[`team=texas-am`](http://localhost:4173/?demo=celebrations&team=texas-am),
[`team=arkansas`](http://localhost:4173/?demo=celebrations&team=arkansas), and
[`team=dallas`](http://localhost:4173/?demo=celebrations&team=dallas).
The preview uses explicitly labeled sample scores and does not poll ESPN or
modify live game data. The same renderer runs during live games, existing
`?preview=touchdown` takeovers, and recorded game replays.

For frame-by-frame motion regression checks, start the server and run
`node scripts/check-celebration-motion.js http://localhost:4173` with a local
Chrome installation (`CHROME_PATH` overrides the macOS default). This optional
check samples each of these three performances every 25ms in an actual
1920 × 1200 browser: horn symmetry, kettle rim/sidewall clearance, caption
clipping, finite animation durations, and reduced-motion stills. It needs no
npm packages. Set `MOTION_CAPTURE_DIR` to save 100ms PNG samples for visual
review; physical display readability still requires the installed panel.

### Event identity and corrections

Takeovers use structured ESPN play types, stable play IDs, and ordered play history:

- First downs require a confirmed new series on the same possession using
  start/end down metadata for a rush, completed pass, or penalty. Kickoffs,
  possession changes, and nullified plays do not trigger a first-down alert.
- Extra points require a separate confirmed made-XP play. Some ESPN feeds bundle
  the kick into the touchdown entry; those produce only the touchdown alert.
  The app does not infer an XP from a score change or touchdown commentary.
  A separate confirmed defensive PAT return produces its own defensive two-point
  takeover, credited to the scoring defense even if the play has no wallclock.
- Interceptions show the player when explicitly named in the play description;
  if the player is unknown, the app does not invent a name. Tackles for loss
  require a negative rushing gain, preferring reported rushing yardage over
  potentially inconsistent end-zone coordinates.
  Explicit kneel-downs do not trigger defensive tackle-for-loss celebrations.
  Sacks and tackles for loss show the defenders explicitly credited after the
  play's yardage/ending spot (`SACK BY` / `STOPPED BY`), including shared sacks
  and assisted tackles. Names retain reported initials, jersey numbers and suffixes;
  replay corrections take precedence over the original attribution. Missing
  player credits remain team-only; the app does not guess from the ball carrier,
  formation, fumble, penalty or injury commentary.
- Turnovers on downs require a confirmed fourth-down scrimmage play and a change
  to the other team's possession. They show one **TURNOVER ON DOWNS** takeover for
  the gaining team, including when the failed fourth-down play was a sack.
  Kicks, interceptions, fumbles, scores, and nullified plays keep their own rules;
  an absent provider turnover flag does not hide a confirmed change on downs.
- Punts identify the punting team from the play's starting possession, while
  the scoreboard football follows the receiving team's possession. Blocked
  punts identify the blocking team as the opponent of the confirmed punting
  team, independently of which team recovers. Missing attribution stays unknown.
  A punt return or blocked punt scored as a touchdown produces one TD takeover.
  Blocked field goals similarly credit the blocking team, independently of
  recovery, and show the blocker when explicitly reported.

- Loading the page, switching games, recovering from an outage, or returning
  after a polling gap establishes a silent baseline. Old plays are not replayed.
- Final games never trigger live takeovers. Repeated polls do not restart a timer.
- Distinct new plays can alert even when the provider reuses or resets numeric
  sequence values. Play identity and ordering still prevent historical backfills
  from replaying as new events.
- If several new events arrive in one poll, only the newest is shown. A newer
  event can replace one already on screen.
- Events with upstream timestamps older than two minutes are skipped.
- A fresh feed that removes/corrects the event, a game ending, or an unavailable
  feed clears the active live takeover.

The animation timer starts when the app **receives** the new play, not when it happens
on TV. Live polling remains every 10 seconds.

### Watch a complete game replay

Open [Full game replay](http://localhost:4173/?demo=drive) with the server running.
Choose Cowboys–Eagles (187 recorded plays) or Texas–Ole Miss (215 plays).
The saved ESPN summaries play locally without polling the live feed. The field
position is inferred from each play, not a saved historical live situation.
Cowboys–Eagles also reconstructs every player's passing, rushing, and receiving
totals as each play occurs. The displayed leaders change with the game, and
the final totals are checked against the saved box score. These are calculated
replay totals, not archived live-stat snapshots. Home-side stats are ordered
in the same order as away-side stats, with the away player above the home player
in each category.

- **Pause / Play** stops or resumes advancing through plays.
- **Next play** pauses playback and advances one step.
- **Start over** resets the replay to the first recorded play.
- **Speed** selects 1× (five seconds per step) or 2× playback.
- **Live scoreboard** returns to your configured team and normal polling.

Replay celebrations are shortened to leave the updated score visible between
plays. Pausing holds the play; an active celebration still finishes its timer.
The sequence stops at the end. Reduced-motion preferences disable movement
while retaining the event labels and score changes.
Long play descriptions in the compact replay toolbar are shortened visually;
hovering reveals the full description, which also remains in the scrolling
play-by-play panel. The normal and replay views use the same field-sizing rules.

### Preview without a live game

With the server running on its default port, open:

- [Touchdown](http://localhost:4173/?preview=touchdown)
- [Interception](http://localhost:4173/?preview=interception)
- [Fumble](http://localhost:4173/?preview=fumble)
- [Field goal](http://localhost:4173/?preview=field-goal)
- [Safety](http://localhost:4173/?preview=safety)
- [First down](http://localhost:4173/?preview=first-down)
- [Extra point](http://localhost:4173/?preview=extra-point)
- [Punt](http://localhost:4173/?preview=punt)
- [Blocked punt](http://localhost:4173/?preview=blocked-punt)

Previews are labeled **DEMO · NOT A LIVE PLAY**, use the live event durations above, and do not
change scores or underlying game data. They need a game to load from the feed;
they are not an offline demo. Reload the URL to play one again.

## Validation limits

Automated tests cover live situation behavior with synthetic data and replay
**62 full NFL and 68 full NCAAF games**, with 23,849 saved plays and both
teams' perspectives. They exercise penalties, nullified plays, turnovers,
missed/blocked field goals, bundled conversions, period changes, and overtime.
The [complete fixtures](../test/fixtures/games/README.md) are historical summary
responses, not recordings of the live API or every possible football event.
Replays reconstruct current-drive prefixes and scores; they cannot validate
upstream live situations, corrections, or delivery latency. Those checks do not
replace a real live-game acceptance test. Before installing a permanent display,
verify possession changes, both sides of midfield, quarter changes/overtime,
scoring events, and final-state behavior against ESPN's Gamecast.
