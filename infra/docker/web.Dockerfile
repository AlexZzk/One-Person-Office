# syntax=docker/dockerfile:1
# web — Vue3 前端, 构建产物由 nginx 托管; /api/* 反代到 gateway (与 vite dev proxy 行为一致)
FROM node:22-bookworm-slim AS build
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile \
    && pnpm --filter @claw/shared build \
    && pnpm --filter @claw/web build

FROM nginx:alpine
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY infra/docker/web-nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
