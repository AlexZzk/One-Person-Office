import { Logger, Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
import { ShellRunnerHandler } from './handlers/shell-runner.handler'
import { HttpRequestHandler } from './handlers/http-request.handler'
import { EmailHandler } from './handlers/email.handler'
import { BrowserAutomationHandler } from './handlers/browser-automation.handler'
import { PdfHandler } from './handlers/pdf.handler'
import { OfficeHandler } from './handlers/office.handler'
import { FileWriteHandler } from './handlers/file-write.handler'
import { WorkspacePrHandler } from './handlers/workspace-pr.handler'
import { WebhookHandler } from './handlers/webhook.handler'
import { ToolRegistryService } from './tool-registry.service'
import { ToolRunnerService } from './tool-runner.service'
import { ToolService } from './tool.service'

/**
 * ToolModule — 工具模块（worker-engine 版本）
 *
 * 与 person-service 版本的区别：
 *   - 不包含 ToolController（worker-engine 无需 HTTP 工具管理接口）
 *   - 导出 ToolService 供 ExecutorModule 注入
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
    FileWriteHandler,
    WorkspacePrHandler,
    WebhookHandler,
    ToolRegistryService,
    ToolRunnerService,
    ToolService,
  ],
  exports: [ToolService],
})
export class ToolModule {
  private readonly logger = new Logger(ToolModule.name)
}
