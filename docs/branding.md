# Team branding sources

[Documentation](README.md) · [Display behavior](display-behavior.md)

The app supports both NFL and NCAA teams. This reference records the bundled
artwork and verified college overrides; other teams use provider metadata.

Verified October 26, 2026. `src/branding.js` overrides provider colors with the
school-published values below **only in the college-football league**. NFL teams
use ESPN's team metadata and original artwork. Numeric IDs overlap between
leagues; an NFL ID must never use a college override. The selected team in
`config.json` supplies the default favorites; the selected team colors its
button accent, while the home team controls the field.
Original logo artwork is displayed without
recoloring, stretching, mirroring, or replacing it with an invented monogram.
End-zone names are plain display text, not reproductions of proprietary wordmarks.

## End-zone font

End-zone lettering uses [Graduate](https://fonts.google.com/specimen/Graduate),
bundled unchanged from [Google Fonts](https://github.com/google/fonts/tree/main/ofl/graduate)
at `public/assets/fonts/Graduate-Regular.ttf`. Graduate is licensed under the
**SIL Open Font License 1.1**, allowing personal/commercial use and embedding with
the copyright and license notice preserved in `public/assets/fonts/OFL-Graduate.txt`.
It has no trial period or registration requirement. The previous ESPN trial font
is no longer bundled or served.

## Local artwork

- `public/assets/arkansas.png`: [Arkansas Athletics' dark-background Razorback artwork](https://arkansasrazorbacks.com/wp-content/uploads/2021/09/arkansas-dark-logo.png), linked by the [official athletics site](https://arkansasrazorbacks.com/).
- `public/assets/vanderbilt.png`: [Vanderbilt white-outline athletic V artwork](https://storage.googleapis.com/vucommodores-prod/2024/12/Vanderbilt-White-Outline.png), served by the [official athletics site](https://vucommodores.com/). The [athletics brand guide](https://vucommodores.com/vanderbilt-athletics-brand-guide) identifies the athletic V as the primary mark.
- `public/assets/cowboys.png`: [Dallas dark-background logo](https://a.espncdn.com/i/teamlogos/nfl/500-dark/dal.png), returned by [ESPN's Dallas team metadata](https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/6).
- `public/assets/eagles.png`: [Philadelphia dark-background logo](https://a.espncdn.com/i/teamlogos/nfl/500-dark/phi.png), returned by [ESPN's Philadelphia team metadata](https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/21).

Artwork remains the property of its respective owner; these source links establish
provenance, not a license or an official endorsement of this project.

The [Cowboys–Eagles game animation](images/cowboys-drive-demo.gif) uses the bundled NFL
logos and provider colors for the recorded replay. NFL logos are not replaced with
college overrides.

### Touchdown illustrations

`public/touchdown-celebrations.js` contains original SVG illustrations inspired
by Bevo (Texas), the Aggie cannon (Texas A&M), a charging hog (Arkansas), and
Zeke #21's red-kettle celebration (Dallas). These are schematic drawings made
for this project, not downloaded mascot images, official logos, player photos,
or game footage. Team logos remain separate and unmodified. The kettle's
generic shield detail is not an official Salvation Army logo. Team, mascot,
player, and organization references imply no affiliation or endorsement and
do not grant rights to the referenced identities or trademarks.

The drawings and their brief, non-looping CSS animations are bundled locally
in `public/touchdown-celebrations.js` and `public/touchdown-celebrations.css`.
See [the celebration preview](display-behavior.md#team-specific-touchdown-celebrations)
for offline viewing and reduced-motion behavior.

## Color overrides for Arkansas and its 2026 road hosts

| Team | Primary field color | Supporting color | First-party source |
| --- | --- | --- | --- |
| Arkansas | Cardinal `#A41F35` | White `#FFFFFF` | [Athletics licensing / color palette](https://arkansasrazorbacks.com/licensing/) |
| Vanderbilt | Rich black `#000000` | Flat gold `#CFAE70` | [Athletics style guide](https://cdn.vanderbilt.edu/vu-sub/wp-content/uploads/sites/276/2025/03/25155751/Vanderbilt-Athletics-Style-Guide_2025.pdf) |
| Utah | Utah red `#BE0000` | White `#FFFFFF` | [University digital color specifications](https://brand.utah.edu/branding/colors/) |
| Texas A&M | Aggie maroon `#500000` | White `#FFFFFF` | [Official brand colors](https://marcomm.tamu.edu/creative-platform/visual-style/brand-colors/) |
| Auburn | Athletics blue `#0C2340` | Athletics orange `#F26522` | [Athletics traditions / colors](https://auburntigers.com/traditions-about-auburn) |
| Texas | Burnt orange `#BF5700` | White `#FFFFFF` | [Official brand colors](https://umac.utexas.edu/brand-center/colors/) |

Every team in the displayed and next matchup is resolved by ESPN team ID using
`/apis/site/v2/sports/football/{league}/teams/{id}`, where `{league}` is `nfl`
or `college-football`. College lookups include FBS and FCS opponents; there is
no conference, opponent-name, or season allowlist.
The canonical `displayName` and `name` supply the scoreboard name and
mascot end zone respectively. This avoids guessing a
mascot from shortened schedule labels. College metadata is cached for 24 hours;
NFL metadata for one minute to refresh division standings. Failures
retain available event data or cached metadata and retry after one minute.

Other opponents' logos and colors come from that metadata rather than a separate
school-by-school verification. UI logos (scoreboard, game leaders, favorites,
upcoming favorites, team search and scores) prefer ESPN's `default` color artwork
in the White theme (`espn-white`). The other five themes prefer the provider's
`dark` artwork, with color artwork as a fallback. Existing UI images switch
immediately when the theme changes, including changes synced from another tab.
Saved favorites are upgraded with the provider's logo variants when available.
The midfield/court and teardrop keep their existing color-first order in every
theme: `default`, other available team artwork, and existing fallbacks on failure.
Only predominantly white teardrop artwork receives a dark silhouette; colored logos
keep their original edges; scoreboard and midfield logos are never outlined. Missing
colors fall back to neutral charcoal/white; if all logos fail, the abbreviation is displayed.
Provider completeness still determines which artwork is available.
The overrides above refine verified colors/artwork; they are not required to add
new opponents. Add school-verified corrections here and in `src/branding.js` when
needed, without adding opponent-specific fetching logic.

## Field behavior

The left end zone uses the away team's primary color and mascot; the right uses the
designated home team's primary color and mascot. Green primary colors stay green.
Contrasting Graduate lettering fits inside a centered 320 × 50 area within
each 416 × 92 end zone, with clear margins. Both names share one uniform scale
that preserves the font's natural proportions. Short names keep their natural
length rather than stretching; long names shrink both labels to keep them consistent.
Light end zones use dark text; darker ones use white. When the away end zone
switches to a white alternate, its lettering uses the away team's primary color
if it contrasts with white; pale primaries fall back to black. An outline separates the
lettering from the paint.
Glyph bounds are fitted after the local font loads so long team names stay inside
the end zones. The same team's logo occupies midfield.
NCAAF fields also show the designated home team's current conference logo at both
25-yard lines, on opposite sides between the numbers and hashes. Membership comes
from the current team metadata (including for replays), not the event's historical
conference or a school-to-conference table. The validated conference ID resolves
ESPN's current conference artwork; metadata/artwork refreshes through the 24-hour
cache. Conference lookup failures retry after one minute and retain previously
resolved data for that same conference only. Independents, missing metadata and
failed images leave those areas blank; NFL fields do not show conference marks.
For neutral-site games the home team is the designated home team. The
field is a schematic, not a replica of the stadium's painted surface.
The fixed orientation is home offense ← and away offense →; it does not simulate
real-world quarter-by-quarter changes of end.
The caption below the score displays possession, down/distance, and the yard-line
spot during play, and FINAL for completed games.
Only the possessing team's name gets a primary-color badge; the down and yard-line
remain on the plain background, with fourth downs in red.
