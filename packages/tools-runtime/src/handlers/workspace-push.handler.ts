import { Injectable, Logger } from '@nestjs/common'
import { exec } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

const execAsync = promisify(exec)

const DEFAULT_PROTECTED_BRANCHES = ['main', 'master', 'prod', 'production', 'pre', 'staging', 'release']

export interface WorkspacePushInput {
  /** 要推到的开发分支名; 缺省用 executor 注入的 _branch (任务级 task/<slug>-<id>) */
  branch?: string
  /** Commit message; 必填 */
  commitMessage: string
  /** 限定 add 的文件; 缺省 git add -A */
  files?: string[]
  /** 推送前是否先 pull --rebase origin <branch> (默认 true, 避免和兄弟受派人冲突) */
  rebaseBeforePush?: boolean
  // ↓ executor 注入字段, LLM 不能伪造 (开头 _ 是约定)
  _workspaceRoot?: string
  _branch?: string
  _protectedBranches?: string[]
}

/**
 * WorkspacePushHandler — 把本地 worker workspace 的改动直推到远程"开发分支"
 *
 * 与 workspace-pr 的区别:
 *   - workspace-pr: 推到 protected (main/prod/pre), 创建 Push Request 等审核
 *   - workspace-push: 推到非 protected 的开发分支, 不创建 PR, 队友可直接 pull
 *
 * 用于解决"项目中间过程, 队友互相看不到对方改动"的逻辑断层:
 *   PM 写完文档 → push → 队友 pull → 看到最新文档
 *   架构师写完 API spec → push → 前后端 pull → 基于 spec 各自实现
 *
 * 同一父任务下的所有子任务共享 todo.branch (executor.handleDelegate 维护),
 * 所有人都推同一分支, 互相 pull 即可同步.
 *
 * 流程:
 *   1. 校验 branch 不在 protected list → 命中拒绝, 引导用 workspace-pr
 *   2. cd workspace; git add . (或 add <files>)
 *   3. git diff --cached --quiet 检查有无改动; 无改动 → 直接 push (可能是已有未推 commit)
 *   4. 有改动 → git commit -m <message>
 *   5. 若 rebaseBeforePush: git fetch + git pull --rebase origin <branch> (若冲突 → 返回错误让 AI 处理)
 *   6. git push origin <currentBranch>:<targetBranch>
 *   7. 返回 commit sha + branch
 */
@Injectable()
export class WorkspacePushHandler implements IToolHandler {
  private readonly logger = new Logger(WorkspacePushHandler.name)

