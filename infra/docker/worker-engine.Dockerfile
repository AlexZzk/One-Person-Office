# syntax=docker/dockerfile:1
# worker-engine — 需要 git (worker clone / auto-push / 交付 PR)
# 注意: AI 工具的运行时依赖 (shell-runner 的常用命令、playwright 浏览器等) 按需自行加装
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
    && pnpm --filter @claw/worker-engine build
ENV NODE_ENV=production
EXPOSE 8082
CMD ["node", "--enable-source-maps", "services/worker-engine/dist/main.js"]
