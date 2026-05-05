import { Injectable, Logger } from '@nestjs/common'
import { exec } from 'child_process'
import { promisify } from 'util'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

const execAsync = promisify(exec)

export interface ShellInput {
  command: string
  cwd?: string
  timeout?: number   // ms, default 30000
  env?: Record<string, string>
}

/**
 * ShellRunnerHandler — 执行 shell 命令
 *
 * 安全说明：此 handler 直接执行 shell 命令，仅应在受信任的环境中启用。
 * 建议通过工具授权机制控制哪些 Person 可以使用此工具。
 *
 * inputSchema 示例：
 *   { "command": "ls -la /tmp", "timeout": 10000 }
 */
@Injectable()
export class ShellRunnerHandler implements IToolHandler {
  private readonly logger = new Logger(ShellRunnerHandler.name)

  async execute(input: Record<string, unknown>, _config: Record<string, unknown> = {}): Promise<ToolOutput> {
    const { command, cwd, timeout = 30000, env } = input as unknown as ShellInput

    if (!command || typeof command !== 'string') {
      return { data: { success: false, error: 'command is required and must be a string' } }
    }

    this.logger.log(`[shell] executing: ${command}`)
    const startedAt = Date.now()

    try {
      const { stdout, stderr } = await execAsync(command, {
        cwd: cwd ?? process.cwd(),
        timeout,
        env: env ? { ...process.env, ...env } : undefined,
        maxBuffer: 10 * 1024 * 1024, // 10MB
      })

      const duration = Date.now() - startedAt
      this.logger.log(`[shell] completed in ${duration}ms`)

      return {
        data: {
          success: true,
          stdout: stdout.trim(),
          stderr: stderr.trim(),
          duration,
          command,
        },
      }
    } catch (err: any) {
      const duration = Date.now() - startedAt
      this.logger.warn(`[shell] failed in ${duration}ms: ${err.message}`)
      return {
        data: {
          success: false,
          error: err.message,
          stdout: err.stdout?.trim() ?? '',
          stderr: err.stderr?.trim() ?? '',
          exitCode: err.code,
          duration,
          command,
        },
      }
    }
  }
}
