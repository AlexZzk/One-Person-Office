/**
 * PM2 直接部署配置
 * 使用方法：
 *   pm2 start ecosystem.config.js        启动所有服务
 *   pm2 stop all                         停止所有服务
 *   pm2 restart all                      重启所有服务
 *   pm2 status                           查看服务状态
 *   pm2 logs                             查看所有日志
 *   pm2 logs claw-employee               查看指定服务日志
 */
module.exports = {
  apps: [
    {
      name: 'claw-employee',
      script: 'dist/main.js',
      cwd: './services/employee',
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
