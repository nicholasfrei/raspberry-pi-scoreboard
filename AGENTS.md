# Display and readability guidance

## Intended hardware and architecture

- This is a fixed-layout, landscape scoreboard for the **10-inch Raspberry Pi
  Touch Display 2**, specified here as 24-bit RGB at **1200 × 1920 pixels**.
- The browser canvas is **1920 × 1200 CSS pixels** (`public/display-size.js` and
  `public/styles.css`). Configure/rotate the panel to landscape so its logical
  mode is **1920 × 1200** for a 1:1 presentation. In its native portrait mode,
  the existing landscape canvas is uniformly scaled to 62.5%; it is not a
  portrait layout.
- The intended player is a **Raspberry Pi 5 or compatible Compute Module**
  running Raspberry Pi OS 64-bit with Desktop (ARM64/aarch64) and Chromium in
  kiosk/full-screen mode. The official product page specifies that the 10-inch
  variant is compatible with Pi 5 and Compute Modules only; the older Pi 4 build
  guide is not a compatible parts list for this panel. Verify module/carrier,
  cabling and power against the official installation guide. The web app is
  served by Node.js 20+ and has no build step or third-party npm dependencies.

## Local 1:1 display test

1. Run `npm test`, then start the app with `npm start` and open
   `http://localhost:4173/?demo=drive` in a modern browser.
2. Set browser zoom to **100%**, disable OS/browser display scaling where
   possible, and use a **1920 × 1200 CSS-pixel viewport**. Confirm in browser
   developer tools that `window.innerWidth` is 1920 and `window.innerHeight` is
   1200. The page deliberately scales down to fit smaller viewports, so a
   1920 × 1200 screenshot on a smaller Mac display is not a physical-size test.
3. For physical 1:1 validation, connect the Touch Display 2 and set its active
   desktop mode to **1920 × 1200 landscape**. Open the page full-screen on the
   Pi itself; do not infer physical text size from macOS “looks like” modes or
   Retina scaling. Compare the browser's CSS-pixel viewport with the panel's
   logical mode, not its HiDPI backing-store pixel count.
4. Check the live/replay dashboard, the game list, long team/player names,
   scrolling play text, and status/metadata at the actual mounting distance.
   Also inspect `/?demo=halftime` and a big-play preview. A smaller local
   viewport is useful for layout regression checks, but will render the whole
   canvas smaller and cannot validate viewing distance.

## Mounted-display readability

This dashboard is meant to be read from **5–10 feet away or farther**, not held
at arm's length. Treat prominent scores and essential status as the first
readability priorities: scores, team identity, clock/quarter, possession,
down/distance, countdowns, and events. **Not every detail needs distance-sized
type**: full play descriptions, player statistics, records and setup controls
can remain close-up content. Use the semantic `--type-*` scale in
`public/styles.css` rather than stacking global font multipliers. The scores
browser uses three columns at the native landscape size. Reserve footer space
and let the proportional field fit the available row when enlarging primary
information. Avoid tiny type for information expected to be read
from across a room; use strong contrast, clear hierarchy, and avoid relying on
fine-print labels. Evaluate final CSS sizes at 100% on the actual panel and
mounting distance. A 1:1 pixel test establishes scale, but cannot replace a
human readability check in the installed enclosure and room lighting.

When changing the fixed canvas or display dimensions, update the display-size
tests and display documentation too. Preserve uniform fitting for preview
windows, and do not treat macOS scaled-resolution previews as equivalent to
the panel's physical 1:1 mode.
