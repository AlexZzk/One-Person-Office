import { Injectable, Logger, OnModuleInit } from '@nestjs/common'
import { join } from 'path'
import { existsSync, readdirSync, readFileSync } from 'fs'
// M0.6: 共享 handlers 与 IToolHandler 接口都来自 @claw/tools-runtime
// T1-1: file-write/read/list/search 也从 tools-runtime 拉, 复用 person-service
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
  WebhookHandler,
  type IToolHandler,
} from '@claw/tools-runtime'
// worker-engine 专属 handlers (workspace-pr 与 company-service HTTP 强耦合, 不抽包)
import { WorkspacePrHandler } from './handlers/workspace-pr.handler'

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
    private readonly browserHandler: BrowserAutomationHandler,
    private readonly screenCaptureHandler: ScreenCaptureHandler,
    private readonly fileWriteHandler: FileWriteHandler,
    private readonly fileReadHandler: FileReadHandler,
    private readonly fileListHandler: FileListHandler,
    private readonly fileSearchHandler: FileSearchHandler,
    private readonly workspacePushHandler: WorkspacePushHandler,
    private readonly workspacePullHandler: WorkspacePullHandler,
    private readonly workspacePrHandler: WorkspacePrHandler,
  ) {}

  onModuleInit() {
    // 注册内置 handler (M2.5+ 精简集合)
    this.register('shell-runner', this.shellHandler)
    this.register('http-request', this.httpHandler)
    this.register('browser-automation', this.browserHandler)
    this.register('screen-capture', this.screenCaptureHandler)
    this.register('file-write', this.fileWriteHandler)
    this.register('file-read', this.fileReadHandler)
    this.register('file-list', this.fileListHandler)
    this.register('file-search', this.fileSearchHandler)
    this.register('workspace-push', this.workspacePushHandler)
    this.register('workspace-pull', this.workspacePullHandler)
    this.register('workspace-pr', this.workspacePrHandler)
    this.logger.log('[ToolRegistry] registered built-in handlers: shell-runner, http-request, browser-automation, screen-capture, file-write, file-read, file-list, file-search, workspace-push, workspace-pull, workspace-pr')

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
