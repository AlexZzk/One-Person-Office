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
    todo: { title: string; description?: string | null; sourceType: string; priority: number },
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
      toolDescriptions.forEach(d => lines.push(`• ${d}`))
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
      for (const h of ctx.executionHistory) {
        parts.push(`Step ${h.step}: ${h.action}`)
        if (h.result) parts.push(`  Result: ${h.result}`)
      }
      parts.push('')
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
