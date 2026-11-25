FROM node:24-trixie-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium xvfb openbox xdotool x11-utils \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json config.json server.js ./
COPY src ./src
COPY public ./public
COPY test/fixtures ./test/fixtures
COPY scripts/kiosk-sandbox/run.js ./scripts/kiosk-sandbox/run.js

# Match the documented non-root desktop/server arrangement. The container-only
# --no-sandbox Chromium flag below is not a recommendation for the real Pi.
RUN mkdir -p /home/node/.config && chown -R node:node /home/node
USER node
ENV DISPLAY=:99
CMD ["node", "scripts/kiosk-sandbox/run.js"]
