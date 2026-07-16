import { Controller, Get } from '@nestjs/common'

// 'workers/health' 别名: gateway 只代理 /workers/* 到本服务,
// 设置页的服务健康检查通过 GET /api/workers/health 探测 worker-engine。
@Controller(['health', 'workers/health'])
export class HealthController {
  @Get()
  check() {
    return {
      status: 'ok',
      service: 'worker-engine',
      timestamp: new Date().toISOString(),
    }
  }
}
