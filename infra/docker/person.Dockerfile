# syntax=docker/dockerfile:1
# person-service — 构建上下文必须是仓库根目录 (docker-compose.yml 已配置 context: ..)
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
    && pnpm --filter @claw/person-service build
ENV NODE_ENV=production
EXPOSE 8081
CMD ["node", "--enable-source-maps", "services/person/dist/main.js"]
