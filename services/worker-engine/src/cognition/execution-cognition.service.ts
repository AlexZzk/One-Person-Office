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
import { createLLMProvider } from '@claw/shared'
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
      timeoutMs: cog.llmTimeoutMs ?? undefined,
      maxTokens: cog.llmMaxTokens ?? undefined,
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
    lines.push('1. Complete the task — use this ONLY when the actual work is DONE or you have a real answer:')
    lines.push('   <execution>{"action":"complete","result":"what was actually accomplished"}</execution>')
    lines.push('   ✓ Valid: you fetched data, wrote a file, sent a report, answered a knowledge question.')
    lines.push('   ✗ FORBIDDEN — do NOT use complete if you only:')
    lines.push('     • "noted it down" or "recorded it as a todo"')
    lines.push('     • "plan to handle it later" or "will work on it"')
    lines.push('     • described what you WOULD do, without actually doing it')
    lines.push('     • simulated or pretended to use a tool')
    lines.push('   If you cannot actually do the work → use defer (option 6), not complete.')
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
    lines.push('5. Create a sub-task — ONLY use this to break a genuinely LARGE task into smaller, immediately executable pieces.')
    lines.push('   ✗ FORBIDDEN — do NOT use create_subtodo to:')
    lines.push('     • "record that you will handle it" or "note it for later"')
    lines.push('     • defer work you cannot do right now')
    lines.push('     • split off the entire task unchanged onto yourself')
    lines.push('   If you cannot do the work now → use defer (option 6) instead.')
    lines.push('   <execution>{"action":"create_subtodo","title":"...","description":"...","priority":50}</execution>')
    lines.push('')
    lines.push('6. Defer — use this when you CANNOT complete the task right now, for any reason:')
    lines.push('   • Missing required tool (e.g. no shell-runner, no http-request configured)')
    lines.push('   • Missing required information that no one has provided')
    lines.push('   • A tool call failed and you cannot recover')
    lines.push('   • The task is outside your capability entirely')
    lines.push('   <execution>{"action":"defer","reason":"specific explanation of what is missing or what failed"}</execution>')
    lines.push('   IMPORTANT: When you defer, the person who assigned this task will be notified with your reason.')
    lines.push('   Be honest and specific — explain exactly what capability or information is missing.')
    lines.push('   This is the ONLY honest action when you cannot actually complete the work.')
    lines.push('')
    lines.push('--- Autonomous Decision Rules ---')
    lines.push('You are a real professional. Think independently and make smart judgment calls.')
    lines.push('')
    lines.push('• Notification tasks: send_message → complete.')
    lines.push('• Knowledge tasks: complete with the actual answer.')
    lines.push('• Need input before proceeding: ask_colleague → task suspends until reply.')
    lines.push('• Multi-step projects: create_subtodo to split into concrete pieces, then complete current task.')
    lines.push('• Cannot do the work (missing tool / missing info / tool failed): defer with honest reason.')
    lines.push('  → The assignee will be notified. Do NOT pretend to complete work you have not done.')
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
        lines.push('Registered projects in this company (for reference):')
        ws.projects.forEach(p => {
          lines.push(`  • ${p.name} (id: ${p.id})${p.description ? ' — ' + p.description : ''}`)
        })
      } else {
        lines.push('No registered projects exist yet in this company — this is fine.')
        lines.push('You can still create a local workspace folder for any project name (see STEP 2 below).')
      }

      lines.push('')
      lines.push('━━━ WORKFLOW A — Read / Analyze existing project code or documents ━━━')
      lines.push('Use this workflow when your task is to READ, REVIEW, SUMMARIZE, or ANALYZE an existing project.')
      lines.push('')
      lines.push('STEP A1 — Find the project ID:')
      lines.push('  Look at the "Registered projects" list above. Find the project by name and note its id.')
      lines.push('  • If the project is listed → proceed to STEP A2 with that id.')
      lines.push('  • If NOT listed → use ask_colleague to confirm the exact project name.')
      lines.push('')
      lines.push('STEP A2 — Fetch the project documents from the company API:')
      lines.push(`  <execution>{"action":"use_tool","toolId":"http-request","input":{"url":"${ws.companyServiceUrl}/companies/${ws.companyId}/projects/PROJECT_ID_HERE/documents","method":"GET"}}</execution>`)
      lines.push('  Replace PROJECT_ID_HERE with the actual project id from STEP A1.')
      lines.push('  ✓ Success: response is a JSON array of documents, each with "title", "content", "contentType".')
      lines.push('  ⚠ TOOL_FAILED: defer with the error message.')
      lines.push('')
      lines.push('STEP A3 — Analyze the content and complete:')
      lines.push('  Read all document contents returned in STEP A2.')
      lines.push('  Then produce your analysis / summary and output complete:')
      lines.push('  <execution>{"action":"complete","result":"<your analysis or summary here>"}</execution>')
      lines.push('  The result should be a clear, natural-language response — NOT raw JSON or file paths.')
      lines.push('')
      lines.push('CRITICAL RULES for READ tasks:')
      lines.push('  ✗ Do NOT call ensure-local for read-only tasks — it is only needed when writing files.')
      lines.push('  ✗ Do NOT use shell-runner just to read files — use the HTTP API above instead.')
      lines.push('  ✗ NEVER output "complete" if STEP A2 result starts with TOOL_FAILED.')
      lines.push('  ✓ You do NOT need to clone or copy the project locally to read its documents.')
      lines.push('')
      lines.push('━━━ WORKFLOW B — Create / Write files into a project ━━━')
      lines.push('Use this workflow when your task is to CREATE, WRITE, or UPDATE files in a project.')
      lines.push('')
      lines.push('STEP B1 — Determine the project name:')
      lines.push('  Read the task description to identify the project name.')
      lines.push('  Use a short, clear name without spaces (e.g. "personal-blog", "api-docs").')
      lines.push('  • If the project name is obvious from the task → proceed to STEP B2.')
      lines.push('  • If genuinely unclear → use ask_colleague to confirm with the requester.')
      lines.push('')
      lines.push('STEP B2 — Ensure your local workspace folder exists (run once per project):')
      lines.push(`  <execution>{"action":"use_tool","toolId":"http-request","input":{"url":"${ws.companyServiceUrl}/companies/${ws.companyId}/workspace/ensure-local","method":"POST","headers":{"Content-Type":"application/json"},"body":{"projectName":"PROJECT_NAME_HERE","personId":"${person.id}"}}}</execution>`)
      lines.push('  ✓ Success: response body contains "workspacePath" — use that exact path in STEP B3.')
      lines.push('  ⚠ TOOL_FAILED: defer with the error message — do NOT attempt to write files.')
      lines.push('  Typical resulting path: ' + ws.workersBasePath + '/<projectName>/')
      lines.push('')
      lines.push('STEP B3 — Write each file to your local workspace using the file-write tool:')
      lines.push('  <execution>{"action":"use_tool","toolId":"file-write","input":{"filePath":"<workspacePath>/<filename>","content":"<full file content here>"}}</execution>')
      lines.push('  • One file-write call per file. Include the COMPLETE file content.')
      lines.push('  • Do NOT use shell-runner to write files — always use file-write instead.')
      lines.push('  • Do NOT abbreviate content with "..." placeholders.')
      lines.push('  • Check for TOOL_FAILED after each write. If one fails, defer immediately.')
      lines.push('')
      lines.push('STEP B4 — Complete with a SHORT human-readable summary:')
      lines.push('  <execution>{"action":"complete","result":"<1-3 sentences describing what was written>"}</execution>')
      lines.push('  The result must be a natural sentence, NOT JSON or file paths.')
      lines.push('  Example: "Created the personal-blog project plan with README and architecture doc."')
      lines.push('')
      lines.push('CRITICAL RULES for WRITE tasks:')
      lines.push('  ✗ NEVER skip STEP B2 — always call ensure-local first to get the workspacePath.')
      lines.push('  ✗ NEVER use shell-runner to write files — always use file-write.')
      lines.push('  ✗ NEVER output "complete" if any STEP result starts with TOOL_FAILED.')
      lines.push('  ✓ The project name can be new — you do NOT need admin approval to create a local folder.')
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
