import { Injectable, Logger } from '@nestjs/common'
import { readFile, readdir, stat } from 'node:fs/promises'
import { resolve, sep, join, relative } from 'node:path'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

export interface FileSearchInput {
  /** 搜索 pattern, 普通字符串 (默认) 或正则 */
  pattern: string
  /** 是否当正则处理, 默认 false (字面量子串匹配) */
  regex?: boolean
  /** 大小写敏感, 默认 false */
  caseSensitive?: boolean
  /** 搜索起点目录, 缺省 _workspaceRoot */
  dirPath?: string
  /** 文件名后缀过滤 (如 ['.ts','.tsx']), 缺省搜全部文本文件 */
  extensions?: string[]
  /** 单文件最多返回多少匹配行, 默认 5 */
  maxMatchesPerFile?: number
  /** 全局最多返回多少匹配行, 默认 50 */
  maxTotalMatches?: number
  /** Worker Engine 注入的沙箱根 */
  _workspaceRoot?: string
}

const DEFAULT_EXCLUDES = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.cache', '.turbo', 'coverage'])
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.tar', '.gz', '.bz2', '.7z',
  '.mp3', '.mp4', '.mov', '.avi', '.wav', '.ogg', '.flac', '.webm',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.class', '.o',
])

/**
 * FileSearchHandler — 在工作空间内做内容搜索 (类 ripgrep, 但纯 Node)
 *
 * 用法示例：
 *   { pattern: "TODO", dirPath: "<root>/src", extensions: [".ts"], maxTotalMatches: 30 }
 *   { pattern: "useState\\(", regex: true, extensions: [".tsx"] }
 *
 * 设计选择：
 *   - 不用 shell grep, 保持跨平台 + 不污染危险命令黑名单空间
 *   - 默认排除 node_modules / .git / dist / build (符合大多数 JS 项目)
 *   - 二进制后缀直接跳过
 *   - 每文件最多 5 条匹配, 整次调用最多 50 条, 防止刷爆 LLM context
 */
@Injectable()
export class FileSearchHandler implements IToolHandler {
  private readonly logger = new Logger(FileSearchHandler.name)

  async execute(input: Record<string, unknown>, _config: Record<string, unknown> = {}): Promise<ToolOutput> {
    const {
      pattern, regex = false, caseSensitive = false,
      dirPath, extensions, maxMatchesPerFile = 5, maxTotalMatches = 50,
      _workspaceRoot,
    } = input as unknown as FileSearchInput

    if (!pattern || typeof pattern !== 'string') {
      return { data: { success: false, error: 'pattern is required' } }
    }
    if (!_workspaceRoot || typeof _workspaceRoot !== 'string') {
      return { data: { success: false, error: 'file-search requires a project-bound task (workspace root not set).' } }
    }

    const allowedRoot = resolve(_workspaceRoot)
    const target = dirPath ? resolve(dirPath) : allowedRoot
    const insideRoot = target === allowedRoot || target.startsWith(allowedRoot + sep)
    if (!insideRoot) {
      return { data: { success: false, error: `Path outside workspace. Resolved="${target}", allowed root="${allowedRoot}".` } }
    }

    let matcher: (line: string) => boolean
    try {
      if (regex) {
        const flags = caseSensitive ? '' : 'i'
        const re = new RegExp(pattern, flags)
        matcher = line => re.test(line)
      } else if (caseSensitive) {
        matcher = line => line.includes(pattern)
      } else {
        const lower = pattern.toLowerCase()
        matcher = line => line.toLowerCase().includes(lower)
      }
    } catch (err: any) {
      return { data: { success: false, error: `Invalid regex: ${err.message}` } }
    }

    const extSet = extensions && extensions.length > 0
      ? new Set(extensions.map(e => e.startsWith('.') ? e.toLowerCase() : `.${e.toLowerCase()}`))
      : null

    const matches: Array<{ file: string; line: number; text: string }> = []
    try {
      await this.walk(target, allowedRoot, matcher, matches, maxMatchesPerFile, maxTotalMatches, extSet)
      const truncated = matches.length >= maxTotalMatches
      this.logger.log(`[file-search] pattern="${pattern.slice(0, 60)}" matches=${matches.length} truncated=${truncated}`)
      return {
        data: {
          success: true,
          pattern,
          rootPath: target,
          matches,
          count: matches.length,
          truncated,
          ...(truncated && { hint: `Hit cap (${maxTotalMatches}). Narrow dirPath / add extensions / refine pattern for more.` }),
        },
      }
    } catch (err: any) {
      this.logger.warn(`[file-search] failed: ${err.message}`)
      return { data: { success: false, error: err.message } }
    }
  }

  private async walk(
    dir: string,
    sandboxRoot: string,
    matcher: (line: string) => boolean,
    out: Array<{ file: string; line: number; text: string }>,
    maxPerFile: number,
    maxTotal: number,
    extSet: Set<string> | null,
  ): Promise<void> {
    if (out.length >= maxTotal) return
    let items: string[]
    try { items = await readdir(dir) } catch { return }
    for (const name of items) {
      if (out.length >= maxTotal) return
      if (DEFAULT_EXCLUDES.has(name)) continue
      const full = join(dir, name)
      let info
      try { info = await stat(full) } catch { continue }
      if (info.isDirectory()) {
        await this.walk(full, sandboxRoot, matcher, out, maxPerFile, maxTotal, extSet)
        continue
      }
      if (!info.isFile()) continue
      // 文件大小硬上限 2MB, 防止读巨型 JSON / lock 文件
      if (info.size > 2 * 1024 * 1024) continue
      const lower = name.toLowerCase()
      const dotIdx = lower.lastIndexOf('.')
      const ext = dotIdx >= 0 ? lower.slice(dotIdx) : ''
      if (BINARY_EXTENSIONS.has(ext)) continue
      if (extSet && !extSet.has(ext)) continue
      try {
        const text = await readFile(full, 'utf-8')
        const lines = text.split(/\r?\n/)
        let perFile = 0
        for (let i = 0; i < lines.length; i++) {
          if (matcher(lines[i])) {
            out.push({
              file: relative(sandboxRoot, full),
              line: i + 1,
              text: lines[i].slice(0, 400),
            })
            perFile++
            if (perFile >= maxPerFile) break
            if (out.length >= maxTotal) return
          }
        }
      } catch {
        // 二进制 / 非 utf-8 / 权限错误 -> 跳过
      }
    }
  }
}
