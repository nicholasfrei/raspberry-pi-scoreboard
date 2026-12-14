# Raspberry Pi scoreboard build

[Documentation](README.md) · [Finished build](../README.md#finished-build)

## Prepare the display

Use a Raspberry Pi 5 or compatible Compute Module and **Raspberry Pi OS 64-bit
with Desktop**. With power disconnected, follow the [Touch Display 2 installation
guide](https://www.raspberrypi.com/documentation/accessories/touch-display-2.html)
for cabling and power. The 10-inch model does not support Pi 4.

Connect to the internet. In desktop display settings, rotate the panel to
**1920 × 1200 landscape**. Check touch alignment and set Chromium zoom to 100%.

## Download and run

In a terminal on the Pi, install the local tools:

```sh
sudo apt update
sudo apt install nodejs npm chromium curl
node --version
npm --version
```

Use **Node.js 20 or newer**. If the OS provides an older version, install a
[supported Node.js LTS for Linux ARM64](https://nodejs.org/en/download) before
continuing.

On the project's GitHub page, choose **Code → Download ZIP**. Extract it into
your home folder. Rename the folder containing `package.json` to
`football-scoreboard`. Keep the whole folder, including `test/fixtures` for replays.

```sh
cd ~/football-scoreboard
npm start
```

Leave the terminal open. Visit **<http://localhost:4173>** in Chromium. Try
[a recorded game](http://localhost:4173/?demo=drive) if no game is live.
Use the [team menu](../README.md#using-the-display) to save favorites in this
browser profile. For defaults and time zone, edit [config.json](configuration.md),
stop the server with **Ctrl+C**, run `npm start` again, and refresh Chromium.

## Open the browser in kiosk mode

With the server running, open a second terminal as the same desktop user:

```sh
chromium --kiosk --no-first-run --user-data-dir="$HOME/.config/chromium-scoreboard" http://localhost:4173
```

This profile remembers its own favorites. Tap **Exit → Exit to desktop** or use
**Alt+F4** to close the window. The server keeps running until you stop it.

## Optional: start at desktop login

For Raspberry Pi OS with **labwc**, stop the manual server and close the kiosk.
Create `~/.config/labwc` if needed and append these lines to its `autostart`
file. Keep any existing entries. Use the absolute path from `command -v node`
in place of `node` if it is only available in your interactive shell.

```sh
(
  cd "$HOME/football-scoreboard" || exit 1
  node server.js &
  curl --fail --silent --retry 15 --retry-connrefused --retry-delay 1 http://localhost:4173/api/health >/dev/null || exit 1
  chromium --kiosk --no-first-run --user-data-dir="$HOME/.config/chromium-scoreboard" http://localhost:4173
) &
```

Log out and back in to test. Enable desktop auto-login in Raspberry Pi OS if
you want the display to open after a reboot without a keyboard. Remove the block
to return to manual startup.

## Mount and maintain

Before mounting, check scores, clock, possession, and countdown from **5–10 feet**.
Leave room for cooling and cable strain relief, and use weight-rated mounts.
Keep the server on a trusted local network; it listens on all interfaces.

To update manually, stop the server, keep a copy of `config.json`, and extract
the new ZIP into a fresh folder. Restore your configuration, put the folder at
`~/football-scoreboard`, and restart the app. For automatic startup, reboot
after replacing the folder. See [troubleshooting](configuration.md#troubleshooting).
