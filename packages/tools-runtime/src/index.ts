/**
 * @claw/tools-runtime — 共享工具 Handler 集合
 *
 * M0.6 抽出 services/person 与 services/worker-engine 中字节级相同的
 * 工具 Handler,集中维护避免 drift。
 *
 * M2.5+: 大幅精简到测试流必需的基础集合,删除 email/office/pdf。
 *
 * 包含的 Handler:
 *   - shell-runner          执行 shell（含危险命令黑名单）
 *   - http-request          通用 HTTP 客户端（项目文件 API + 外部 API）
 *   - browser-automation    Playwright 浏览器自动化（可选依赖）
 *   - screen-capture        截屏 / 录屏（OS 原生工具，可选 ffmpeg）
 *   - webhook               通用 webhook 转发器（运行时构造，非默认注册）
 *
 * 不包含 (各服务保留):
 *   - file-write (worker-engine 专用,需要 _workspaceRoot 沙箱)
 *   - workspace-pr (worker-engine 专用,与 PR 创建强耦合)
 */

export type { IToolHandler, ToolArtifact, ToolOutput } from './interfaces/tool-handler.interface'

export { BrowserAutomationHandler } from './handlers/browser-automation.handler'
export { HttpRequestHandler } from './handlers/http-request.handler'
export { ShellRunnerHandler } from './handlers/shell-runner.handler'
export { ScreenCaptureHandler } from './handlers/screen-capture.handler'
export { WebhookHandler } from './handlers/webhook.handler'
