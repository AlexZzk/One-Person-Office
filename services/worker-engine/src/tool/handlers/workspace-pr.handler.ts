import { Injectable, Logger } from '@nestjs/common'
import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import type { IToolHandler, ToolOutput } from '@claw/tools-runtime'

const execAsync = promisify(exec)

const COMPANY_SERVICE_URL = process.env.COMPANY_SERVICE_URL ?? 'http://localhost:8083'

export interface WorkspacePrInput {
  /** Person 的工作空间路径（包含 git repo 的目录） */
  workspacePath: string
  /** 推送的分支名，如 task/design-2024 */
  branch: string
  /** Commit 消息 */
  commitMessage: string
  /** PR 摘要 */
  summary: string
  /** 公司 ID */
  companyId: string
  /** 项目 ID */
  projectId: string
  /** R4 codeRepo 单轨: PR 分支所在的代码仓 (merge/diff 按它解析 bare repo) */
  codeRepoId?: string
  /** Person ID */
  personId: string
  /** Todo ID（可选，用于页面追踪） */
  taskId?: string
  /** 目标分支，默认 main */
  targetBranch?: string
}

/**
 * WorkspacePrHandler — 提交工作空间变更并创建 Push Request
 *
 * 操作流程：
 *   1. git -C <workspacePath> add -A
 *   2. git -C <workspacePath> commit -m <commitMessage>
 *   3. git -C <workspacePath> push origin <branch>
 *   4. POST /companies/<companyId>/workspace/push-requests → 创建 PR 记录
 *
 * 前提：Person 的工作空间已通过 clone API 初始化
 *   POST /companies/<companyId>/workspace/clone
 */
@Injectable()
export class WorkspacePrHandler implements IToolHandler {
  private readonly logger = new Logger(WorkspacePrHandler.name)

