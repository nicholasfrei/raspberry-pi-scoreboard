# Raspberry Pi scoreboard build

[Documentation](README.md) · [Project overview](../README.md)

> **10-inch Touch Display 2 compatibility:** the current [official product
> specifications](https://www.raspberrypi.com/products/touch-display-2/) require
> a **Pi 5 or compatible Compute Module** for the 1200 × 1920 10-inch panel.
> The Pi 4 parts/power/cabling examples below are not a compatible build list
> for that panel. Use landscape 1920 × 1200 for this app; see the
> [distance-readability review](reviews/readability/README.md) before mounting.

Turn a small screen into an always-on shelf or wall scoreboard. Start by
[running the app on your computer](../README.md#run-locally), then bench-test
the Pi and display before building an enclosure. The app renders the whole
scoreboard and field on one screen; it does not control an LED matrix,
decorative lights, or a physical moving ball.

These instructions target a **Raspberry Pi 4** and **Raspberry Pi OS 64-bit
with Desktop**, using the labwc desktop session for browser autostart.
Other Pi models, OS versions, and desktops may need different cables,
power supplies, or startup instructions. This is a build guide, not a
certified enclosure design or a claim that this exact assembly has been
physically validated.

## Parts

| Part | What to choose |
| --- | --- |
| Raspberry Pi | [Pi 4 Model B](https://www.raspberrypi.com/products/raspberry-pi-4-model-b/), 2 GB RAM or more. A compatible Pi already on hand is fine. |
| Power supply | [Official Pi 4 15 W USB-C supply](https://www.raspberrypi.com/products/type-c-power-supply/) or a suitable equivalent for your model. |
| Storage | Genuine 32 GB or larger microSD card, preferably high-endurance, and a card reader. |
| Display | A 1920×1200 landscape display for the intended layout. The [7-inch Touch Display 2](https://www.raspberrypi.com/products/touch-display-2/) is a smaller alternative; its native orientation is 720×1280 portrait. |
| Display connections | Pi 4-compatible DSI ribbon and the display's GPIO power lead. Check bundle contents and the [official connection guide](https://www.raspberrypi.com/documentation/accessories/touch-display-2.html#connect-to-raspberry-pi); Pi 5 uses a different DSI connector/cable. |
| Cooling | Pi-compatible heatsink and a ventilated mounting arrangement; allow space for a fan if needed after thermal testing. |
| Enclosure | Deep shadow box, custom frame, or compact desktop enclosure with a removable back and ventilation. |
| Mounting | Display-compatible brackets, standoffs, screws, a mat/bezel, cable clips, and strain relief. For wall use, add hardware rated for the finished weight and wall type. |

Use official product pages' approved-reseller links for current stock and pricing.
A rough planning allowance for a small framed build is **$180–280 USD**, excluding
tools and decorative lighting; this is not a current shopping quote.

**Buy the display before cutting the frame.** Use the exact model's mechanical
drawing, not just its diagonal or active image area. Allow room for the panel,
Pi, ribbon connector, standoffs, cooling, and cable bends. A nominal 2–3-inch-deep
shadow box is only a starting point, not a verified fit.

### Small HDMI display alternative

A complete IPS HDMI monitor with documented Raspberry Pi/Linux compatibility
and mounting holes is another option. The Pi 4 needs a **micro-HDMI-to-HDMI**
cable. Follow the monitor's own power requirements; do not assume the Pi can
power it over USB. Avoid a bare LCD panel unless you also understand its
controller and power requirements.

A 7-inch screen scales the fixed 1920×1200 layout down to 60% at 1280×720;
check readability before choosing it. A native 1920×1200 screen shows the
intended pixel size. If substituting a Pi 5, choose
its matching supply, cooling, and display cable rather than reusing the Pi 4
list unchanged.

## Install on the bench

1. With power disconnected, connect the Pi and display following the
   [official Touch Display 2 installation guide](https://www.raspberrypi.com/documentation/accessories/touch-display-2.html).
   Use the ribbon and GPIO power connections specified for your Pi model.
2. Use [Raspberry Pi Imager](https://www.raspberrypi.com/software/) to install
   **Raspberry Pi OS 64-bit with Desktop**, not Lite. Choose a username, set
   Wi-Fi, and optionally enable SSH. A hostname such as `scoreboard` is useful.
3. Boot and enable desktop auto-login. Set the display to landscape (1280×720
   for the 7-inch Touch Display 2) using Screen Configuration. Disable screen
   blanking in Raspberry Pi Configuration / `raspi-config`.
4. Install the browser and runtime:

   ```sh
   sudo apt update
   sudo apt install chromium curl nodejs npm
   node --version
   ```

   The project requires **Node 20 or newer**; prefer a currently supported LTS
   release. If the OS package is older, install a supported ARM64 LTS release
   using the [Node.js installation instructions](https://nodejs.org/en/download).
5. Extract the project archive into `~/repos/football-scoreboard`.
6. On the Pi, choose your team and time zone in `config.json`, then run:

   ```sh
   cd ~/repos/football-scoreboard
   npm test
   npm start
   ```

   There are no npm dependencies to install. Open `http://localhost:4173` in
   Chromium **on the Pi**. Check logos, scores, play text, kickoff time, and
   readability at the intended viewing distance.

Review [provider access terms](data-sources.md) before leaving an automated
display running. The server has no authentication or HTTPS; keep it on a
trusted LAN and do not expose it directly to the internet.

## Open the browser in kiosk mode

For the **labwc** desktop session, create `~/start-scoreboard-kiosk.sh`:

```sh
#!/bin/sh
# Wait for the local page, not the external sports feed, to be ready.
until curl -fsS http://localhost:4173/ >/dev/null; do sleep 2; done
exec chromium --ozone-platform=wayland --touch-events=enabled \
  --enable-wayland-ime --wayland-text-input-version=3 \
  --kiosk --noerrdialogs --no-first-run --disable-session-crashed-bubble \
  --user-data-dir="$HOME/.config/chromium-scoreboard" \
  --password-store=basic http://localhost:4173/
```

The dedicated kiosk profile avoids interfering with normal browser windows.
`--password-store=basic` prevents desktop-keyring unlock prompts from blocking
unattended startup, including after an account password change. It does **not**
provide encrypted browser password storage: use this profile only for the
scoreboard and do not save passwords or use it for personal logins.

Make it executable and create the labwc configuration directory if necessary:

```sh
chmod +x ~/start-scoreboard-kiosk.sh
mkdir -p ~/.config/labwc
```

Append this line to `~/.config/labwc/autostart`, preserving any existing entries:

```sh
$HOME/start-scoreboard-kiosk.sh &
```

Reboot and verify that the desktop automatically logs in, Chromium opens,
and the display stays awake without a keyboard attached. Other desktop
sessions have different autostart mechanisms. See Raspberry Pi's
[official kiosk tutorial](https://www.raspberrypi.com/tutorials/how-to-use-a-raspberry-pi-in-kiosk-mode/)
for OS-specific guidance.

### Exit to the desktop and change Wi-Fi

Open **Find your teams** using the search icon, tap **Exit** in its footer,
then confirm **Exit to desktop**. Like **Alt+F4**, Chromium closes and the
Pi desktop remains running. Use the desktop network menu to select the new
Wi-Fi network; enable the on-screen keyboard below to enter its password.
To reopen the app without rebooting, run `~/start-scoreboard-kiosk.sh` from a
desktop terminal. A desktop **Reboot** also relaunches it. Do not switch off
power without using the desktop's **Shutdown** option first.

This works with the dedicated `chromium-scoreboard` profile in the launcher above.
The server must run as the same non-root user as the desktop, and the
kiosk must open `http://localhost:4173/` (or the loopback IP). No additional sudo
permissions are needed. The app sends SIGTERM only to that user's dedicated
Chromium kiosk process and verifies that it exits. If it is unresponsive after
two seconds, the app force-closes that same process with SIGKILL (checking the
process start time to protect against PID reuse). It reports an error if the
browser still does not exit; the Node server continues running. The autostart
command above runs once per desktop login, so it does not reopen the window immediately.
If you use a different launcher, use the same profile path and avoid a browser
restart loop. Exit is unavailable from a remote browser or ordinary desktop tab;
the confirmation explains this if it cannot find the kiosk. **Alt+F4** remains
available when a keyboard is attached.

For a repeatable Linux desktop test without using the Pi, run
`npm run test:kiosk:sandbox` with Docker Desktop running. It builds a Debian
Trixie container with real Chromium, Xvfb, and Openbox, clicks the app's exit
controls, and checks that the kiosk window disappears while the desktop, another
browser, and server remain running. It also compares Alt+F4 and exercises a
frozen-browser force-close. It uses Docker's host architecture (ARM64 on Apple
Silicon). This checks window/process behavior, not the Pi's
Wayland session, launcher configuration, or physical display.

### App themes

Tap **Settings** in the footer of **Find your teams**. Choose
GitHub Dark Dimmed (the default), ESPN White, GitHub Dark Default, or Catppuccin
Frappé, Macchiato, or Mocha. Themes apply immediately throughout the interface
and are saved in the browser profile across navigation, reloads, and Pi restarts.
Team colors and field/court artwork keep their original branding.

Under **Next game countdown** in the same Settings dialog, choose **1, 3, 5, or
7 days** before a game. The default is **1 day (24 hours)**. This controls when
the next matchup replaces the last final with a countdown and when upcoming
favorites enter the automatic cycle. Like the theme, it applies immediately and
is saved in this device's browser profile.

### On-screen keyboard setup (Wi-Fi passwords and text entry)

The team search field is currently hidden; choose a league or division and
scroll to add a team instead. No keyboard is needed for the team picker.
The desktop Wi-Fi dialog needs the on-screen keyboard to enter a password
without a physical keyboard. Chromium text fields also need the desktop's
on-screen keyboard. For the **labwc / Wayland** setup above:

1. Check whether Squeekboard is installed and running:

   ```sh
   command -v squeekboard
   pgrep -a squeekboard
   ```

   If it is not installed, install the keyboard and Raspberry Pi panel integration:

   ```sh
   sudo apt update
   sudo apt install squeekboard wfplug-squeek
   ```

   Use the desktop's on-screen-keyboard preferences to enable automatic display
   for text fields. Log out and back in, or reboot, after installing if the
   keyboard does not start. These instructions are for labwc, not X11.

2. Include **both** of these flags in `~/start-scoreboard-kiosk.sh`, as shown
   in the launcher above:

   ```sh
   --enable-wayland-ime --wayland-text-input-version=3
   ```

   `--touch-events=enabled` alone enables touch input, not the keyboard's
   Wayland text-input integration. Back up an existing launcher before editing:

   ```sh
   cp -p ~/start-scoreboard-kiosk.sh ~/start-scoreboard-kiosk.sh.bak
   nano ~/start-scoreboard-kiosk.sh
   sh -n ~/start-scoreboard-kiosk.sh
   ```

3. Restart the kiosk browser or reboot the Pi to apply the flags. Open the
   a visible text field on the touchscreen to test it.

   When launching the kiosk manually over SSH, connect it to the existing
   desktop session (replace `1000` with the Pi desktop user's `id -u` and
   `wayland-0` if the desktop uses another Wayland socket):

   ```sh
   # First close the existing scoreboard kiosk; otherwise Chromium may reuse it
   # without applying the new flags. Do not close unrelated browser sessions.
   nohup env XDG_RUNTIME_DIR=/run/user/1000 \
     WAYLAND_DISPLAY=wayland-0 \
     DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus \
     "$HOME/start-scoreboard-kiosk.sh" \
     >"$HOME/scoreboard-kiosk.log" 2>&1 < /dev/null &
   ```

If the field is focused but the keyboard still does not appear, check that
Squeekboard is running and the active Chromium process has both flags:

```sh
pgrep -a squeekboard
pgrep -a chromium | grep -- '--enable-wayland-ime'
```

Some Squeekboard/labwc versions can place the keyboard **behind** fullscreen
windows. If the keyboard works outside kiosk mode but disappears in kiosk
mode, that is a desktop layering issue rather than a scoreboard search-field
setting. The flags above do not resolve every such version-specific issue;
verify keyboard visibility on the physical display.

## Mount in a shadow box or compact enclosure

1. Disconnect power. Dry-fit the screen, Pi, connectors, and cables before
   drilling or trimming anything.
2. Support the display using its mounting points and compatible brackets.
   Use standoffs for the Pi and match fasteners to the mechanical drawings;
   do not use the glass, ribbon cable, or ports as structural supports.
3. Fit a mat or bezel around the active image area without pressing on the panel.
   Keep the rear panel removable for storage-card access and maintenance.
4. Leave ventilation openings and cable-bend clearance. Do not bury electronics
   behind foam or turf, or close them inside a sealed box. Secure the power
   cable with strain relief so it cannot pull on a connector.
5. Run the completed enclosure for several hours and check Pi temperature and
   for thermal throttling (`vcgencmd measure_temp` and `vcgencmd get_throttled`).
   Improve airflow/cooling if needed before wall mounting or unattended use.
6. Use a stable desktop stand or wall hardware rated for the finished assembly
   and wall material. Keep the external power supply accessible.

### Optional miniature turf field

For a physical field below the screen, use a rigid backing, model-railroad turf
or felt, painted yard lines, and an optional diffused LED kit with its specified
controller and power supply. Keep lighting power separate from GPIO unless
you design an appropriately rated driver. The app does not control the lights
or a physical moving ball, and a physical field cannot automatically change
team artwork. The on-screen field can.

## Final checks and maintenance

- Compare one real live game against ESPN Gamecast: possession changes, both
  sides of midfield, quarter changes/overtime, scores, takeovers, and final state.
  Feed and polling delays mean it may not match TV timing.
- Disconnect/reconnect Wi-Fi. Old data should be labeled stale and recover
  when connectivity returns. A reboot while offline starts without cached scores.
- Reboot on the network where the display will live. Confirm kiosk startup,
  no screen sleep, legibility, enclosure temperature, and mount stability.
- Keep a note of the hostname, Wi-Fi setup, and restart procedure for whoever
  maintains the display.
