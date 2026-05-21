import { Injectable, Logger } from '@nestjs/common'
import { readdir, stat } from 'node:fs/promises'
import { resolve, sep, join, relative } from 'node:path'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

export interface FileListInput {
  /** 要列出的目录绝对路径；缺省时用 _workspaceRoot 本身 */
  dirPath?: string
  /** 是否递归列出子目录, 默认 false (浅列) */
  recursive?: boolean
  /** 最大返回条目数, 默认 200 防爆 ctx */
  limit?: number
  /** 跳过的目录/文件 glob 简化模式 (前缀匹配), 默认跳过 node_modules / .git / dist / build */
  excludePrefixes?: string[]
  /** Worker Engine 注入的沙箱根 */
  _workspaceRoot?: string
}

const DEFAULT_EXCLUDES = ['node_modules', '.git', 'dist', 'build', '.next', '.cache', '.turbo', 'coverage']

/**
 * FileListHandler — 列出工作空间内的目录条目
 *
 * 与 file-read/file-write 共用沙箱模型, 不允许越界。
 * 默认浅列, recursive=true 时深度遍历但仍受 limit 约束。
 * 自动跳过常见噪音目录 (node_modules / .git / dist / build) 防止 listing 直接爆 ctx。
 */
@Injectable()
export class FileListHandler implements IToolHandler {
  private readonly logger = new Logger(FileListHandler.name)

  async execute(input: Record<string, unknown>, _config: Record<string, unknown> = {}): Promise<ToolOutput> {
    const { dirPath, recursive = false, limit = 200, excludePrefixes, _workspaceRoot } = input as unknown as FileListInput

    if (!_workspaceRoot || typeof _workspaceRoot !== 'string') {
      return {
        data: {
          success: false,
          error: 'file-list requires a project-bound task (workspace root not set).',
        },
      }
    }

    const allowedRoot = resolve(_workspaceRoot)
    const target = dirPath ? resolve(dirPath) : allowedRoot
    const insideRoot = target === allowedRoot || target.startsWith(allowedRoot + sep)
    if (!insideRoot) {
      return {
        data: {
          success: false,
          error: `Path outside workspace. Resolved="${target}", allowed root="${allowedRoot}".`,
        },
      }
    }

    const exclude = new Set([...(excludePrefixes ?? []), ...DEFAULT_EXCLUDES])
    const entries: Array<{ path: string; type: 'file' | 'dir'; size?: number }> = []

    try {
      await this.walk(target, allowedRoot, recursive, entries, limit, exclude)
      const truncated = entries.length >= limit
      this.logger.log(`[file-list] listed ${entries.length} entries under ${target} (recursive=${recursive})`)
      return {
        data: {
          success: true,
          rootPath: target,
          entries,
          count: entries.length,
          truncated,
          ...(truncated && { hint: `Result truncated at ${limit} entries. Narrow dirPath or use file-search for content matching.` }),
        },
      }
    } catch (err: any) {
      this.logger.warn(`[file-list] failed: ${err.message}`)
      return {
        data: {
          success: false,
          error: err.message,
          rootPath: target,
        },
      }
    }
  }

  private async walk(
    dir: string,
    sandboxRoot: string,
    recursive: boolean,
    out: Array<{ path: string; type: 'file' | 'dir'; size?: number }>,
    limit: number,
    exclude: Set<string>,
  ): Promise<void> {
    if (out.length >= limit) return
    let items: string[]
    try {
      items = await readdir(dir)
    } catch {
      return
    }
    items.sort()
    for (const name of items) {
      if (out.length >= limit) return
      if (exclude.has(name)) continue
      const full = join(dir, name)
      let info
      try { info = await stat(full) } catch { continue }
      const rel = relative(sandboxRoot, full) || name
      if (info.isDirectory()) {
        out.push({ path: rel, type: 'dir' })
        if (recursive) await this.walk(full, sandboxRoot, recursive, out, limit, exclude)
      } else if (info.isFile()) {
        out.push({ path: rel, type: 'file', size: info.size })
      }
      // 软/字符设备等忽略
    }
  }
}
