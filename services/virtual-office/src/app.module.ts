import { Module } from '@nestjs/common'
import { HealthModule } from './health/health.module'
import { AssetModule } from './asset/asset.module'
import { OfficeModule } from './office/office.module'

/**
 * 虚拟办公室服务 (virtual-office-service)
 *
 * 端口: VIRTUAL_OFFICE_PORT (默认 8084)
 *
 * 设计原则: 独立失败. 不依赖主库 schema (file-based config), 上游服务 (company /
 * person) 不可达时给空 snapshot 而不是 500. Web3 资产解析通过 AssetResolver 接口
 * 解耦, 未来切链上不动渲染端代码.
 */
@Module({
  imports: [HealthModule, AssetModule, OfficeModule],
})
export class AppModule {}
