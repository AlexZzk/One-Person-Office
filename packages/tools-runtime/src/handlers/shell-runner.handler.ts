import { Injectable, Logger } from '@nestjs/common'
import { exec } from 'child_process'
import { existsSync, statSync } from 'fs'
import { promisify } from 'util'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

const execAsync = promisify(exec)

export interface ShellInput {
  command: string
  cwd?: string
  timeout?: number   // ms, default 30000
  env?: Record<string, string>
}

function buildShellErrorMessage(err: any, command: string, cwd: string | undefined): string {
  const parts: string[] = []
  const msg = typeof err?.message === 'string' ? err.message.trim() : ''

  // ── ENOENT 误导诊断: Node 在 Windows 上 cwd 不存在 / ComSpec 缺失时,
  //    错误文本是 "spawn cmd.exe ENOENT", 看起来像 shell 不见, 实则多半是 cwd.
  //    Unix 类似 "spawn /bin/sh ENOENT" 多半是 PATH 严重损坏 (容器极简镜像).
  const isEnoentShell = /ENOENT/.test(msg) &&
    /(cmd\.exe|powershell|\/bin\/sh|\/bin\/bash|\/usr\/bin\/env)/i.test(msg)
  if (isEnoentShell) {
    parts.push(msg)
    if (cwd && !existsSync(cwd)) {
      parts.push(`hint=cwd does not exist: "${cwd}". This is the actual cause — the shell IS available, ` +
        `but Node cannot start a process in a non-existent directory. ` +
        `Make sure your code repo / project workspace has been cloned first (workspace-clone API), ` +
        `or omit "cwd" to use the worker process's default directory.`)
    } else if (process.platform === 'win32') {
      parts.push('hint=Windows shell lookup failed. Check that %SystemRoot%\\System32 is in PATH ' +
        'and ComSpec env var points to cmd.exe.')
    } else {
      parts.push('hint=Shell binary not found in PATH. If running in a minimal container, ensure /bin/sh exists.')
    }
    return parts.join(' | ')
  }

  parts.push(msg || 'Command execution failed')

  if (typeof err?.code !== 'undefined') parts.push(`exitCode=${String(err.code)}`)
  if (typeof err?.signal !== 'undefined' && err.signal) parts.push(`signal=${String(err.signal)}`)

  const stderr = String(err?.stderr ?? '').trim()
  const stdout = String(err?.stdout ?? '').trim()
  if (stderr) parts.push(`stderr=${stderr}`)
  if (stdout) parts.push(`stdout=${stdout}`)

  // 常见场景: 在 bash 环境里误用 Windows 路径
  if (/[A-Za-z]:\\/.test(command) && process.platform !== 'win32') {
    parts.push(
      'hint=Detected Windows-style path (e.g. D:\\...) in a non-Windows shell. ' +
      'Use POSIX path (/workspace/...) or switch to a Windows shell runtime.',
    )
  }

  return parts.join(' | ')
}

/**
 * 危险命令黑名单（正则）。
 *
 * 命中任一条 → 直接拒绝执行；返回 `success=false, code='DANGEROUS_COMMAND'`，
 * 由 worker-engine 写一条 `tool_failed` BehaviorLog 标记 `needs_approval`，
 * AI 收到后会按 prompt 指引去 `defer` 或 `block`。
 *
 * 设计原则：
 *   1. 宁可误杀（用户后续可申请审批/调整黑名单），不让 AI 错删生产数据
 *   2. 只匹配真正"无法撤销 / 系统级"的破坏，不限制普通编程操作（git checkout / rm 单文件 / npm install 等都放行）
 *   3. 不强依赖 sudo 是否存在，匹配命令文本即可
 */
