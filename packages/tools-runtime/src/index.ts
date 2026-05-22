/**
 * @claw/tools-runtime — 共享工具 Handler 集合
 *
 * M0.6 抽出 services/person 与 services/worker-engine 中字节级相同的
 * 工具 Handler,集中维护避免 drift。
 *
 * M2.5+: 大幅精简到测试流必需的基础集合,删除 email/office/pdf。
 *
 * T1-1 (multi-agent fix) 把 file-write/read/list/search 4 个 handler 从
 * worker-engine 移到这里, 让 person-service HTTP 直调 + worker-engine 任务执行
 * 都能用同一套实现。
 *
 * 包含的 Handler:
 *   - shell-runner          执行 shell（含危险命令黑名单）
 *   - http-request          通用 HTTP 客户端（项目文件 API + 外部 API）
 *   - browser-automation    Playwright 浏览器自动化（可选依赖）
 *   - screen-capture        截屏 / 录屏（OS 原生工具，可选 ffmpeg）
 *   - webhook               通用 webhook 转发器（运行时构造，非默认注册）
 *   - file-write/read/list/search  工作空间沙箱文件操作（需 executor 注入 _workspaceRoot）
 *
 * 不包含 (worker-engine 保留):
 *   - workspace-pr (与 company-service HTTP + PR 创建强耦合)
 */

export type { IToolHandler, ToolArtifact, ToolOutput } from './interfaces/tool-handler.interface'

export { BrowserAutomationHandler } from './handlers/browser-automation.handler'
export { HttpRequestHandler } from './handlers/http-request.handler'
export { ShellRunnerHandler } from './handlers/shell-runner.handler'
export { ScreenCaptureHandler } from './handlers/screen-capture.handler'
export { WebhookHandler } from './handlers/webhook.handler'
export { FileWriteHandler } from './handlers/file-write.handler'
export { FileReadHandler } from './handlers/file-read.handler'
export { FileListHandler } from './handlers/file-list.handler'
export { FileSearchHandler } from './handlers/file-search.handler'
export { WorkspacePushHandler } from './handlers/workspace-push.handler'
export { WorkspacePullHandler } from './handlers/workspace-pull.handler'
