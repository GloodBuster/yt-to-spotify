# syntax=docker/dockerfile:1

FROM node:24-slim AS builder
WORKDIR /app

RUN npm install -g pnpm@11.11.0

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts

COPY . .
RUN pnpm build

FROM node:24-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=5176
ENV DATABASE_PATH=/app/data/yt-to-spotify.db

RUN npm install -g pnpm@11.11.0 && mkdir -p /app/data

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile --ignore-scripts

COPY --from=builder /app/dist ./dist

EXPOSE 5176

HEALTHCHECK --interval=30s --timeout=3s --start-period=8s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5176) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server/index.js"]
