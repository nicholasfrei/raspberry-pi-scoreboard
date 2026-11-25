#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
docker build -t football-scoreboard-kiosk-test -f scripts/kiosk-sandbox/Dockerfile .
exec docker run --rm --init --shm-size=512m football-scoreboard-kiosk-test