  async execute(input: Record<string, unknown>, _config: Record<string, unknown> = {}): Promise<ToolOutput> {
    const {
      branch, commitMessage, files, rebaseBeforePush = true,
      _workspaceRoot, _branch, _protectedBranches,
    } = input as unknown as WorkspacePushInput

    if (!_workspaceRoot) {
      return { data: { success: false, error: 'workspace-push requires a project-bound task (no workspace root injected).' } }
    }
    if (!existsSync(_workspaceRoot)) {
      return { data: { success: false, code: 'WORKSPACE_MISSING', error: `Workspace path "${_workspaceRoot}" does not exist. The repo should have been cloned automatically before task execution.` } }
    }
    if (!commitMessage || typeof commitMessage !== 'string') {
      return { data: { success: false, error: 'commitMessage is required' } }
    }

    const targetBranch = (branch ?? _branch ?? '').trim()
    if (!targetBranch) {
      return { data: { success: false, error: 'No branch specified. Either pass `branch` in input or rely on executor-injected _branch (delegate-generated task branch).' } }
    }

    // 步骤 1: protected branch 拒绝
    const protectedList = (_protectedBranches && _protectedBranches.length > 0)
      ? _protectedBranches : DEFAULT_PROTECTED_BRANCHES
    if (protectedList.includes(targetBranch)) {
      return {
        data: {
          success: false,
          code: 'PROTECTED_BRANCH',
          error: `Branch "${targetBranch}" is PROTECTED (${protectedList.join(', ')}). Use workspace-pr to deliver to it via PR review. workspace-push is for inter-task collaboration on dev branches only.`,
          branch: targetBranch,
        },
      }
    }

    const run = async (cmd: string): Promise<{ ok: true; stdout: string; stderr: string } | { ok: false; stdout: string; stderr: string; code: number | string }> => {
      try {
        const { stdout, stderr } = await execAsync(cmd, { cwd: _workspaceRoot, timeout: 60_000, maxBuffer: 10 * 1024 * 1024 })
        return { ok: true, stdout: String(stdout), stderr: String(stderr) }
      } catch (err: any) {
        return { ok: false, stdout: String(err?.stdout ?? ''), stderr: String(err?.stderr ?? err?.message ?? ''), code: err?.code ?? -1 }
      }
    }

    try {
      // 步骤 2: 切到目标 branch (不存在就创建)
      const currentBranchRes = await run('git rev-parse --abbrev-ref HEAD')
      const currentBranch = currentBranchRes.ok ? currentBranchRes.stdout.trim() : ''
      if (currentBranch !== targetBranch) {
        // 检查 branch 是否已存在
        const showRes = await run(`git show-ref --verify --quiet refs/heads/${targetBranch}`)
        if (showRes.ok) {
          const co = await run(`git checkout ${targetBranch}`)
          if (!co.ok) return { data: { success: false, code: 'CHECKOUT_FAILED', error: co.stderr || co.stdout || 'checkout failed', branch: targetBranch } }
        } else {
          // 新建 branch (基于当前 HEAD, 通常是 main)
          const co = await run(`git checkout -b ${targetBranch}`)
          if (!co.ok) return { data: { success: false, code: 'CHECKOUT_FAILED', error: co.stderr || co.stdout || 'checkout -b failed', branch: targetBranch } }
        }
      }

      // 步骤 3: add files
      const addCmd = (files && files.length > 0)
        ? `git add ${files.map(f => JSON.stringify(f)).join(' ')}`
        : 'git add -A'
      const addRes = await run(addCmd)
      if (!addRes.ok) return { data: { success: false, code: 'GIT_ADD_FAILED', error: addRes.stderr || addRes.stdout, branch: targetBranch } }

      // 步骤 4: 检查有无 staged 改动; 无 → 跳过 commit 但仍 push (可能有以前的未推 commit)
      const diffRes = await run('git diff --cached --quiet')
      const hasStaged = !diffRes.ok  // git diff --quiet 在 diff 非空时退 1, 我们这里 ok=false 即有差异
      let commitSha = ''
      let committed = false
      if (hasStaged) {
        const safeMsg = commitMessage.replace(/"/g, '\\"')
        const commitRes = await run(`git commit -m "${safeMsg}"`)
        if (!commitRes.ok) {
          return { data: { success: false, code: 'GIT_COMMIT_FAILED', error: commitRes.stderr || commitRes.stdout, branch: targetBranch } }
        }
        committed = true
      }

      // 步骤 5: 可选 rebase before push (并发安全)
      if (rebaseBeforePush) {
        await run(`git fetch origin ${targetBranch}`).catch(() => {})  // 远端可能还没此 branch, 忽略
        const rebaseRes = await run(`git pull --rebase origin ${targetBranch}`)
        if (!rebaseRes.ok) {
          // pull 失败常因 remote 没此 branch — 不致命, 继续 push; 但若是冲突要报告
          const msg = (rebaseRes.stderr + rebaseRes.stdout).toLowerCase()
          if (msg.includes('conflict') || msg.includes('merge conflict')) {
            await run('git rebase --abort').catch(() => {})
            return {
              data: {
                success: false,
                code: 'REBASE_CONFLICT',
                error: 'Rebase against origin/' + targetBranch + ' produced conflicts. Pull and resolve manually, then retry.',
                branch: targetBranch,
                stderr: rebaseRes.stderr.slice(0, 800),
              },
            }
          }
          // 否则当作 "remote 没此 branch" 忽略 (first push)
        }
      }

      // 步骤 6: push
      const pushRes = await run(`git push -u origin ${targetBranch}`)
      if (!pushRes.ok) {
        return {
          data: {
            success: false,
            code: 'GIT_PUSH_FAILED',
            error: pushRes.stderr || pushRes.stdout || 'push failed',
            branch: targetBranch,
            hint: 'If push was rejected as non-fast-forward, retry with rebaseBeforePush=true.',
          },
        }
      }

      // 取最新 HEAD sha
      const shaRes = await run('git rev-parse HEAD')
      if (shaRes.ok) commitSha = shaRes.stdout.trim()

      this.logger.log(`[workspace-push] branch=${targetBranch} committed=${committed} sha=${commitSha.slice(0, 8)}`)
      return {
        data: {
          success: true,
          branch: targetBranch,
          commitSha,
          committed,
          message: committed
            ? `Pushed to ${targetBranch} (new commit ${commitSha.slice(0, 8)}). Teammates can now workspace-pull this branch.`
            : `Already up-to-date on ${targetBranch} (no new changes to commit; pushed any prior local commits).`,
        },
      }
    } catch (err: any) {
      this.logger.warn(`[workspace-push] unexpected error: ${err?.message}`)
      return { data: { success: false, error: err?.message ?? 'unknown error' } }
    }
  }
}
