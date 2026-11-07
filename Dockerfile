# Single-stage production image. Chromium and the Noto/Bengali fonts are
# installed because paper export renders through headless Chrome — without them
# Bengali glyphs come out as boxes.
FROM node:22-bookworm-slim

WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    CHROME_PATH=/usr/bin/chromium

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        openssl \
        curl \
        chromium \
        fonts-noto-core \
        fonts-beng \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npx prisma generate && npm run build

# Uploads, imports and exports live on volumes in production; backups are taken
# from the host (see docs/operations.md).
RUN mkdir -p public/uploads storage/imports storage/exports storage/backups

EXPOSE 3000

HEALTHCHECK --interval=60s --timeout=10s --start-period=60s \
    CMD curl -fsS http://127.0.0.1:3000/api/health || exit 1

CMD ["sh", "-c", "npx prisma migrate deploy && npm run start"]
