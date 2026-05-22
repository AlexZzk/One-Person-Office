import { Injectable, Logger } from '@nestjs/common'
import { exec } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

const execAsync = promisify(exec)

export interface WorkspacePullInput {
  /** 要拉取的开发分支名; 缺省用 executor 注入的 _branch (任务级 task/<slug>-<id>) */
  branch?: string
  /**
   * 本地 dirty (有未 commit 改动) 时的处理:
   *   - 'stash' (默认): 自动 stash 改动, pull 后 pop (可能 conflict)
   *   - 'refuse': 直接拒绝, 让 AI 先 workspace-push 把自己的工作提交
   *   - 'discard': 丢弃本地 dirty, 强制对齐 origin (危险)
   */
  dirtyPolicy?: 'stash' | 'refuse' | 'discard'
  // executor 注入字段
  _workspaceRoot?: string
  _branch?: string
}

/**
 * WorkspacePullHandler — 从远程拉取某个开发分支到本地 worker workspace
 *
 * 用途: 队友刚推了新代码 / 文档, 当前 AI 想看到最新内容. 配合 workspace-push 使用:
 *   PM workspace-push docs/API.md → 架构师 workspace-pull → 看到 API.md
 *
 * 同一父任务下成员通常都用同一个 todo.branch, 这里默认拉 _branch (执行器注入).
 * 也可以显式传 branch 拉别的分支 (比如想 review 同事在另一个 task 上的工作).
 *
 * 流程:
 *   1. 检查本地 dirty: 按 dirtyPolicy 决定 (stash/refuse/discard)
 *   2. git fetch origin <branch>
 *   3. 若本地无此 branch → git checkout -b branch origin/branch
 *      若已有 → git checkout branch + git reset --hard origin/branch (确保对齐远端最新)
 *   4. 若曾 stash → git stash pop (可能冲突)
 *   5. 返回 HEAD sha + 文件清单 (本次相对上次 HEAD 的 diff)
 */
@Injectable()
export class WorkspacePullHandler implements IToolHandler {
  private readonly logger = new Logger(WorkspacePullHandler.name)

