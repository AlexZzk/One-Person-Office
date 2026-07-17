/**
 * PM2 直接部署配置
 *
 * 前置条件（见 docs/deployment.md）：
 *   pnpm install
 *   pnpm --filter @claw/shared build && pnpm --filter @claw/data-access build && pnpm --filter @claw/tools-runtime build
 *   pnpm db:generate   # prisma 模式；文件模式可跳过
 *   pnpm -r --filter './services/*' build
 *   pnpm --filter @claw/web build
 *
 * 使用方法：
 *   pm2 start ecosystem.config.js        启动所有服务
 *   pm2 stop all / restart all / status / logs
 */
module.exports = {
  apps: [
    {
      name: 'claw-person',
      script: 'dist/main.js',
      cwd: './services/person',
      env_file: '../../.env',
      watch: false,
      instances: 1,
      autorestart: true,
      max_memory_restart: '512M',
    },
    {
      name: 'claw-company',
      script: 'dist/main.js',
      cwd: './services/company',
      env_file: '../../.env',
      watch: false,
      instances: 1,
      autorestart: true,
      max_memory_restart: '512M',
    },
    {
      name: 'claw-worker-engine',
      script: 'dist/main.js',
      cwd: './services/worker-engine',
      env_file: '../../.env',
      watch: false,
      instances: 1,
      autorestart: true,
      max_memory_restart: '512M',
    },
    {
      name: 'claw-gateway',
      script: 'dist/main.js',
      cwd: './services/gateway',
      env_file: '../../.env',
      watch: false,
      instances: 1,
      autorestart: true,
      max_memory_restart: '256M',
    },
    // 可选模块: 2D 虚拟办公室 (不需要可删掉此段)
    {
      name: 'claw-virtual-office',
      script: 'dist/main.js',
      cwd: './services/virtual-office',
      env_file: '../../.env',
      watch: false,
      instances: 1,
      autorestart: true,
      max_memory_restart: '256M',
    },
    // 前端: vite preview 托管构建产物 (生产建议换 nginx, 见 deployment.md)
    {
      name: 'claw-web',
      script: 'node_modules/.bin/vite',
      args: 'preview --port 3000',
      cwd: './apps/web',
      watch: false,
      autorestart: true,
    },
  ],
}
