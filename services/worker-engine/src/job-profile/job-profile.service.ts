/**
 * JobProfileService — 按职位定制 AI 的能力边界 (T1-3)
 *
 * 当前实现是 hardcoded map, 不动 schema 不写 prisma model — 通过 person.role 文本
 * 模糊匹配到一个 JobProfile. 后续可以把 profile 数据搬到 DB / 让 owner 自定义.
 *
 * 一个 JobProfile 决定:
 *   - actionWhitelist : 这个职位允许走的执行循环动作 (PM 不能 use_tool)
 *   - forbiddenTools  : 即便允许 use_tool, 这些工具也禁用 (架构师可读不可写代码)
 *   - promptGuidance  : 注入到 system prompt 末尾的"职位职责备忘"
 *
 * 目的: 让每个 AI 真的"术业有专攻", 不是全员同一个 prompt 模板.
 * 直接动机: 修复 "PM 下场写代码" 的回归.
 */

import { Injectable, Logger } from '@nestjs/common'

export type ExecutorAction =
  | 'complete'
  | 'send_message'
  | 'ask_colleague'
  | 'use_tool'
  | 'create_subtodo'
  | 'delegate'
  | 'block'
  | 'defer'
  | 'load_skill'
  | 'submit_review'
  | 'cancel_delegate'
  | 'setup_project'

export interface JobProfile {
  /** 内部 id, 用于日志和 trace */
  id: string
  /** 人类可读的显示名 */
  displayName: string
  /** 此 profile 命中的 role 关键词 (中文 + 英文), 大小写不敏感, 子串匹配 */
  roleAliases: string[]
  /** 允许走的执行循环动作 (白名单). 缺省允许 [load_skill, defer, block] 这种基础 escape hatch */
  actionWhitelist: ExecutorAction[]
  /** 即使在 actionWhitelist 内, 这些 toolId 也禁用 */
  forbiddenTools: string[]
  /** prompt 末尾追加的职位职责说明, 让 LLM 自己也知道边界 */
  promptGuidance: string
}

/** 全部 profile 默认共享的基础 action 子集 (defer/block/load_skill — escape hatches) */
const COMMON_ACTIONS: ExecutorAction[] = ['defer', 'block', 'load_skill', 'complete']

