# syntax=docker/dockerfile:1
# virtual-office — 可选模块 (2D 办公室), 启动失败不影响主应用
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/* && corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile \
    && pnpm --filter @claw/shared build \
    && pnpm --filter @claw/virtual-office-service build
ENV NODE_ENV=production
EXPOSE 8084
CMD ["node", "--enable-source-maps", "services/virtual-office/dist/main.js"]
