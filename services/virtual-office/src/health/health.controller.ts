import { Controller, Get } from '@nestjs/common'

@Controller('office/health')
export class HealthController {
  @Get()
  check() {
    return {
      status: 'ok',
      service: 'virtual-office-service',
      timestamp: new Date().toISOString(),
    }
  }
}
