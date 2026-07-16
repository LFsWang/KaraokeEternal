# build stage: compile server (tsc) and client (webpack)
FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build \
  && npm prune --omit=dev

# runtime stage: modeled after the official radrootllc/karaoke-eternal image
# (/config volume, port 8080, PUID/PGID) plus ffmpeg for thumbnail generation
FROM node:24-alpine

# ffmpeg: song thumbnail extraction (server/lib/Thumbnails.ts)
# tini: PID 1 signal handling / zombie reaping for the scanner/watcher forks
# tzdata: honor the TZ environment variable
RUN apk add --no-cache ffmpeg tini tzdata

ENV NODE_ENV=production \
    KES_PATH_DATA=/config \
    KES_PORT=8080

WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY --from=build /app/assets ./assets

# the app drops privileges itself when PUID/PGID are set (server/main.ts),
# so the container starts as root without an init system like s6
EXPOSE 8080
VOLUME /config

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "build/server/main.js"]
