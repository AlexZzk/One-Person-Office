import { Module } from '@nestjs/common'
import { HealthModule } from './health/health.module'
import { CompanyModule } from './company/company.module'

/**
 * 公司服务根模块（company-service）
 *
 * 独立于 person-service，专注公司、成员、工作空间、项目管理。
 * 端口：COMPANY_PORT（默认 8083）
 */
@Module({
  imports: [
    HealthModule,
    CompanyModule,
  ],
})
export class AppModule {}
