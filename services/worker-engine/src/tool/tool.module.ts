import { Logger, Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
// M0.6 抽出的共享 handlers; T1-1 file-* 也提到 tools-runtime 共享
import {
  ShellRunnerHandler,
  HttpRequestHandler,
  BrowserAutomationHandler,
  ScreenCaptureHandler,
  FileWriteHandler,
  FileReadHandler,
  FileListHandler,
  FileSearchHandler,
  WorkspacePushHandler,
  WorkspacePullHandler,
} from '@claw/tools-runtime'
// worker-engine 专属 handlers (workspace-pr 与 company HTTP 强耦合)
import { WorkspacePrHandler } from './handlers/workspace-pr.handler'
import { ToolRegistryService } from './tool-registry.service'
import { ToolRunnerService } from './tool-runner.service'
import { ToolService } from './tool.service'
import { JobProfileModule } from '../job-profile/job-profile.module'

/**
 * ToolModule — 工具模块（worker-engine 版本）
 *
 * 与 person-service 版本的区别：
 *   - 不包含 ToolController（worker-engine 无需 HTTP 工具管理接口）
 *   - 导出 ToolService 供 ExecutorModule 注入
 */
@Module({
  imports: [StorageModule, JobProfileModule],
  providers: [
    ShellRunnerHandler,
    HttpRequestHandler,
    BrowserAutomationHandler,
    ScreenCaptureHandler,
    FileWriteHandler,
    FileReadHandler,
    FileListHandler,
    FileSearchHandler,
    WorkspacePushHandler,
    WorkspacePullHandler,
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
