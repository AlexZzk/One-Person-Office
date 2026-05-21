import { Logger, Module } from '@nestjs/common'
import { StorageModule } from '../storage/storage.module'
// M0.6: 共享 handlers 来自 @claw/tools-runtime
// M2.5+: 精简到 shell / http / browser / screen-capture 4 个基础集合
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
import { ToolRegistryService } from './tool-registry.service'
import { ToolRunnerService } from './tool-runner.service'
import { ToolService } from './tool.service'
import { ToolController } from './tool.controller'
import { JobProfileModule } from '../job-profile/job-profile.module'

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
