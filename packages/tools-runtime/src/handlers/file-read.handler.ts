import { Injectable, Logger } from '@nestjs/common'
import { readFile, stat } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

export interface FileReadInput {
  /** 要读取的文件绝对路径（必须在 _workspaceRoot 内） */
  filePath: string
  /** 从第几行开始读（1-based），默认 1 */
  offsetLine?: number
  /** 最多读多少行，默认 500（防大文件刷爆 ctx） */
  limit?: number
  /** 编码，默认 utf-8 */
  encoding?: BufferEncoding
  /** Worker Engine 注入的沙箱根；LLM 不能伪造 */
  _workspaceRoot?: string
}

/**
 * FileReadHandler — 读取工作空间内的文件
 *
 * 与 file-write 共用 _workspaceRoot 沙箱模型：
 *   1. 必须由 ExecutorService 注入 _workspaceRoot（项目级工作目录）
 *   2. filePath 经 path.resolve 后必须严格在 _workspaceRoot 内
 *   3. 默认按行返回, 限制 limit 防止巨型文件直接打爆 LLM 上下文
 *
 * 设计原则：AI 写代码场景下"读"和"写"必须配对存在；之前只有 file-write 让 AI
 * 只能靠 shell-runner 跑 cat 读文件，既走危险命令检测、又拿不到结构化输出。
 */
@Injectable()
export class FileReadHandler implements IToolHandler {
  private readonly logger = new Logger(FileReadHandler.name)

  async execute(input: Record<string, unknown>, _config: Record<string, unknown> = {}): Promise<ToolOutput> {
    const { filePath, offsetLine = 1, limit = 500, encoding = 'utf-8', _workspaceRoot } = input as unknown as FileReadInput

    if (!filePath || typeof filePath !== 'string') {
      return { data: { success: false, error: 'filePath is required and must be a string' } }
    }
    if (!_workspaceRoot || typeof _workspaceRoot !== 'string') {
      this.logger.warn(`[file-read] REJECT no _workspaceRoot: filePath=${filePath}`)
      return {
        data: {
          success: false,
          error:
            'file-read requires a project-bound task. The current task has no associated workspace. ' +
            'Ask the assignee to bind the task to a project/codeRepo, then retry.',
        },
      }
    }

    const allowedRoot = resolve(_workspaceRoot)
    const target = resolve(filePath)
    const insideRoot = target === allowedRoot || target.startsWith(allowedRoot + sep)
    if (!insideRoot) {
      this.logger.warn(`[file-read] REJECT out-of-sandbox: target=${target} root=${allowedRoot}`)
      return {
        data: {
          success: false,
          error: `Path outside workspace. Resolved="${target}", allowed root="${allowedRoot}".`,
        },
      }
    }

    try {
      const info = await stat(target)
      if (!info.isFile()) {
        return { data: { success: false, error: `Not a regular file: ${target}` } }
      }
      // 防超大文件（>5MB）直接拒绝 - LLM 处理不了
      if (info.size > 5 * 1024 * 1024) {
        return {
          data: {
            success: false,
            error: `File too large: ${info.size} bytes (> 5MB). Use shell-runner with head/tail/grep to extract the part you need.`,
            filePath: target,
            size: info.size,
          },
        }
      }

      const content = await readFile(target, encoding)
      const allLines = content.split(/\r?\n/)
      const totalLines = allLines.length
      const startIdx = Math.max(0, (offsetLine ?? 1) - 1)
      const endIdx = Math.min(totalLines, startIdx + (limit ?? 500))
      const slice = allLines.slice(startIdx, endIdx)
      const truncated = endIdx < totalLines

      // 带行号返回，方便 LLM 后续引用做 edit
      const numbered = slice.map((line, i) => `${startIdx + i + 1}\t${line}`).join('\n')

      this.logger.log(`[file-read] read ${target} lines=${startIdx + 1}-${endIdx}/${totalLines}`)
      return {
        data: {
          success: true,
          filePath: target,
          content: numbered,
          startLine: startIdx + 1,
          endLine: endIdx,
          totalLines,
          truncated,
          ...(truncated && { hint: `File has ${totalLines} lines total; only showed ${startIdx + 1}-${endIdx}. Call again with offsetLine=${endIdx + 1} to continue.` }),
        },
      }
    } catch (err: any) {
      this.logger.warn(`[file-read] failed: ${err.message}`)
      return {
        data: {
          success: false,
          error: err.message,
          filePath: target,
        },
      }
    }
  }
}
