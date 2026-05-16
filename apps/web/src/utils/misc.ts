/** 生成 UUID（用于临时消息 ID 和 sessionId） */
export function randomUUID(): string {
  return crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

/** 格式化时间 */
export function formatTime(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
}

/** 截断文字 */
export function truncate(str: string, len = 60): string {
  return str.length > len ? str.slice(0, len) + '…' : str
}

/** CognitiveType 标签文字 (ROBOT 已下架, 仅兼容旧数据回显) */
export function cogTypeLabel(type: string): string {
  return { AI: 'AI', HUMAN: '人类', ROBOT: '机器人(已停用)' }[type] ?? type
}

/**
 * 群聊显示名: 协作群 (chat.name 以 '_coord:<parentTodoId>|<父任务标题>' 编码)
 * 转成用户友好的 "协作: <父任务标题>". 其他群聊名原样返回.
 */
export function displayChatName(rawName: string | null | undefined, fallback = '群聊'): string {
  if (!rawName) return fallback
  if (rawName.startsWith('_coord:')) {
    const pipeIdx = rawName.indexOf('|')
    const title = pipeIdx >= 0 ? rawName.slice(pipeIdx + 1) : '协作任务'
    return `协作: ${title}`
  }
  return rawName
}
