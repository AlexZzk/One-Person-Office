# syntax=docker/dockerfile:1
# company-service — 需要 git (workspace bare repo 管理)
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git curl ca-certificates \
    && rm -rf /var/lib/apt/lists/* && corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile \
    && pnpm --filter @claw/shared build \
    && pnpm --filter @claw/tools-runtime build \
    && pnpm --filter @claw/data-access build \
    && pnpm db:generate \
    && pnpm --filter @claw/company-service build
ENV NODE_ENV=production
EXPOSE 8083
CMD ["node", "--enable-source-maps", "services/company/dist/main.js"]
