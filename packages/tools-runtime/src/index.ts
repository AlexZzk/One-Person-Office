/**
 * @claw/tools-runtime — 共享工具 Handler 集合
 *
 * M0.6: 抽出 services/person 与 services/worker-engine 中字节级相同的
 * 工具 Handler,集中维护避免 drift。
 *
 * 包含的 Handler:
 *   - browser-automation (Playwright,可选依赖)
 *   - email (nodemailer + imapflow)
 *   - http-request
 *   - office (docx + xlsx + 可选 mammoth)
 *   - pdf (pdf-lib + 可选 pdf-parse)
 *   - shell-runner
 *   - webhook
 *
 * 不包含 (各服务保留):
 *   - file-write (worker-engine 专用,需要 _workspaceRoot 沙箱)
 *   - workspace-pr (worker-engine 专用,与 PR 创建强耦合)
 */

export type { IToolHandler, ToolArtifact, ToolOutput } from './interfaces/tool-handler.interface'

export { BrowserAutomationHandler } from './handlers/browser-automation.handler'
export { EmailHandler } from './handlers/email.handler'
export { HttpRequestHandler } from './handlers/http-request.handler'
export { OfficeHandler } from './handlers/office.handler'
export { PdfHandler } from './handlers/pdf.handler'
export { ShellRunnerHandler } from './handlers/shell-runner.handler'
export { WebhookHandler } from './handlers/webhook.handler'
