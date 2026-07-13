# syntax=docker/dockerfile:1
# gateway — API 入口, 代理路由到 person/company/worker-engine/virtual-office
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/* && corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile \
    && pnpm --filter @claw/shared build \
    && pnpm --filter @claw/gateway-service build
ENV NODE_ENV=production
EXPOSE 8080
CMD ["node", "--enable-source-maps", "services/gateway/dist/main.js"]