  async execute(input: Record<string, unknown>, _config: Record<string, unknown> = {}): Promise<ToolOutput> {
    const {
      workspacePath,
      branch,
      commitMessage,
      summary,
      companyId,
      projectId,
      codeRepoId,
      personId,
      taskId,
      targetBranch = 'main',
    } = input as unknown as WorkspacePrInput

    if (!workspacePath) return { data: { success: false, error: 'workspacePath is required' } }
    if (!branch) return { data: { success: false, error: 'branch is required' } }
    if (!commitMessage) return { data: { success: false, error: 'commitMessage is required' } }
    if (!companyId) return { data: { success: false, error: 'companyId is required' } }
    if (!projectId) return { data: { success: false, error: 'projectId is required' } }
    if (!personId) return { data: { success: false, error: 'personId is required' } }

    // T1-8d: workspace-pr 只用于交付到 protected 分支 (main/prod/pre).
    // 中间过程的协作 (开发分支) 应该走 workspace-push, 不必走 PR 审核.
    // 如果 targetBranch 是开发分支 (非 protected), 拒绝并引导用 workspace-push.
    const PROTECTED_BRANCHES = ['main', 'master', 'prod', 'production', 'pre', 'staging', 'release']
    if (!PROTECTED_BRANCHES.includes(targetBranch)) {
      return {
        data: {
          success: false,
          code: 'NON_PROTECTED_TARGET',
          error: `workspace-pr targets "${targetBranch}" which is NOT a protected branch. ` +
            `PRs are only for delivering to ${PROTECTED_BRANCHES.join(' / ')}. ` +
            `For mid-task collaboration on dev branches use workspace-push instead — teammates can workspace-pull to see your changes directly without PR overhead.`,
          targetBranch,
        },
      }
    }

    const startedAt = Date.now()
    const git = (cmd: string) => execAsync(`git -C "${workspacePath}" ${cmd}`)

    try {
      // M0.4 幂等性 (前置检查):若已经有 personId+projectId+branch 组合的 open/approved PR,
      // 直接返回该 PR,不再重复 push/创建。避免 LLM 多步循环里多次调用造成 PR 污染。
      try {
        const existingResp = await fetch(
          `${COMPANY_SERVICE_URL}/companies/workspace/push-requests?` +
          `companyId=${encodeURIComponent(companyId)}` +
          `&personId=${encodeURIComponent(personId)}` +
          `&projectId=${encodeURIComponent(projectId)}` +
          `&sourceBranch=${encodeURIComponent(branch)}` +
          `&status=open`,
        )
        if (existingResp.ok) {
          const existingList = await existingResp.json() as Array<Record<string, unknown>>
          const existing = Array.isArray(existingList) && existingList.length > 0 ? existingList[0] : null
          if (existing) {
            const duration = Date.now() - startedAt
            this.logger.log(`[workspace-pr] PR already open, returning existing: ${existing['id']}`)
            return {
              data: {
                success: true,
                prId: existing['id'],
                prStatus: existing['status'],
                branch,
                targetBranch,
                workspacePath,
                duration,
                idempotentHit: true,
              },
            }
          }
        }
      } catch (err: any) {
        // 查重失败不阻塞主流程,只记日志
        this.logger.warn(`[workspace-pr] idempotency check failed (continuing): ${err?.message}`)
      }

      // 1. Checkout branch (create if needed)
      try {
        await git(`checkout -b "${branch}"`)
      } catch {
        await git(`checkout "${branch}"`)
      }

      // 2. Stage all changes
      await git('add -A')

      // 3. 有 staged 改动才 commit。没有改动不再直接失败 —
      //    T1-8 分支协作下, 团队成员平时用 workspace-push 把提交推上任务分支,
      //    最终交付时工作树是干净的, 但分支上已有一串待交付 commit。
      const { stdout: status } = await git('status --porcelain')
      let committed = false
      if (status.trim()) {
        await git(`commit -m "${commitMessage.replace(/"/g, '\\"')}"`)
        committed = true
      }

      // 分支上一个 commit 都没有 (空仓 + 无改动) → 无可交付
      try {
        await git('rev-parse HEAD')
      } catch {
        return {
          data: {
            success: false,
            error: 'Nothing to deliver — workspace clean and branch has no commits at all',
            workspacePath,
          },
        }
      }

      // 4. Push to bare repo (无新 commit 也推 — 可能有此前未推的本地 commit)
      await git(`push origin "${branch}"`)
      this.logger.log(`[workspace-pr] pushed branch ${branch} from ${workspacePath} (committed=${committed})`)

      // 5. 未产生新 commit 时校验分支确实领先 targetBranch, 否则拒绝空 PR
      if (!committed) {
        let ahead = 1
        try {
          await git(`fetch origin "${targetBranch}"`)
          const { stdout } = await git(`rev-list --count "origin/${targetBranch}..HEAD"`)
          ahead = parseInt(stdout.trim(), 10)
        } catch {
          // targetBranch 在 bare 里还不存在 (空仓首次交付) → 任何 commit 都算领先
        }
        if (Number.isFinite(ahead) && ahead === 0) {
          return {
            data: {
              success: false,
              error: `Nothing to deliver — branch "${branch}" has no commits beyond "${targetBranch}"`,
              workspacePath,
              branch,
            },
          }
        }
      }

      // 6. Create PR record in company service
      const response = await fetch(
        `${COMPANY_SERVICE_URL}/companies/${companyId}/workspace/push-requests`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            personId,
            projectId,
            codeRepoId: codeRepoId ?? null,
            projectPath: workspacePath,
            sourceBranch: branch,
            targetRef: targetBranch,
            taskId: taskId ?? null,
            summary,
          }),
        },
      )

      if (!response.ok) {
        const errText = await response.text()
        throw new Error(`Company service returned ${response.status}: ${errText}`)
      }

      const pr = await response.json() as Record<string, unknown>
      const duration = Date.now() - startedAt
      this.logger.log(`[workspace-pr] PR created: ${pr['id']} in ${duration}ms`)

      return {
        data: {
          success: true,
          prId: pr['id'],
          prStatus: pr['status'],
          branch,
          targetBranch,
          workspacePath,
          duration,
        },
      }
    } catch (err: any) {
      const duration = Date.now() - startedAt
      this.logger.warn(`[workspace-pr] failed in ${duration}ms: ${err.message}`)
      return {
        data: {
          success: false,
          error: err.message,
          workspacePath,
          branch,
          duration,
        },
      }
    }
  }
}
