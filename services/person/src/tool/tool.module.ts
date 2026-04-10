import { Logger, Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { ShellRunnerHandler } from './handlers/shell-runner.handler'
import { HttpRequestHandler } from './handlers/http-request.handler'
import { EmailHandler } from './handlers/email.handler'
import { BrowserAutomationHandler } from './handlers/browser-automation.handler'
import { PdfHandler } from './handlers/pdf.handler'
import { OfficeHandler } from './handlers/office.handler'
import { ToolRegistryService } from './tool-registry.service'
import { ToolRunnerService } from './tool-runner.service'
import { ToolService } from './tool.service'
import { ToolController } from './tool.controller'

/**
 * ToolModule — 工具模块（Phase T1）
 *
 * 低耦合设计原则：
 *   - ToolModule 是完全独立的模块，其他模块不强依赖它
 *   - 若 DB 不可用，工具 CRUD 返回空/报错，但不影响系统其他功能
 *   - AppModule 中注册时不会因为 ToolModule 的错误导致整体启动失败
 *
 * 导出 ToolService 供 ChatModule（Cognition）注入工具描述（可选）。
 */
@Module({
  imports: [StorageModule],
  providers: [
    ShellRunnerHandler,
    HttpRequestHandler,
    EmailHandler,
    BrowserAutomationHandler,
    PdfHandler,
    OfficeHandler,
    ToolRegistryService,
    ToolRunnerService,
    ToolService,
  ],
  controllers: [ToolController],
  exports: [ToolService],
})
export class ToolModule {
  private readonly logger = new Logger(ToolModule.name)
}