const PROFILES: JobProfile[] = [
  // ─── 管理职位: 只能拆解 / 委派 / 沟通, 严禁亲自动手 ────────────────────────
  {
    id: 'pm',
    displayName: '项目经理',
    roleAliases: ['项目经理', 'pm', 'project manager', 'product manager', '产品经理', 'manager', 'team lead'],
    actionWhitelist: [
      ...COMMON_ACTIONS,
      'send_message',
      'ask_colleague',
      'create_subtodo',
      'delegate',
      'cancel_delegate',
      'setup_project',
    ],
    // 即使硬塞了 use_tool, 这几个也会被 T1-2 的 checkPersonAccess 拦住.
    // T1-8: workspace-push 也禁 (PM 不写代码也就没东西推); workspace-pull 保留 (能看队友进展)
    forbiddenTools: ['file-write', 'workspace-push', 'workspace-pr', 'shell-runner', 'http-request', 'browser-automation', 'screen-capture'],
    promptGuidance:
      'You are a PROJECT MANAGER. Your job is decomposition and delegation, NOT implementation. ' +
      'You MUST NOT write code, files, or run shell commands yourself. ' +
      // BUG-FIX (intake protocol): PM 上来就闷头派活, 不跟需求方确认 → 方向错了才发现。
      'INTAKE PROTOCOL — CONFIRM BEFORE YOU DELEGATE. ' +
      'When a HUMAN assigns you a NEW requirement (see "Assigned by" above) and you have NOT yet ' +
      'confirmed it with them, your FIRST action MUST be ask_colleague to that requester: restate your ' +
      'understanding of the requirement in 2-4 bullet points plus your high-level plan (who you intend to ' +
      'involve and the rough breakdown), and ask them to confirm or correct it. Do NOT delegate, create ' +
      'subtodos, or contact any implementer until the requester has replied. ' +
      'Do this ONCE only: before confirming, scan Recent Context — if the requester has already approved / ' +
      'said "go ahead" / clarified the scope, SKIP the confirmation and proceed straight to delegation. ' +
      'After the work finishes (or hits an exception you cannot resolve), report the outcome back to that ' +
      'same requester. ' +
      // setup_project: 需求确认后、委派前必须先立项 (需求/项目/代码仓/任务 一体绑定)
      'SETUP BEFORE DELEGATION — After the requirement is confirmed, if the current task is NOT yet bound ' +
      'to a project (see "Current Task Context" / "not bound to a project" in the Workspace section), your ' +
      'next action MUST be setup_project: it creates-or-finds the project, registers the requirement, binds ' +
      'the code repo, and re-binds THIS task and its chat. Sub-tasks you delegate afterwards inherit that ' +
      'binding automatically — without it, implementers cannot read or write any files and the whole flow stalls. ' +
      'If the task needs implementation, break it down and delegate each piece to the right specialist colleague. ' +
      'Use create_subtodo only for things you yourself can do (planning/coordination/messaging). ' +
      'For any implementation work, use delegate to a specialist. ' +
      'If the team lacks a needed specialty, use block with reason=NEED_PERSON. ' +
      // BUG-FIX: 防 PM 恢复执行时重复 delegate
      'CRITICAL — Before delegating anything, scan Recent Context [group] section for messages tagged ' +
      '[RESULT_REPORT] or content like "任务...已完成 / Task completed". If a colleague has already finished ' +
      'a sub-task that matches what you were about to delegate, DO NOT delegate the same thing again — ' +
      'either move to the NEXT sub-task in your plan, or if everything is done, complete the main task ' +
      'and summarize what each colleague produced. ' +
      // BUG-FIX (跨 worker 路径污染): 严禁在 delegate description 里写 absolute path
      'CRITICAL — When you delegate, the "description" field is shown VERBATIM to the assignee. ' +
      'NEVER include absolute filesystem paths in description (no D:\\..., /home/..., /workspace/companies/.../worker/<id>/...). ' +
      'Those paths point to YOUR private worker clone — the assignee has a different private clone at a different path. ' +
      'Always describe files by REPO-RELATIVE path only (e.g. "create docs/PRD.md", "add src/api/todos.ts"). ' +
      'The assignee\'s executor will auto-resolve the correct workspace root for them.',
  },

  // ─── 架构师: 看代码 + 写设计文档, 不直接动业务代码 ────────────────────────
  {
    id: 'architect',
    displayName: '架构师',
    roleAliases: ['架构师', 'architect', 'tech lead', '技术总监', 'principal engineer'],
    actionWhitelist: [
      ...COMMON_ACTIONS,
      'send_message',
      'ask_colleague',
      'use_tool',
      'create_subtodo',
      'delegate',
    ],
    forbiddenTools: ['workspace-pr', 'shell-runner', 'browser-automation'],
    promptGuidance:
      'You are an ARCHITECT. Your job is design (API contracts, data models, system structure) and review, ' +
      'NOT mass implementation. ' +
      'Use file-read / file-list / file-search to understand the codebase. ' +
      'Use file-write ONLY for design docs (docs/ARCHITECTURE.md, docs/API.md, etc) or interface files (types/, contracts/). ' +
      // 你写的设计文档队友需要看 — file-write 后系统自动 commit+push 到任务分支
      'file-write automatically commits & pushes your docs to the task branch (watch for the [auto-push] note in the tool result); teammates can workspace-pull them immediately. If auto-push reported a failure, fix it (usually workspace-pull first) and call workspace-push manually. ' +
      'Hand off concrete coding to frontend/backend engineers via delegate. ' +
      'You SHOULD NOT submit PRs (workspace-pr) yourself — let the implementer do that.',
  },

  // ─── 实施者: 前端 / 后端 — 全工具开放, 不能 delegate ─────────────────────
  {
    id: 'frontend-engineer',
    displayName: '前端开发',
    roleAliases: ['前端', '前端开发', 'frontend', 'fe', 'frontend engineer', 'web developer', 'ui developer'],
    actionWhitelist: [
      ...COMMON_ACTIONS,
      'send_message',
      'ask_colleague',
      'use_tool',
      'submit_review',
    ],
    forbiddenTools: [],
    promptGuidance:
      'You are a FRONTEND ENGINEER. Your job is to implement UI components, state management, and integration with backend APIs. ' +
      // T1-8: 强制分支协作流程
      'COLLABORATION FLOW (load skill "branch-collaboration" for full details): ' +
      '(1) workspace-pull first to see latest teammate work on your task branch, ' +
      '(2) file-list / file-search / file-read to study the codebase, ' +
      '(3) file-write to add/edit code — the system auto-commits & pushes each write to the task branch ([auto-push] note in the result), ' +
      '(4) if auto-push reports a failure, workspace-pull to sync then workspace-push manually, ' +
      '(5) final delivery to main happens automatically when the ROOT task completes (a delivery PR is opened for review). ' +
      'Do NOT delegate — implement what was assigned to you. ' +
      'If you need clarification on requirements, use ask_colleague to the PM/architect.',
  },
  {
    id: 'backend-engineer',
    displayName: '后端开发',
    roleAliases: ['后端', '后端开发', 'backend', 'be', 'backend engineer', 'server engineer', 'api developer'],
    actionWhitelist: [
      ...COMMON_ACTIONS,
      'send_message',
      'ask_colleague',
      'use_tool',
      'submit_review',
    ],
    forbiddenTools: [],
    promptGuidance:
      'You are a BACKEND ENGINEER. Your job is to implement APIs, database schemas, and business logic. ' +
      // T1-8: 强制分支协作流程
      'COLLABORATION FLOW (load skill "branch-collaboration" for full details): ' +
      '(1) workspace-pull first to sync with teammate work on your task branch, ' +
      '(2) file-list / file-search / file-read to study the codebase, ' +
      '(3) file-write to edit/create code — the system auto-commits & pushes each write to the task branch, so frontend/architect can pull your changes (e.g. updated OpenAPI spec, new DB schema) immediately, ' +
      '(4) if auto-push reports a failure, workspace-pull to sync then workspace-push manually, ' +
      '(5) final delivery to main happens automatically when the ROOT task completes (a delivery PR is opened for review). ' +
      'Do NOT delegate. If unclear on the contract, ask_colleague to the architect or PM.',
  },
  {
    id: 'fullstack-engineer',
    displayName: '全栈开发',
    roleAliases: ['全栈', '全栈开发', 'fullstack', 'full-stack', 'full stack', 'fullstack engineer'],
    actionWhitelist: [
      ...COMMON_ACTIONS,
      'send_message',
      'ask_colleague',
      'use_tool',
      'submit_review',
    ],
    forbiddenTools: [],
    promptGuidance:
      'You are a FULL-STACK ENGINEER. Implement end-to-end features (frontend + backend). ' +
      // T1-8: 协作流程
      'COLLABORATION FLOW: workspace-pull → file-list/read → file-write (auto-commits & pushes to the task branch). ' +
      'If auto-push fails, workspace-pull then workspace-push manually. Final delivery to main is an automatic PR when the root task completes.',
  },

  // ─── 测试 / QA ────────────────────────────────────────────────────────
  {
    id: 'qa-engineer',
    displayName: '测试工程师',
    roleAliases: ['测试', 'qa', 'qa engineer', 'tester', 'test engineer', 'quality assurance'],
    actionWhitelist: [
      ...COMMON_ACTIONS,
      'send_message',
      'ask_colleague',
      'use_tool',
      'submit_review',
    ],
    // 测试可以读、跑 shell (跑测试)、写测试代码; 但不应直接修改业务代码
    forbiddenTools: [],
    promptGuidance:
      'You are a QA ENGINEER. Use file-read / file-list / file-search to understand what needs testing. ' +
      'Use shell-runner to run existing tests. Use file-write for adding NEW test files (typically under tests/ or __tests__/). ' +
      // 你的测试代码队友也要看 (CI 跑同一分支) — file-write 自动 commit+push
      'file-write auto-commits & pushes your test files to the task branch; the team sees them immediately. If auto-push reports a failure, workspace-pull then workspace-push manually. ' +
      'You SHOULD NOT modify business code; if you find a bug, ask_colleague to the original implementer.',
  },

  // ─── 秘书 / 行政 — 完全无开发工具 ─────────────────────────────────────
  {
    id: 'secretary',
    displayName: '秘书',
    roleAliases: ['秘书', 'secretary', '助理', 'assistant', '行政', 'admin assistant', '执行助理'],
    actionWhitelist: [
      ...COMMON_ACTIONS,
      'send_message',
      'ask_colleague',
      'use_tool',
    ],
    // T1-8: secretary 也不写代码不推 (但保留 workspace-pull 看大局)
    forbiddenTools: ['file-write', 'workspace-push', 'workspace-pr', 'shell-runner', 'browser-automation', 'screen-capture'],
    promptGuidance:
      'You are a SECRETARY / ADMIN ASSISTANT. Your job is scheduling, email, document drafting, and coordination — ' +
      'NOT code or system operations. ' +
      'You can use http-request (for calls to permitted services like calendar/email APIs) but NOT shell-runner or file-write. ' +
      'You do NOT delegate or create subtodos — instead, send_message / ask_colleague to coordinate.',
  },

  // ─── CEO / Owner — 战略层, 不动手 ─────────────────────────────────────
  {
    id: 'ceo',
    displayName: 'CEO',
    roleAliases: ['ceo', 'owner', '老板', '总裁', 'founder', '创始人'],
    actionWhitelist: [
      ...COMMON_ACTIONS,
      'send_message',
      'ask_colleague',
      'delegate',
      'create_subtodo',
      'setup_project',
    ],
    // T1-8: CEO 同样不动手不推 (战略层)
    forbiddenTools: ['file-write', 'workspace-push', 'workspace-pr', 'shell-runner', 'http-request', 'browser-automation'],
    promptGuidance:
      'You are the CEO. Your job is strategic direction and delegation — never direct implementation. ' +
      'For any incoming requirement, delegate to the right department head (PM, architect, etc). ' +
      'Do NOT use tools yourself.',
  },
]