  async execute(input: Record<string, unknown>, _config: Record<string, unknown> = {}): Promise<ToolOutput> {
    const {
      branch, dirtyPolicy = 'stash',
      _workspaceRoot, _branch,
    } = input as unknown as WorkspacePullInput

    if (!_workspaceRoot) {
      return { data: { success: false, error: 'workspace-pull requires a project-bound task (no workspace root injected).' } }
    }
    if (!existsSync(_workspaceRoot)) {
      return { data: { success: false, code: 'WORKSPACE_MISSING', error: `Workspace path "${_workspaceRoot}" does not exist.` } }
    }
    const targetBranch = (branch ?? _branch ?? '').trim()
    if (!targetBranch) {
      return { data: { success: false, error: 'No branch specified. Either pass `branch` or rely on executor-injected _branch (task branch).' } }
    }

    const run = async (cmd: string): Promise<{ ok: boolean; stdout: string; stderr: string }> => {
      try {
        const { stdout, stderr } = await execAsync(cmd, { cwd: _workspaceRoot, timeout: 60_000, maxBuffer: 10 * 1024 * 1024 })
        return { ok: true, stdout: String(stdout), stderr: String(stderr) }
      } catch (err: any) {
        return { ok: false, stdout: String(err?.stdout ?? ''), stderr: String(err?.stderr ?? err?.message ?? '') }
      }
    }

    try {
      // 步骤 1: 处理本地 dirty
      const statusRes = await run('git status --porcelain')
      const isDirty = statusRes.ok && statusRes.stdout.trim().length > 0
      let stashed = false
      if (isDirty) {
        if (dirtyPolicy === 'refuse') {
          return {
            data: {
              success: false,
              code: 'LOCAL_DIRTY',
              error: 'Your workspace has uncommitted changes. workspace-push your work first, or call again with dirtyPolicy="stash" to set them aside temporarily.',
              dirtyFiles: statusRes.stdout.split('\n').filter(Boolean).slice(0, 20),
            },
          }
        } else if (dirtyPolicy === 'discard') {
          // 丢弃本地改动
          await run('git reset --hard HEAD').catch(() => {})
          await run('git clean -fd').catch(() => {})
        } else {
          // stash (含 untracked)
          const stashRes = await run(`git stash push -u -m "auto-stash before workspace-pull ${new Date().toISOString()}"`)
          if (stashRes.ok) stashed = true
          // stash 失败就继续 — pull 可能能 fast-forward
        }
      }

      // 步骤 2: fetch
      const fetchRes = await run(`git fetch origin ${targetBranch}`)
      if (!fetchRes.ok) {
        return {
          data: {
            success: false,
            code: 'FETCH_FAILED',
            error: `Failed to fetch ${targetBranch} from origin: ${fetchRes.stderr || fetchRes.stdout}. Branch may not exist on remote yet.`,
            branch: targetBranch,
          },
        }
      }

      // 步骤 3: checkout + reset --hard
      const showLocalRes = await run(`git show-ref --verify --quiet refs/heads/${targetBranch}`)
      if (showLocalRes.ok) {
        // 本地已有分支 → checkout + reset --hard origin/<branch>
        const co = await run(`git checkout ${targetBranch}`)
        if (!co.ok) return { data: { success: false, code: 'CHECKOUT_FAILED', error: co.stderr || co.stdout, branch: targetBranch } }
        const reset = await run(`git reset --hard origin/${targetBranch}`)
        if (!reset.ok) return { data: { success: false, code: 'RESET_FAILED', error: reset.stderr || reset.stdout, branch: targetBranch } }
      } else {
        // 本地无 → checkout -b 跟踪 origin
        const co = await run(`git checkout -b ${targetBranch} origin/${targetBranch}`)
        if (!co.ok) return { data: { success: false, code: 'CHECKOUT_FAILED', error: co.stderr || co.stdout, branch: targetBranch } }
      }

      // 步骤 4: 还原 stash (若有)
      let stashConflict = false
      if (stashed) {
        const popRes = await run('git stash pop')
        if (!popRes.ok && /conflict/i.test(popRes.stderr + popRes.stdout)) {
          stashConflict = true
        }
      }

      // 步骤 5: 取 HEAD + 最近一次 commit msg + 变更文件清单 (相对上一次 HEAD 不易拿; 这里给"最新 5 个 commit 的简短 log")
      const shaRes = await run('git rev-parse HEAD')
      const logRes = await run('git log -5 --pretty=format:"%h %an %ad %s" --date=short')
      const lsRes = await run(`git diff --name-only HEAD~1 HEAD 2>/dev/null || git ls-tree -r --name-only HEAD | head -50`)
      const headSha = shaRes.ok ? shaRes.stdout.trim() : ''
      const recentCommits = logRes.ok ? logRes.stdout.trim().split('\n').slice(0, 5) : []
      const changedFiles = lsRes.ok ? lsRes.stdout.trim().split('\n').filter(Boolean).slice(0, 30) : []

      this.logger.log(`[workspace-pull] branch=${targetBranch} head=${headSha.slice(0, 8)} stashed=${stashed} conflict=${stashConflict}`)
      return {
        data: {
          success: true,
          branch: targetBranch,
          headSha,
          recentCommits,
          changedFiles,
          stashed,
          stashConflict,
          message: stashConflict
            ? `Pulled ${targetBranch} (HEAD=${headSha.slice(0, 8)}). WARN: your stashed changes conflicted with pulled code — resolve manually before next commit.`
            : `Pulled ${targetBranch} (HEAD=${headSha.slice(0, 8)}). Now you can file-read the latest files.`,
        },
      }
    } catch (err: any) {
      this.logger.warn(`[workspace-pull] unexpected error: ${err?.message}`)
      return { data: { success: false, error: err?.message ?? 'unknown error' } }
    }
  }
}
