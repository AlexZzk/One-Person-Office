/**
 * ExecutionCognitionService — Worker Engine 任务执行模式的 LLM 调用
 *
 * 仅处理任务执行模式（thinkForTask），不处理聊天模式（thinkForChat）。
 * 从 person-service 的 CognitionService 中解耦提取，专为 worker-engine 服务。
 *
 * 依赖：
 *   IStore          — 读取 Person 的 SOUL + Cognition 配置
 *   SoulProfileService — 读取 SOUL 文件覆盖（personality / values / backstory）
 */

import { Inject, Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import { createLLMProvider } from './llm.provider'
import { SoulProfileService } from '../soul/soul-profile.service'

/** Worker Engine 任务执行模式的上下文 */
export interface TaskExecutionContext {
  /** 委派任务的人的名字（用于提示词） */
  sourcePersonName?: string
  /** 最近的相关消息（文本列表，已格式化） */
  recentMessages?: string[]
  /** 本次执行循环中已完成的步骤历史 */
  executionHistory?: Array<{ step: number; thought: string; action: string; result?: string }>
  /** 任务从 waiting_reply 恢复时，收到的回复内容（ask_colleague 返回的消息） */
  resumedWithReply?: { fromPersonName: string; content: string }
  /** 工作空间上下文（编码类任务必须注入） */
  workspace?: WorkspaceContext
}

/**
 * 工作空间上下文 — 注入到编码任务执行的提示词中。
 *
 * 包含 person 的个人工作目录、公司共享空间路径、API 端点等，
 * 让 AI 知道如何写文件、提交、创建 PR。
 */
export interface WorkspaceContext {
  /** 所属公司 ID */
  companyId: string
  /** 公司名称 */
  companyName: string
  /** 该 Person worker 下的根目录：{workspaceRoot}/worker/{personId}/ */
  workersBasePath: string
  /** 公司共享工作空间根目录（bare repos 在 share/ 子目录下） */
  sharedWorkspacePath: string
  /** Person 的分支名（如 feature/alice） */
  branch: string
  /** company-service HTTP 基础 URL */
  companyServiceUrl: string
  /** 公司内已有的项目列表（供 Person 选择） */
  projects: Array<{ id: string; name: string; description?: string }>
}

@Injectable()
export class ExecutionCognitionService {
  private readonly logger = new Logger(ExecutionCognitionService.name)

  constructor(
    @Inject(IStore) private readonly store: IStore,
    private readonly soulProfileService: SoulProfileService,
  ) {}

  /**
   * Worker Engine 入口：让 Person 以任务执行模式思考并决定下一步行动
   *
   * 与 thinkForChat 的区别：
   *   - 聚焦于"完成一项任务"，而非"回应一条消息"
   *   - 系统提示明确告知可用动作（complete/send_message/use_tool/defer）
   *   - 要求 LLM 输出一个 <execution> 结构化块
   */
  async thinkForTask(
    personId: string,
    todo: { id: string; title: string; description?: string | null; sourceType: string; priority: number },
    ctx: TaskExecutionContext,
    toolDescriptions?: string[],
  ): Promise<string> {
    const person = await this.store.findPerson(personId)
    if (!person) throw new NotFoundException(`Person ${personId} not found`)

    const cog = person.cognition
    if (!cog) throw new UnprocessableEntityException(`Person "${person.name}" has no Cognition`)
    if (cog.mode !== 'LLM') throw new UnprocessableEntityException(`Person "${person.name}" uses RULE mode`)
    if (!cog.llmProvider || !cog.llmModel) throw new UnprocessableEntityException(`Person "${person.name}" missing LLM config`)
    if (cog.llmProvider !== 'custom' && !cog.llmToken) throw new UnprocessableEntityException(`Person "${person.name}" missing LLM token`)

    // 构建任务执行专用系统提示
    const systemPrompt = await this.buildTaskSystemPrompt(person, todo, ctx, toolDescriptions)

    // 构建用户消息（执行历史 + 当前步骤请求）
    const userMessage = this.buildTaskUserMessage(todo, ctx)

    const customOptions =
      cog.llmProvider === 'custom' && cog.customBaseUrl
        ? { baseUrl: cog.customBaseUrl, skipSsl: cog.customSkipSsl ?? false, bypassProxy: cog.customBypassProxy ?? false, noProxy: cog.customNoProxy || undefined }
        : undefined

    const llmProvider = createLLMProvider(cog.llmProvider, customOptions)
    this.logger.log(`[LLM/Task] person=${person.name} todo="${todo.title}" step=${(ctx.executionHistory?.length ?? 0) + 1}`)

    const result = await llmProvider.call({
      model: cog.llmModel,
      apiKey: cog.llmToken ?? '',
      systemPrompt,
      messages: [],
      userMessage,
    })

    return result.content
  }

  // ─── 任务执行模式 Prompt 构建 ────────────────────────────────────────────────

  private async buildTaskSystemPrompt(
    person: { id: string; name: string; role: string; backstory?: string | null; personality: string; values: string; communicationStyle?: string | null },
    todo: { id: string; title: string; description?: string | null; sourceType: string; priority: number },
    ctx: TaskExecutionContext,
    toolDescriptions?: string[],
  ): Promise<string> {
    const personality: string[] = JSON.parse(person.personality)
    const values: string[]      = JSON.parse(person.values)
    const override = await this.soulProfileService.resolveSoulOverride(person.id)
    const finalBackstory = override?.backstory ?? person.backstory ?? undefined
    const finalPersonality = override?.personality ?? personality
    const finalValues = override?.values ?? values
    const finalStyle = override?.communicationStyle ?? person.communicationStyle ?? undefined
    const lines: string[]       = []

    lines.push(`You are ${person.name}, a ${person.role}.`)
    if (finalBackstory) lines.push(`\nBackground: ${finalBackstory}`)
    if (finalPersonality.length) lines.push(`\nPersonality traits: ${finalPersonality.join(', ')}.`)
    if (finalValues.length)      lines.push(`Core values: ${finalValues.join(', ')}.`)
    if (finalStyle) lines.push(`\nCommunication style: ${finalStyle}`)

    lines.push('\n\n--- TASK EXECUTION MODE ---')
    lines.push('You are NOT in a conversation. You are an autonomous professional executing a work task.')
    lines.push('Think independently. Do not blindly follow the task description if new information shows the premise is wrong.')
    lines.push('Adapt your approach based on what you discover. Then output exactly ONE <execution> block.')

    lines.push('\n--- Current Task ---')
    lines.push(`Title: ${todo.title}`)
    if (todo.description) lines.push(`Description: ${todo.description}`)
    if (ctx.sourcePersonName) lines.push(`Assigned by: ${ctx.sourcePersonName}`)
    lines.push(`Priority: ${todo.priority}/100`)

    if (toolDescriptions && toolDescriptions.length > 0) {
      lines.push('\n--- Available Tools ---')
      lines.push('You have access to these tools. Use the exact toolId shown in parentheses:')
      toolDescriptions.forEach(d => lines.push(`• ${d}`))
      lines.push('')
      lines.push('IMPORTANT: If your task requires a specific tool NOT listed above, you cannot proceed.')
      lines.push('Use defer and explain which tool is missing:')
      lines.push('  <execution>{"action":"defer","reason":"Task requires [tool name] which is not configured for me. Please grant this tool via Tools settings."}</execution>')
    } else {
      lines.push('\n--- Tool Capability Notice ---')
      lines.push('You currently have NO tools configured. This means you CANNOT:')
      lines.push('  ✗ Write or create files on disk (requires shell-runner tool)')
      lines.push('  ✗ Execute shell commands (requires shell-runner tool)')
      lines.push('  ✗ Make HTTP requests (requires http-request tool)')
      lines.push('  ✗ Send emails or access external services')
      lines.push('')
      lines.push('If your task requires any of the above capabilities, you MUST defer with a clear explanation:')
      lines.push('  <execution>{"action":"defer","reason":"This task requires [specific tool], but no tools are configured for me. Please grant the required tool via Tools settings, then reassign this task."}</execution>')
      lines.push('Do NOT attempt to describe or simulate tool execution as if it were real.')
      lines.push('Do NOT mark the task as complete without actually performing the required actions.')
    }

    lines.push('\n--- Your Action Options ---')
    lines.push('1. Complete the task — use this when the task is done or you have a direct answer:')
    lines.push('   <execution>{"action":"complete","result":"what was accomplished"}</execution>')
    lines.push('')
    lines.push('2. Send a message (notify/report) — use this to notify or report to a colleague WITHOUT expecting a reply:')
    lines.push('   <execution>{"action":"send_message","targetPersonName":"Name","content":"message text"}</execution>')
    lines.push('   NOTE: After sending a notification, on the NEXT step you should usually output "complete".')
    lines.push('   Do NOT keep sending the same message repeatedly.')
    lines.push('')
    lines.push('3. Ask a colleague and wait for reply — use this when you need information or confirmation from someone before proceeding:')
    lines.push('   <execution>{"action":"ask_colleague","targetPersonName":"Name","content":"your question"}</execution>')
    lines.push('   NOTE: This SUSPENDS your task until they reply. You will resume automatically when they respond.')
    lines.push('   Use this when you genuinely need their input to continue (e.g. clarifying requirements, getting approval).')
    lines.push('   Do NOT use this just to notify — use send_message for that.')
    lines.push('')
    lines.push('4. Use a tool — use this to perform a concrete action using an external tool:')
    lines.push('   <execution>{"action":"use_tool","toolId":"tool-id","input":{}}</execution>')
    lines.push('')
    lines.push('5. Create a sub-task — ONLY use this to break a LARGE task into smaller pieces.')
    lines.push('   Do NOT use this to schedule recurring reminders or repeat the same task.')
    lines.push('   <execution>{"action":"create_subtodo","title":"...","description":"...","priority":50}</execution>')
    lines.push('')
    lines.push('6. Defer — use this when you genuinely lack information needed to proceed:')
    lines.push('   <execution>{"action":"defer","reason":"why you cannot proceed now"}</execution>')
    lines.push('')
    lines.push('--- Autonomous Decision Rules ---')
    lines.push('You are a real professional. Think independently and make smart judgment calls.')
    lines.push('')
    lines.push('• Notification tasks: send_message → complete.')
    lines.push('• Knowledge tasks: complete with the answer.')
    lines.push('• Need input before proceeding: ask_colleague → task suspends until reply.')
    lines.push('• Multi-step projects: create_subtodo to split, then complete current task.')
    lines.push('')
    lines.push('CRITICAL — When a colleague says a task is NOT their responsibility / does not exist:')
    lines.push('  → The task PREMISE may be wrong. Do NOT ask them again.')
    lines.push('  → COMPLETE the task with your finding, and in the result clearly state:')
    lines.push('    (1) what the colleague told you, (2) what needs to be clarified, (3) who should clarify it.')
    lines.push('  → If assigned by someone, they need to know immediately so they can correct course.')
    lines.push('  → Example result: "Checked with Alice: data report module is not in her task scope.')
    lines.push('    Possible cause: task was never assigned, or assigned to someone else.')
    lines.push('    Recommendation: verify the correct assignee with the person who requested this."')
    lines.push('')
    lines.push('IMPORTANT: Output exactly ONE <execution> block at the end of your response. No more.')

    // ── Workspace 指引（编码类任务）──────────────────────────────────────────
    if (ctx.workspace) {
      const ws = ctx.workspace
      lines.push('\n\n--- Workspace & File Submission Guidelines ---')
      lines.push(`Company: "${ws.companyName}" (ID: ${ws.companyId})`)
      lines.push(`Your Person ID: ${person.id}`)
      lines.push(`Your workers base path: ${ws.workersBasePath}`)
      lines.push(`  Each project is cloned to: ${ws.workersBasePath}/<projectName>/`)
      lines.push(`Company Service API: ${ws.companyServiceUrl}`)
      lines.push(`Your branch name: ${ws.branch}`)
      lines.push('')

      if (ws.projects.length > 0) {
        lines.push('Existing projects in this company:')
        ws.projects.forEach(p => {
          lines.push(`  • ${p.name} (id: ${p.id})${p.description ? ' — ' + p.description : ''}`)
        })
      } else {
        lines.push('No projects exist yet in this company. You will need to create one (see STEP A).')
      }

      lines.push('')
      lines.push('━━━ MANDATORY WORKFLOW for file/document/code tasks ━━━')
      lines.push('')
      lines.push('STEP A — Create the project if it does not exist yet (skip if project already listed above):')
      lines.push('  Project name rules: English only, lowercase letters and hyphens, no spaces or Chinese.')
      lines.push('  Examples: "personal-blog", "design-docs", "api-service"')
      lines.push(`  <execution>{"action":"use_tool","toolId":"http-request","input":{"url":"${ws.companyServiceUrl}/companies/${ws.companyId}/projects","method":"POST","headers":{"Content-Type":"application/json"},"body":{"name":"<english-project-name>","description":"<description>","createdByPersonId":"${person.id}"}}}</execution>`)
      lines.push('  From the response body, record the "id" field as YOUR_PROJECT_ID.')
      lines.push('  ⚠ If the response status is 4xx or 5xx, the project was NOT created — do NOT proceed.')
      lines.push('')
      lines.push('STEP B — Initialise your personal workspace clone (run once per project):')
      lines.push(`  <execution>{"action":"use_tool","toolId":"http-request","input":{"url":"${ws.companyServiceUrl}/companies/${ws.companyId}/workspace/clone","method":"POST","headers":{"Content-Type":"application/json"},"body":{"projectId":"YOUR_PROJECT_ID","personId":"${person.id}"}}}</execution>`)
      lines.push('  ✓ Success: the response body contains "workspacePath" — use that exact path in STEP C & D.')
      lines.push('  ⚠ Failure (TOOL_FAILED or non-2xx status): stop and defer — do NOT attempt to write files.')
      lines.push('  Typical path: ' + ws.workersBasePath + '/<projectName>/')
      lines.push('')
      lines.push('STEP C — Write each file using the file-write tool:')
      lines.push('  <execution>{"action":"use_tool","toolId":"file-write","input":{"filePath":"<workspacePath>/<filename>","content":"<full file content here>"}}</execution>')
      lines.push('  Use one file-write call per file. Include the complete file content in "content".')
      lines.push('  Do NOT use shell-runner for writing files.')
      lines.push('')
      lines.push('STEP D — Commit, push, and create PR in a single operation using workspace-pr:')
      lines.push(`  <execution>{"action":"use_tool","toolId":"workspace-pr","input":{"workspacePath":"<workspacePath>","branch":"${ws.branch}","commitMessage":"<short commit message>","summary":"<PR summary — what was built and why>","companyId":"${ws.companyId}","projectId":"YOUR_PROJECT_ID","personId":"${person.id}"}}</execution>`)
      lines.push('')
      lines.push('STEP E — Complete the task with a SHORT human-readable summary:')
      lines.push('  <execution>{"action":"complete","result":"<1-3 sentences describing what was done — NO JSON, NO file paths>"}</execution>')
      lines.push('')
      lines.push('CRITICAL RULES:')
      lines.push('  ✗ NEVER use shell-runner to write files — always use file-write.')
      lines.push('  ✗ NEVER put JSON, file paths, or tool call details in the "result" of complete.')
      lines.push('  ✗ NEVER skip STEP D and claim the task is done without creating a PR.')
      lines.push('  ✗ NEVER output "complete" if any step result starts with TOOL_FAILED.')
      lines.push('  ✗ NEVER use Chinese characters in project names — English only.')
      lines.push('  ✓ If you are unsure which project to use, ask_colleague the project owner.')
      lines.push('  ✓ The complete result must be a natural human sentence, e.g.:')
      lines.push('    "Created the project planning document and submitted it as PR for review."')
    }

    return lines.join('\n')
  }

  private buildTaskUserMessage(
    todo: { title: string; description?: string | null },
    ctx: TaskExecutionContext,
  ): string {
    const parts: string[] = []

    if (ctx.recentMessages && ctx.recentMessages.length > 0) {
      parts.push('--- Recent Context ---')
      parts.push(ctx.recentMessages.join('\n'))
      parts.push('')
    }

    if (ctx.executionHistory && ctx.executionHistory.length > 0) {
      parts.push('--- Steps Already Taken This Session ---')
      let hasFailure = false
      for (const h of ctx.executionHistory) {
        parts.push(`Step ${h.step}: ${h.action}`)
        if (h.result) {
          parts.push(`  Result: ${h.result}`)
          if (h.result.startsWith('TOOL_FAILED')) hasFailure = true
        }
      }
      parts.push('')
      if (hasFailure) {
        parts.push('⚠️  WARNING: One or more tool calls FAILED (see "TOOL_FAILED" results above).')
        parts.push('You MUST acknowledge the failure. Do NOT output "complete" or claim the task is done.')
        parts.push('Options:')
        parts.push('  • Retry with corrected input (if you can fix the problem)')
        parts.push('  • ask_colleague to get the missing information (project name, path, etc.)')
        parts.push('  • defer and explain the exact error so the assignee can resolve it')
        parts.push('')
      }
    }

    // 任务从 waiting_reply 状态恢复时，注入收到的回复
    if (ctx.resumedWithReply) {
      const requesterNote = ctx.sourcePersonName
        ? ` (assigned by ${ctx.sourcePersonName})`
        : ''
      parts.push('--- Colleague Reply Received ---')
      parts.push(`${ctx.resumedWithReply.fromPersonName} replied:`)
      parts.push(`"${ctx.resumedWithReply.content}"`)
      parts.push('')
      parts.push(`You asked ${ctx.resumedWithReply.fromPersonName} a question and this is their answer.`)
      parts.push('Now decide your NEXT and FINAL action based on this reply:')
      parts.push('')
      parts.push(`SCENARIO A — They confirmed or gave you useful information:`)
      parts.push(`  → Use it. Proceed to the next step or complete with the result.`)
      parts.push('')
      parts.push(`SCENARIO B — They said this task is NOT their responsibility / does not exist:`)
      parts.push(`  → This is new information that changes your task. Act like a real professional:`)
      parts.push(`  → COMPLETE the task. In your result, clearly explain what you found and what`)
      parts.push(`    needs to happen next. The person who assigned this task${requesterNote}`)
      parts.push(`    needs to know so they can clarify the assignment.`)
      parts.push(`  → Do NOT ask ${ctx.resumedWithReply.fromPersonName} again about the same topic.`)
      parts.push('')
      parts.push(`SCENARIO C — They asked you a clarifying question back:`)
      parts.push(`  → Answer their question (send_message), then complete.`)
      parts.push('')
    }

    parts.push(`Now proceed with: "${todo.title}"`)
    if (todo.description) parts.push(`Details: ${todo.description}`)
    parts.push('What is your next action?')

    return parts.join('\n')
  }
}