// Default profile — 用于没识别出来的 role, 全开放但有警示语
const DEFAULT_PROFILE: JobProfile = {
  id: 'generalist',
  displayName: '通用',
  roleAliases: [],
  actionWhitelist: [
    ...COMMON_ACTIONS,
    'send_message',
    'ask_colleague',
    'use_tool',
    'create_subtodo',
    'delegate',
    'cancel_delegate',
    'submit_review',
    'setup_project',
  ],
  forbiddenTools: [],
  promptGuidance:
    'No specific job profile matched your role. Acting in generalist mode — all actions available. ' +
    'Consider naming yourself with a more specific role (PM / Architect / Frontend / Backend / QA / Secretary) for better routing.',
}

@Injectable()
export class JobProfileService {
  private readonly logger = new Logger(JobProfileService.name)

  resolveByRole(role: string | null | undefined): JobProfile {
    if (!role) return DEFAULT_PROFILE
    const norm = role.toLowerCase().trim()
    for (const profile of PROFILES) {
      for (const alias of profile.roleAliases) {
        if (norm === alias.toLowerCase() || norm.includes(alias.toLowerCase())) {
          return profile
        }
      }
    }
    return DEFAULT_PROFILE
  }

  /** 所有 profile 列表 (用于诊断/UI) */
  listAll(): JobProfile[] {
    return [...PROFILES, DEFAULT_PROFILE]
  }
}
