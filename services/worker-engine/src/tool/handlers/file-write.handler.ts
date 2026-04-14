import { Injectable, Logger } from '@nestjs/common'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

export interface FileWriteInput {
  /** 写入文件的绝对路径 */
  filePath: string
  /** 文件内容 */
  content: string
  /** 文件编码，默认 utf-8 */
  encoding?: BufferEncoding
}

/**
 * FileWriteHandler — 写入文件到磁盘
 *
 * Person 在工作空间中写设计文档、代码等时调用此工具。
 * filePath 应为工作空间内的绝对路径，例如：
 *   /data/workspace/<company-id>/workers/<person-id>/<project-id>/README.md
 *
 * 写入后需配合 workspace_pr 工具提交并推送到共享 bare repo。
 */
@Injectable()
export class FileWriteHandler implements IToolHandler {
  private readonly logger = new Logger(FileWriteHandler.name)

  async execute(input: Record<string, unknown>, _config: Record<string, unknown> = {}): Promise<ToolOutput> {
    const { filePath, content, encoding = 'utf-8' } = input as unknown as FileWriteInput

    if (!filePath || typeof filePath !== 'string') {
      return { data: { success: false, error: 'filePath is required and must be a string' } }
    }
    if (content === undefined || content === null) {
      return { data: { success: false, error: 'content is required' } }
    }

    this.logger.log(`[file-write] writing: ${filePath}`)
    const startedAt = Date.now()

    try {
      await mkdir(dirname(filePath), { recursive: true })
      await writeFile(filePath, String(content), encoding)
      const duration = Date.now() - startedAt
      this.logger.log(`[file-write] wrote ${String(content).length} chars to ${filePath} in ${duration}ms`)
      return {
        data: {
          success: true,
          filePath,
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
          filePath,
          duration,
        },
      }
    }
  }
}
