import { Logger, Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
// M0.6: 共享 handlers 来自 @claw/tools-runtime
import {
  ShellRunnerHandler,
  HttpRequestHandler,
  EmailHandler,
  BrowserAutomationHandler,
  PdfHandler,
  OfficeHandler,
} from '@claw/tools-runtime'
// worker-engine 专属 handlers
import { FileWriteHandler } from './handlers/file-write.handler'
import { WorkspacePrHandler } from './handlers/workspace-pr.handler'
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
    ToolRegistryService,
    ToolRunnerService,
    ToolService,
  ],
  exports: [ToolService],
})
export class ToolModule {
  private readonly logger = new Logger(ToolModule.name)
}
