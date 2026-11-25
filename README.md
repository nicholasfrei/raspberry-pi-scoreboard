<h1 align="center">Football Scoreboard</h1>

<p align="center">
  An always-on NFL and college football display for your favorite teams.
  <br />
  Run it in your browser, or build a dedicated Raspberry Pi scoreboard.
  <br />
  <a href="#about">About</a>
  ·
  <a href="#finished-build">Finished build</a>
  ·
  <a href="#run-locally">Run locally</a>
  ·
  <a href="#raspberry-pi-build">Raspberry Pi build</a>
  ·
  <a href="#developing">Developing</a>
  ·
  <a href="docs/README.md">Documentation</a>
</p>

![Two drives from the Dallas Cowboys–Philadelphia Eagles replay, with animated trajectories and changing player statistics.](docs/images/cowboys-drive-demo.gif)

*Dallas–Philadelphia replay: animated play trajectories, synchronized ball-position
markers, and player statistics reconstructed after each play.
[Explore the replay](#demos) after starting the app locally.*

## About

Football Scoreboard is a personal home-display project that combines a
browser-based game dashboard with a dedicated Raspberry Pi installation. It
brings scores, play-by-play, and team branding to a shelf or wall display.

The app uses **Node.js and browser-native HTML, CSS, JavaScript, and SVG**, with
no third-party npm dependencies or build step. The intended display is a
**10-inch Raspberry Pi Touch Display 2**, running a fixed **1920 × 1200
CSS-pixel landscape layout**. Smaller browser windows scale the dashboard
uniformly for preview.

### Features

- **Game dashboard:** scores, team records, clock and quarter, possession,
  down and distance, kickoff times, broadcast listings, and available player stats.
- **Play visualization:** recent plays, animated trajectories, reported ball
  position, and a line-to-gain marker on a team-branded schematic field.
- **Big-play highlights:** brief takeovers for touchdowns, interceptions, fumbles,
  made field goals, safeties, first downs, made extra points, punts, and blocked
  punts. Dallas, Texas, Texas A&M, and Arkansas have custom touchdown animations.
- **Pregame and between-game views:** the most recent result, next matchup,
  available ESPN win-chance estimates, and a ticking `HH:MM:SS` countdown during
  the final 24 hours before kickoff by default. **Settings → Next game countdown**
  lets each device choose 1, 3, 5, or 7 days instead.
- **Team selection:** configurable NFL and NCAAF favorites, with touchscreen
  controls and browser-local persistence. NBA and men's college basketball can
  also be configured directly in JSON. Ordered favorites rotate automatically:
  a game is promoted within the chosen countdown window, stays up live, and advances by
  kickoff after it finishes; after the slate, the first favorite returns. A
  manually selected favorite stays selected until its game is confirmed final
  and another 60 minutes have passed, then automatic rotation resumes.
- **Scores browser:** NFL games and the NCAAF Top 25 slate, ordered by kickoff
  time and refreshed every 20 seconds. The **Favorites** tab combines saved teams
  across all supported leagues for the current Thursday–Wednesday week in the
  display's time zone, including completed games. It reuses the adaptive favorite
  schedule cache. Watch another game without changing
  saved favorites. Selecting a scheduled game starts a 60-minute preview from
  the selection time, then automatic favorite selection resumes. If a fresh
  feed response confirms the game is live (or already final) before that
  deadline, it stays selected until 60 minutes after its first confirmed final.
  Kickoff time alone does not extend the preview; delayed/offline feeds still
  return at the deadline. Live and final selections use the same post-final
  hold. Reloading preserves the hold within the browser session; selecting a
  game again resets it. Direct game links start the preview on the first fresh
  scheduled response when no selection deadline is available.
- **Live/final-game panel:** use **Upcoming Games** / **Play-by-Play** in the panel
  header to switch between favorite matchups and the current game's plays.
  The list includes each favorite's live game first, or its next scheduled game.
  The choice is saved on this device across refreshes and games. Pregame
  countdowns always show favorite matchups.
- **Recorded-game demos:** step through bundled NFL and college games to
  inspect scores, penalties, field position, and highlight behavior.
- **Basketball support:** search and add NBA, NCAAM · FBS, or NCAAW · FBS teams, or configure
  basketball favorites directly. Schedules, summaries, play-by-play, and
  points/assists/rebounds leaders normalize to the scoreboard model; basketball
  games use a court view. The bundled favorites remain football teams.

The dashboard polls every **10 seconds** from five minutes before kickoff through
the game, and every **five minutes** otherwise. Feed latency can vary. The app
uses shared live caches across views; failed initial loads retry after about
five seconds, with capped backoff during outages and a prompt reconnect check.
The field is schematic, not a video stream or continuous player tracker; stale or
unavailable feeds hide live markers. See [display behavior](docs/display-behavior.md).

## Finished build

A Raspberry Pi mounted behind the screen powers the completed scoreboard.

<p align="center">
  <img src="docs/images/build-photos/finished-display-arkansas.jpg" alt="Completed football scoreboard showing the Arkansas Razorbacks game dashboard." width="49%" />
  <img src="docs/images/build-photos/finished-display-cowboys.jpg" alt="Completed scoreboard showing the Dallas Cowboys and Arizona Cardinals game." width="49%" />
</p>
<p align="center"><em>Front views of the completed scoreboard.</em></p>

<p align="center">
  <img src="docs/images/build-photos/display-angle.jpg" alt="Portrait-oriented angled view of the scoreboard showing its display and stand." width="38%" />
</p>
<p align="center"><em>Angled view of the display and stand.</em></p>

<p align="center">
  <img src="docs/images/build-photos/raspberry-pi-side.jpg" alt="Side view of the Raspberry Pi mounted behind the display." width="49%" />
  <img src="docs/images/build-photos/raspberry-pi-rear.jpg" alt="Rear view of the Raspberry Pi, display cable, and mounting." width="49%" />
</p>
<p align="center"><em>Raspberry Pi installation and rear cable routing.</em></p>

## Run locally

**Requirements:** [Node.js](https://nodejs.org/en/download) **20 or newer**
(prefer a currently supported LTS release), npm, and a modern browser. Live game
data and remote team artwork require internet access.

```sh
git clone <repository-url>
cd football-scoreboard
npm start
```

Open **<http://localhost:4173>**. Stop the server with **Ctrl+C**.
No `npm install` is needed; the server uses only Node.js built-in modules.
Alternatively, use GitHub's **Code → Download ZIP**, extract it, and run
`npm start` in the extracted directory.

### Demos

With the server running, try these previews:

- **[Full-game replay](http://localhost:4173/?demo=drive):** Cowboys–Eagles (NFL)
  or Texas–Ole Miss (college). Use **Last play** and **Next play**, or play
  automatically at 1× or 2×. The NFL Game Leaders panel reconstructs passing,
  rushing, and receiving totals after each play, with final totals checked
  against the saved box score.
- **[Basketball full-game replay](http://localhost:4173/?demo=basketball):**
  Lakers–Timberwolves (NBA), Chicago State–Texas (NCAAM), or Oklahoma–Texas (NCAAW). Select the game
  above the scoreboard, then step through its recorded plays or play at 1×/2×.
  Open [the college replay directly](http://localhost:4173/?demo=basketball&game=ncaam).
  The [women's replay](http://localhost:4173/?demo=basketball&game=ncaaw) uses four quarters.
  Final box-score leaders are omitted during replay to avoid revealing later stats.
- **[Kickoff countdown](http://localhost:4173/?demo=countdown):** a sample
  Cowboys–Eagles matchup with kickoff simulated 24 hours after opening the page.
  The clock ticks locally without polling the live score feed.
- **[Touchdown celebrations](http://localhost:4173/?demo=celebrations):** preview
  Bevo, the Aggie cannon, a charging Razorback, or a stylized Zeke kettle jump.
  Select **Replay animation** to repeat. Scores and illustrations are bundled;
  no live-feed request is made.

Replay uses bundled summaries, not live-feed polling. Positions and statistics
are reconstructed—not archived live-state snapshots. Remote artwork and metadata
may still need internet access. See [replay limits](test/fixtures/games/README.md#tests-and-limitations).

### Choose your team

The included `config.json` defaults to the **Dallas Cowboys**, with **Texas
Longhorns, UTSA Roadrunners, Texas A&M Aggies, and Arkansas Razorbacks** as
additional favorites. For a single-team Cowboys display, replace its contents with:

```json
{
  "teamUrl": "https://www.espn.com/nfl/team/_/name/dal/dallas-cowboys",
  "timeZone": "America/Chicago"
}
```

Save the file, restart `npm start`, and reload the browser. For another team,
copy its ESPN NFL or college-football **team page** URL—not a schedule or game
page. See [configuration](docs/configuration.md) for favorites, URLs, time zones,
and alternate ports.

### Using the display

- **Switch or manage favorites:** tap the current team button, then choose a
  favorite. Use the find-teams icon to browse NFL, NCAAF · FBS, NCAAF · FCS,
  NBA, NCAAM · FBS, or NCAAW · FBS teams and add favorites on this device. Both college basketball
  tabs contain teams from schools in the football FBS division.
  Hold a favorite for **1.5 seconds** to reveal
  its remove button, then tap **Done**. **Edit favorites** in the team dialog
  supports keyboard users. `config.json` seeds favorites for new browsers.
  Automatic rotation discovers each favorite's games from its team schedule,
  shared in a server-side cache across displays. Status checks run every six
  hours when no game is near, every 15 minutes within 24 hours, and every
  minute from five minutes before kickoff through live play. Detailed game
  feeds are fetched only for the displayed game. Provider latency can vary.
- **Watch another game:** choose **Scores** beside the game status, then select
  a matchup. Use **Back** to leave the scores page, or select a favorite to
  restore your team view without changing saved favorites.

## Raspberry Pi build

The target installation uses:

- **Raspberry Pi 5 or a compatible Compute Module**, with model-appropriate power
  and cooling. The 10-inch Touch Display 2 is not compatible with Pi 4.
- **10-inch Raspberry Pi Touch Display 2**, configured to **1920 × 1200
  landscape**, with the correct DSI cable and power connections.
- **Raspberry Pi OS 64-bit with Desktop**, Node.js 20+, and Chromium in kiosk mode.
  For a Pi 5 build, use a genuine **32 GB or larger microSD card**.
- **Ventilated enclosure** with a removable back, standoffs, panel brackets,
  bezel, and cable strain relief. Size it to the assembled hardware and use
  weight-rated hardware for wall mounting.

Bench-test before mounting and configure startup at boot. Check readability at
**100% browser zoom** on the actual panel from **5–10 feet**; smaller previews
cannot establish physical readability. Detailed play text is close-up content.

Follow the [official display installation guide](https://www.raspberrypi.com/documentation/accessories/touch-display-2.html)
for model-specific compatibility, cabling, and power. The
[project build guide](docs/raspberry-pi.md) covers local installation, Chromium kiosk
mode, and mounting safety. Its legacy
Pi 4/7-inch parts examples are **not** a shopping list for the target panel.
See [display sizing and typography](docs/display-behavior.md#distance-first-typography).

> [!WARNING]
> The server listens on all network interfaces and has no authentication or
> HTTPS. Keep it on a trusted local network; do not port-forward it or expose
> it directly to the public internet.

## Developing

### Architecture

- **`server.js`:** serves the interface and JSON API; validates startup configuration.
- **`src/`:** fetches and normalizes ESPN schedules, game summaries, team metadata,
  plays, and highlights. Caching shares in-flight requests and adapts to live
  polling; replay adapters build frames from recorded summaries.
- **`public/`:** renders the dashboard, SVG field, animations, team picker, and
  scores browser, with state tracking for stale markers and duplicate highlights.

See the [code map](docs/README.md#code-map) for individual modules.

### Tests

```sh
npm test
```

Tests run without calling ESPN and cover configuration, game selection,
countdowns, refresh timing, feed normalization, ball-position handling, and
highlights. The fixture corpus contains **130 complete games** (62 NFL and
68 NCAAF), exercising **23,849 plays from both teams' perspectives**. The
[fixture manifest](test/fixtures/games/manifest.json) records source URLs,
capture times, hashes, and play counts.

Historical fixtures cannot establish live-feed latency, delivery order, or later
corrections. Synthetic regressions cover missing/corrected data and absent events.
See [fixture provenance and test limits](test/fixtures/games/README.md).

## Documentation

- [Documentation index](docs/README.md)
- [Configuration and troubleshooting](docs/configuration.md)
- [Display behavior and highlight previews](docs/display-behavior.md)
- [Raspberry Pi setup and mounting](docs/raspberry-pi.md)
- [Data sources and access terms](docs/data-sources.md)
- [Team artwork and color sources](docs/branding.md)

## Data and attribution

This is an independent personal project, not affiliated with ESPN, the NFL,
the NCAA, or any team. It uses **unofficial ESPN endpoints**, which can change
or become unavailable. No API key is required, but public access does not grant
permission to reuse the data. Team names and artwork belong to their owners.

Review [data-source limitations and access terms](docs/data-sources.md) and
[artwork attribution](docs/branding.md) before using or deploying the app.
