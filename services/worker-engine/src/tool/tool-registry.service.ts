import { Injectable, Logger, OnModuleInit } from '@nestjs/common'
import { join } from 'path'
import { existsSync, readdirSync, readFileSync } from 'fs'
import { ShellRunnerHandler } from './handlers/shell-runner.handler'
import { HttpRequestHandler } from './handlers/http-request.handler'
import { EmailHandler } from './handlers/email.handler'
import { BrowserAutomationHandler } from './handlers/browser-automation.handler'
import { PdfHandler } from './handlers/pdf.handler'
import { OfficeHandler } from './handlers/office.handler'
import { FileWriteHandler } from './handlers/file-write.handler'
import { WorkspacePrHandler } from './handlers/workspace-pr.handler'
import { WebhookHandler } from './handlers/webhook.handler'
import type { IToolHandler } from './interfaces/tool-handler.interface'

export interface ToolManifest {
  id: string
  name: string
  type: string
  description: string
  version?: string
  handler: string
  handlerType?: 'builtin' | 'webhook'
  handlerUrl?: string
  inputSchema?: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  configSchema?: Record<string, unknown>  // declares per-person config fields
  config?: Record<string, unknown>
}

/**
 * ToolRegistryService — 工具 Handler 注册表 + manifest 发现
 *
 * 职责：
 *   1. 注册内置 Handler（ShellRunner、HttpRequest）
 *   2. 扫描 tools/ 目录中的 manifest.json，返回待同步的工具元信息
 *   3. 为 webhook 类型工具动态创建 WebhookHandler 实例
 *   4. 提供 getHandler(handlerId) 供 ToolRunnerService 调用
 *
 * 扩展方式（新增内置工具）：
 *   - 在 handlers/ 目录写新 Handler 类，实现 IToolHandler
 *   - 在此文件 constructor 中注入并调用 this.register(id, handler)
 *   - 在 tools/<name>/manifest.json 声明工具元信息
 */
@Injectable()
export class ToolRegistryService implements OnModuleInit {
  private readonly logger = new Logger(ToolRegistryService.name)
  private readonly handlers = new Map<string, IToolHandler>()

  // tools/ 目录扫描出的 manifest 列表（供 ToolService 同步到 DB）
  private readonly discoveredManifests: ToolManifest[] = []

  constructor(
    private readonly shellHandler: ShellRunnerHandler,
    private readonly httpHandler: HttpRequestHandler,
    private readonly emailHandler: EmailHandler,
    private readonly browserHandler: BrowserAutomationHandler,
    private readonly pdfHandler: PdfHandler,
    private readonly officeHandler: OfficeHandler,
    private readonly fileWriteHandler: FileWriteHandler,
    private readonly workspacePrHandler: WorkspacePrHandler,
  ) {}

  onModuleInit() {
    // 注册内置 handler
    this.register('shell-runner', this.shellHandler)
    this.register('http-request', this.httpHandler)
    this.register('email', this.emailHandler)
    this.register('browser-automation', this.browserHandler)
    this.register('pdf', this.pdfHandler)
    this.register('office', this.officeHandler)
    this.register('file-write', this.fileWriteHandler)
    this.register('workspace-pr', this.workspacePrHandler)
    this.logger.log('[ToolRegistry] registered built-in handlers: shell-runner, http-request, email, browser-automation, pdf, office, file-write, workspace-pr')

    // 扫描 tools/ 目录
    this.discoverManifests()
  }

  register(handlerId: string, handler: IToolHandler) {
    this.handlers.set(handlerId, handler)
  }

  /** 获取 handler 实例，webhook 类型按需创建 */
  getHandler(handlerId: string, handlerType: string, handlerUrl?: string): IToolHandler | null {
    if (handlerType === 'webhook') {
      if (!handlerUrl) {
        this.logger.warn(`[ToolRegistry] webhook tool "${handlerId}" has no handlerUrl`)
        return null
      }
      return new WebhookHandler(handlerUrl, handlerId)
    }
    return this.handlers.get(handlerId) ?? null
  }

  getDiscoveredManifests(): ToolManifest[] {
    return this.discoveredManifests
  }

  getRegisteredHandlerIds(): string[] {
    return Array.from(this.handlers.keys())
  }

  private discoverManifests() {
    // 从服务根往上找 tools/ 目录（monorepo 根）
    const candidates = [
      join(process.cwd(), 'tools'),
      join(__dirname, '../../../../../../tools'),
      join(__dirname, '../../../../../tools'),
      join(__dirname, '../../../../tools'),
      join(__dirname, '../../../tools'),
      join(__dirname, '../../tools'),
    ]

    const toolsDir = candidates.find(d => existsSync(d))
    if (!toolsDir) {
      this.logger.debug('[ToolRegistry] tools/ directory not found, skipping manifest discovery')
      return
    }

    try {
      const entries = readdirSync(toolsDir, { withFileTypes: true })
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        const manifestPath = join(toolsDir, entry.name, 'manifest.json')
        if (!existsSync(manifestPath)) continue
        try {
          const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as ToolManifest
          this.discoveredManifests.push(manifest)
          this.logger.debug(`[ToolRegistry] discovered manifest: ${manifest.id}`)
        } catch (err: any) {
          this.logger.warn(`[ToolRegistry] failed to parse ${manifestPath}: ${err.message}`)
        }
      }
      this.logger.log(`[ToolRegistry] discovered ${this.discoveredManifests.length} tool manifests`)
    } catch (err: any) {
      this.logger.warn(`[ToolRegistry] manifest discovery error: ${err.message}`)
    }
  }
}
