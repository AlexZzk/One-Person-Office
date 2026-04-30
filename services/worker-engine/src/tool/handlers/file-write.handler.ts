import { Injectable, Logger } from '@nestjs/common'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

export interface FileWriteInput {
  /** 写入文件的绝对路径（必须在 _workspaceRoot 范围内，否则被拒绝） */
  filePath: string
  /** 文件内容 */
  content: string
  /** 文件编码，默认 utf-8 */
  encoding?: BufferEncoding
  /**
   * M0.2 沙箱根路径（由 Worker Engine 注入，LLM 不能伪造）。
   *
   * - 由 ExecutorService 在调用本工具时根据 todo 关联的 project 计算并注入：
   *   `_workspaceRoot = {workspaceRoot}/worker/{personId}/{projectName}`
   * - LLM 即使在 input 里写 _workspaceRoot 也会被 ExecutorService 覆盖
   * - 缺失时本 handler 拒绝写入（任务无项目时不允许写文件）
   *
   * 命名前缀 _ 标记内部字段，与用户/LLM 字段区分。
   */
  _workspaceRoot?: string
}

/**
 * FileWriteHandler — 写入文件到工作空间（M0.2 路径沙箱）
 *
 * 安全模型：
 *   1. 必须由 ExecutorService 注入 _workspaceRoot（项目级工作目录）
 *   2. filePath 经 path.resolve 后必须严格在 _workspaceRoot 之内
 *   3. 任何越界写入（../../etc/passwd / 其他 Person 目录 / 共享 bare repo）一律拒绝
 *
 * 原则：handler 不与 company-service 通信、不查 DB；所有边界由调用方（Executor）决定。
 */
@Injectable()
export class FileWriteHandler implements IToolHandler {
  private readonly logger = new Logger(FileWriteHandler.name)

  async execute(input: Record<string, unknown>, _config: Record<string, unknown> = {}): Promise<ToolOutput> {
    const { filePath, content, encoding = 'utf-8', _workspaceRoot } = input as unknown as FileWriteInput

    if (!filePath || typeof filePath !== 'string') {
      return { data: { success: false, error: 'filePath is required and must be a string' } }
    }
    if (content === undefined || content === null) {
      return { data: { success: false, error: 'content is required' } }
    }

    // M0.2 沙箱：必须有 _workspaceRoot 才允许写入
    if (!_workspaceRoot || typeof _workspaceRoot !== 'string') {
      this.logger.warn(`[file-write] REJECT no _workspaceRoot: filePath=${filePath}`)
      return {
        data: {
          success: false,
          error:
            'file-write requires a project-bound task. The current task has no associated project, so no workspace root is set. ' +
            'If this task should write files, use ask_colleague to get the right project assigned, then retry.',
        },
      }
    }

    // path.resolve 后做前缀比对，防止 .. 越界
    const allowedRoot = resolve(_workspaceRoot)
    const target = resolve(filePath)
    // 允许 target === allowedRoot（边界情形）以及 target 在 allowedRoot/ 之内
    const insideRoot = target === allowedRoot || target.startsWith(allowedRoot + sep)
    if (!insideRoot) {
      this.logger.warn(`[file-write] REJECT out-of-sandbox: target=${target} root=${allowedRoot}`)
      return {
        data: {
          success: false,
          error: `Path outside project workspace. Resolved="${target}", allowed root="${allowedRoot}". ` +
            'Use a path under your project workspace path (see system prompt).',
        },
      }
    }

    this.logger.log(`[file-write] writing: ${target} (root=${allowedRoot})`)
    const startedAt = Date.now()

    try {
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, String(content), encoding)
      const duration = Date.now() - startedAt
      this.logger.log(`[file-write] wrote ${String(content).length} chars to ${target} in ${duration}ms`)
      return {
        data: {
          success: true,
          filePath: target,
          bytesWritten: Buffer.byteLength(String(content), encoding),
          duration,
        },
      }
    } catch (err: any) {
      const duration = Date.now() - startedAt
      this.logger.warn(`[file-write] failed in ${duration}ms: ${err.message}`)
      return {
        data: {
          success: false,
          error: err.message,
          filePath: target,
          duration,
        },
      }
    }
  }
}