const DANGEROUS_PATTERNS: { pattern: RegExp; reason: string }[] = [
  // 递归删除根目录 / 关键系统目录
  { pattern: /\brm\s+(-[a-zA-Z]*[rfRF][a-zA-Z]*\s+|--recursive\s+|--force\s+)+(\/|\/\*|~|\$HOME|\/etc|\/usr|\/bin|\/sbin|\/var|\/boot|\/lib|\/opt|\/root)(\s|$|;|&|\|)/, reason: 'recursive delete on root or system directory' },
  { pattern: /\brm\s+-[a-zA-Z]*[rfRF][a-zA-Z]*\s+--no-preserve-root\b/, reason: 'rm -rf with --no-preserve-root' },
  // 直接写裸设备 / 格式化
  { pattern: /\bdd\s+.*\bof=\/dev\/(sd[a-z]|nvme|hd[a-z]|disk)/i, reason: 'dd to raw block device' },
  { pattern: /\bmkfs(\.[a-z0-9]+)?\s+\/dev\//, reason: 'filesystem reformat (mkfs)' },
  { pattern: /\b(fdisk|parted|gdisk|sfdisk)\s+\/dev\//, reason: 'disk partition tool on raw device' },
  { pattern: />\s*\/dev\/(sd[a-z]|nvme|hd[a-z])/i, reason: 'redirect into raw block device' },
  // fork bomb
  { pattern: /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/, reason: 'fork bomb' },
  // curl/wget | sh — 远程脚本直接执行
  { pattern: /\b(curl|wget|fetch)\s+[^\|;&]+\s*\|\s*(sh|bash|zsh|ksh|csh|tcsh|fish|python|perl|node|ruby)\b/, reason: 'pipe network download into shell/interpreter' },
  // chmod / chown 递归扫整个系统
  { pattern: /\bchmod\s+(-R\s+)?[0-7]{3,4}\s+(\/|~|\$HOME)(\s|$|;|&|\|)/, reason: 'chmod recursively at root / home' },
  { pattern: /\bchown\s+(-R\s+)?[^\s]+\s+(\/|~|\$HOME)(\s|$|;|&|\|)/, reason: 'chown recursively at root / home' },
  // sudo（任何 sudo 提权命令一律拦截，避免误升权）
  { pattern: /\bsudo\b/, reason: 'sudo privilege escalation' },
  { pattern: /\b(doas|su)\s+(-|root|admin)/, reason: 'privilege escalation (doas/su)' },
  // shutdown / reboot
  { pattern: /\b(shutdown|halt|poweroff|reboot|init\s+[06])\b/, reason: 'system shutdown / reboot' },
  // 写入关键文件
  { pattern: />\s*\/etc\/(passwd|shadow|sudoers|hosts|fstab|crontab)(\s|$)/, reason: 'overwrite critical system config' },
  // 改 PATH 之类的环境感染（弱拦截，仅匹配明显的）
  { pattern: /\bexport\s+PATH=\s*$/m, reason: 'wipe PATH' },
]

/** 检查命令是否命中危险黑名单。返回 null 表示通过；返回字符串表示拒绝原因。 */
export function detectDanger(command: string): string | null {
  if (!command) return null
  for (const { pattern, reason } of DANGEROUS_PATTERNS) {
    if (pattern.test(command)) return reason
  }
  return null
}

/**
 * ShellRunnerHandler — 执行 shell 命令
 *
 * 安全说明：
 *   1. 执行前先过黑名单（detectDanger）；命中拒绝并返回 code='DANGEROUS_COMMAND'
 *   2. 仍建议通过工具授权机制控制哪些 Person 可使用
 *   3. 调用方（worker-engine ExecutorService）会在拒绝时写 BehaviorLog 标记 needs_approval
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

    // ── 危险命令拦截 ───────────────────────────────────────────────────────
    const dangerReason = detectDanger(command)
    if (dangerReason) {
      this.logger.warn(`[shell] BLOCKED dangerous command: "${command.slice(0, 120)}" reason=${dangerReason}`)
      return {
        data: {
          success: false,
          code: 'DANGEROUS_COMMAND',
          error: `Refused to execute dangerous command: ${dangerReason}. ` +
            `If you really need this, contact the CEO to grant a one-time approval; ` +
            `meanwhile defer this task with a clear explanation.`,
          needsApproval: true,
          command,
        },
      }
    }

    // ── cwd 预校验: 不存在 / 不是目录 → 立即返回明确错误, 不走 exec
    //    Node 在 Windows 上 cwd 不存在时报 "spawn cmd.exe ENOENT" 会误导 AI 以为
    //    shell 工具坏了, 让它去 defer 任务. 这里提前给清晰原因.
    let effectiveCwd: string
    if (cwd !== undefined && cwd !== null && cwd !== '') {
      if (!existsSync(cwd)) {
        this.logger.warn(`[shell] REJECT cwd does not exist: "${cwd}"`)
        return {
          data: {
            success: false,
            code: 'CWD_NOT_FOUND',
            error: `cwd "${cwd}" does not exist. The shell tool works — but cannot run a command in a missing directory. ` +
              `Likely cause: your code repo / project workspace hasn't been cloned yet. ` +
              `Make sure the repo workspace exists (workspace-clone API is auto-invoked before task execution; ` +
              `if this still fails, the task may be bound to a stale codeRepoId). ` +
              `As a quick workaround, omit cwd to run in the worker process's default directory.`,
            command,
          },
        }
      }
      try {
        if (!statSync(cwd).isDirectory()) {
          return {
            data: {
              success: false,
              code: 'CWD_NOT_A_DIRECTORY',
              error: `cwd "${cwd}" exists but is not a directory.`,
              command,
            },
          }
        }
      } catch {
        // statSync 异常 (权限等) → 让 exec 自己撞墙再走错误路径
      }
      effectiveCwd = cwd
    } else {
      effectiveCwd = process.cwd()
    }

    this.logger.log(`[shell] executing: ${command.slice(0, 200)} (cwd=${effectiveCwd})`)
    const startedAt = Date.now()

    // ── Windows 兜底: 显式指定 shell, 避免 ComSpec 异常时 Node 找不到 cmd.exe
    const execOpts: Parameters<typeof execAsync>[1] = {
      cwd: effectiveCwd,
      timeout,
      env: env ? { ...process.env, ...env } : undefined,
      maxBuffer: 10 * 1024 * 1024, // 10MB
    }
    if (process.platform === 'win32') {
      const comspec = process.env.ComSpec || process.env.COMSPEC
      if (comspec && existsSync(comspec)) {
        (execOpts as any).shell = comspec
      } else if (existsSync('C:\\Windows\\System32\\cmd.exe')) {
        (execOpts as any).shell = 'C:\\Windows\\System32\\cmd.exe'
      }
      // 否则保持 Node 默认 — 让其报标准 ENOENT, buildShellErrorMessage 会加 hint
    }

    try {
      const { stdout, stderr } = await execAsync(command, execOpts)

      const duration = Date.now() - startedAt
      this.logger.log(`[shell] completed in ${duration}ms`)

      return {
        data: {
          success: true,
          stdout: String(stdout).trim(),
          stderr: String(stderr).trim(),
          duration,
          command,
        },
      }
    } catch (err: any) {
      const duration = Date.now() - startedAt
      const enrichedError = buildShellErrorMessage(err, command, effectiveCwd)
      this.logger.warn(`[shell] failed in ${duration}ms: ${enrichedError}`)
      return {
        data: {
          success: false,
          error: enrichedError,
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
