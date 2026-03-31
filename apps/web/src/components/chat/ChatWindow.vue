<template>
  <div class="chat-window">
    <!-- Messages area -->
    <div ref="scrollEl" class="messages-area" @scroll.passive="onScroll">

      <!-- Load more trigger -->
      <div class="load-more-wrap">
        <el-button
          v-if="chatStore.hasMore()"
          text
          size="small"
          :loading="chatStore.loadingMore"
          class="load-more-btn"
          @click="handleLoadMore"
        >
          <template v-if="!chatStore.loadingMore">↑ 加载更早的消息</template>
          <template v-else>加载中…</template>
        </el-button>
        <div v-else-if="chatStore.totalMessages > 0" class="history-start">
          — 会话开始 —
        </div>
      </div>

      <!-- Empty state -->
      <div v-if="!chatStore.messages.length" class="empty-state">
        <PersonAvatar :name="personName" :type="personCognitiveType" size="xl" />
        <div class="empty-name">{{ personName }}</div>
        <div class="empty-hint">发送消息开始对话</div>
      </div>

      <!-- Message list -->
      <template v-else>
        <div
          v-for="msg in chatStore.messages"
          :key="msg.id"
          class="message-row"
          :class="`role-${msg.role}`"
        >
          <!-- System message -->
          <div v-if="msg.role === 'system'" class="system-msg">
            <el-icon><Check /></el-icon>
            {{ msg.content }}
          </div>

          <!-- User / Assistant bubbles -->
          <template v-else>
            <PersonAvatar
              v-if="msg.role === 'assistant'"
              :name="personName"
              :type="personCognitiveType"
              size="sm"
              class="bubble-avatar"
            />

            <div class="bubble-wrap">
              <div v-if="msg.role === 'user' && msg.intent && msg.intent !== 'CHAT'" class="intent-badge">
                <el-tag size="small" :type="intentTagType(msg.intent)">{{ intentLabel(msg.intent) }}</el-tag>
              </div>

              <div class="bubble" :class="{ error: msg.status === 'error', sending: msg.status === 'sending' }">
                <span v-if="msg.status === 'sending'" class="typing-dots">
                  <span /><span /><span />
                </span>
                <template v-else>{{ msg.content }}</template>
              </div>

              <div class="bubble-meta">
                <span>{{ formatTime(msg.timestamp) }}</span>
                <span v-if="msg.todoItemId" class="todo-ref">
                  <el-icon><DocumentChecked /></el-icon>
                  #{{ msg.todoItemId.slice(-6) }}
                </span>
                <span v-if="msg.status === 'error'" class="error-hint">发送失败</span>
              </div>
            </div>

            <div v-if="msg.role === 'user'" style="width: 28px; flex-shrink: 0" />
          </template>
        </div>

        <!-- AI thinking indicator -->
        <div v-if="chatStore.sending" class="message-row role-assistant">
          <PersonAvatar :name="personName" :type="personCognitiveType" size="sm" class="bubble-avatar" />
          <div class="bubble-wrap">
            <div class="bubble">
              <span class="typing-dots"><span /><span /><span /></span>
            </div>
          </div>
        </div>
      </template>
    </div>

    <!-- Input area -->
    <div class="input-area">
      <!-- Intent selector -->
      <div class="intent-selector">
        <button
          v-for="item in intentOptions"
          :key="item.value"
          class="intent-btn"
          :class="{ active: selectedIntent === item.value }"
          @click="selectedIntent = item.value"
          type="button"
        >{{ item.label }}</button>
      </div>

      <!-- COMMAND extra fields -->
      <transition name="slide-down">
        <div v-if="isCommandIntent" class="command-fields">
          <el-input
            v-model="taskTitle"
            placeholder="任务标题（选填，默认用消息内容）"
            size="small"
            class="cmd-input"
          />
          <el-input-number
            v-model="taskPriority"
            :min="0" :max="100"
            size="small"
            placeholder="优先级 0-100"
            class="cmd-priority"
          />
        </div>
      </transition>

      <!-- Main input -->
      <div class="input-row">
        <el-input
          v-model="inputText"
          type="textarea"
          :rows="2"
          :placeholder="inputPlaceholder"
          resize="none"
          @keydown.enter.exact.prevent="handleSend"
          @keydown.enter.shift.exact="() => {}"
          class="message-input"
        />
        <button
          class="send-btn"
          :disabled="!inputText.trim() || chatStore.sending"
          @click="handleSend"
          type="button"
        >
          <el-icon v-if="!chatStore.sending"><Promotion /></el-icon>
          <el-icon v-else><Loading /></el-icon>
        </button>
      </div>

      <div class="input-hint">Enter 发送 · Shift+Enter 换行</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, nextTick, watch } from 'vue'
import { Check, DocumentChecked, Promotion, Loading } from '@element-plus/icons-vue'
import PersonAvatar from '@/components/person/PersonAvatar.vue'
import { useChatStore } from '@/stores/chat'
import { useConversationsStore } from '@/stores/conversations'
import { formatTime } from '@/utils/misc'
import type { MessageIntent } from '@claw/shared'

const props = defineProps<{
  personId: string
  personName: string
  personCognitiveType: string
  sessionId: string
}>()

const emit = defineEmits<{
  sessionStarted: [personId: string, sessionId: string]
}>()

const chatStore  = useChatStore()
const convsStore = useConversationsStore()
const scrollEl   = ref<HTMLElement>()

const inputText    = ref('')
const taskTitle    = ref('')
const taskPriority = ref(50)
const selectedIntent = ref<MessageIntent>('CHAT')
const isFirstMessage = ref(false)

const intentOptions: { value: MessageIntent; label: string }[] = [
  { value: 'CHAT',       label: '💬 对话' },
  { value: 'COMMAND',    label: '⚡ 指令' },
  { value: 'DELEGATION', label: '📋 委派' },
  { value: 'NOTIFY',     label: '🔔 通知' },
]

const isCommandIntent = computed(() =>
  selectedIntent.value === 'COMMAND' || selectedIntent.value === 'DELEGATION',
)

const inputPlaceholder = computed(() => ({
  CHAT:            `和 ${props.personName} 对话… (Enter 发送)`,
  COMMAND:         '输入指令内容…',
  DELEGATION:      '输入委派任务内容…',
  NOTIFY:          '输入通知内容…',
  RESULT_REPORT:   '输入结果汇报…',
  OPINION_REQUEST: '征求意见…',
  FEEDBACK:        '输入反馈…',
  SYSTEM_NOTICE:   '系统通知…',
})[selectedIntent.value] ?? '输入消息…')

function intentLabel(intent: string) {
  return ({ COMMAND: '指令', DELEGATION: '委派', NOTIFY: '通知', RESULT_REPORT: '汇报' } as Record<string, string>)[intent] ?? intent
}
function intentTagType(intent: string) {
  return ({ COMMAND: 'danger', DELEGATION: 'warning', NOTIFY: 'info' } as Record<string, string>)[intent] ?? 'info'
}

async function handleSend() {
  const text = inputText.value.trim()
  if (!text || chatStore.sending) return
  inputText.value = ''

  const wasFirst = isFirstMessage.value
  const result = await chatStore.send(text, selectedIntent.value, isCommandIntent.value ? {
    taskTitle: taskTitle.value || undefined,
    priority: taskPriority.value,
  } : undefined)

  if (isCommandIntent.value) taskTitle.value = ''

  if (result && wasFirst) {
    emit('sessionStarted', props.personId, props.sessionId)
  }

  // Update sidebar preview
  const lastMsg = chatStore.messages[chatStore.messages.length - 1]
  if (lastMsg) {
    convsStore.updateLastMessage(props.personId, props.sessionId, {
      content: lastMsg.content,
      role: lastMsg.role,
      createdAt: lastMsg.timestamp,
    })
  }
}

// Load more: preserve scroll position
async function handleLoadMore() {
  const el = scrollEl.value
  if (!el) return
  const prevScrollHeight = el.scrollHeight
  await chatStore.loadMore()
  await nextTick()
  el.scrollTop = el.scrollHeight - prevScrollHeight
}

// Auto-scroll to bottom on new messages
watch(
  () => chatStore.messages.length,
  async (newLen, oldLen) => {
    if (newLen <= oldLen) return
    const last = chatStore.messages[newLen - 1]
    // Only auto-scroll for new outgoing/incoming messages, not load-more prepend
    if (last && (last.status === 'sending' || last.role === 'assistant')) {
      await nextTick()
      scrollEl.value?.scrollTo({ top: scrollEl.value.scrollHeight, behavior: 'smooth' })
    }
  },
)

// Scroll-to-top detection for load more (optional UX enhancement)
function onScroll() {
  // intentionally left empty — load more is button-triggered
}

// React to sessionId changes (session switch or new session)
watch(
  () => [props.personId, props.sessionId],
  async ([pId, sId]) => {
    // If this is a fresh session with no history, just init
    const existing = convsStore.list.find(
      (c) => c.personId === pId && c.sessionId === sId,
    )
    if (!existing || existing.messageCount === 0) {
      chatStore.initSession(pId as string, sId as string)
      isFirstMessage.value = true
    } else {
      isFirstMessage.value = false
      await chatStore.loadLatest(pId as string, sId as string)
      await nextTick()
      if (scrollEl.value) {
        scrollEl.value.scrollTop = scrollEl.value.scrollHeight
      }
    }
  },
  { immediate: true },
)
</script>

<style scoped>
.chat-window {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--color-bg-base);
  overflow: hidden;
}

/* Messages */
.messages-area {
  flex: 1;
  overflow-y: auto;
  padding: var(--space-4) var(--space-8);
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}

/* Load more */
.load-more-wrap {
  display: flex;
  justify-content: center;
  padding: var(--space-2) 0 var(--space-4);
  min-height: 32px;
}
.load-more-btn {
  font-size: 12px;
  color: var(--color-primary);
}
.history-start {
  font-size: 11px;
  color: var(--color-text-tertiary);
  text-align: center;
  padding: var(--space-2) 0;
}

/* Empty state */
.empty-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  color: var(--color-text-secondary);
  padding: var(--space-12) 0;
}
.empty-name { font-size: 18px; font-weight: 600; color: var(--color-text-primary); }
.empty-hint { font-size: 12px; color: var(--color-text-tertiary); margin-top: var(--space-2); }

/* Row layout */
.message-row { display: flex; align-items: flex-end; gap: var(--space-3); }
.message-row.role-user { flex-direction: row-reverse; }
.bubble-avatar { flex-shrink: 0; margin-bottom: 4px; }

.bubble-wrap {
  max-width: 70%;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.role-user .bubble-wrap { align-items: flex-end; }

.intent-badge { margin-bottom: 2px; }

.bubble {
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-lg);
  font-size: 14px;
  line-height: 1.6;
  word-break: break-word;
  white-space: pre-wrap;
}
.role-user .bubble {
  background: var(--color-primary);
  color: white;
  border-bottom-right-radius: var(--radius-sm);
}
.role-assistant .bubble {
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  border: 1px solid var(--color-border);
  border-bottom-left-radius: var(--radius-sm);
}
.bubble.error { border-color: var(--color-danger); opacity: 0.75; }
.bubble.sending { opacity: 0.7; }

.bubble-meta {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: 11px;
  color: var(--color-text-tertiary);
  padding: 0 var(--space-1);
}
.todo-ref {
  display: flex; align-items: center; gap: 3px;
  color: var(--color-success);
}
.error-hint { color: var(--color-danger); }

/* System message */
.system-msg {
  width: 100%;
  text-align: center;
  font-size: 12px;
  color: var(--color-success);
  background: rgba(34, 197, 94, .08);
  border-radius: var(--radius-full);
  padding: var(--space-1) var(--space-4);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-1);
}

/* Typing dots */
.typing-dots {
  display: inline-flex; gap: 4px; align-items: center; height: 20px;
}
.typing-dots span {
  width: 6px; height: 6px; background: currentColor;
  border-radius: 50%; animation: bounce 1.2s infinite; opacity: 0.5;
}
.typing-dots span:nth-child(2) { animation-delay: .2s; }
.typing-dots span:nth-child(3) { animation-delay: .4s; }
@keyframes bounce {
  0%, 80%, 100% { transform: scale(0.8); opacity: 0.4; }
  40%           { transform: scale(1.1); opacity: 1; }
}

/* Input area */
.input-area {
  border-top: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  padding: var(--space-3) var(--space-5);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  flex-shrink: 0;
}

.intent-selector { display: flex; gap: var(--space-2); flex-wrap: wrap; }
.intent-btn {
  padding: 4px 10px;
  border-radius: var(--radius-full);
  border: 1px solid var(--color-border);
  background: transparent;
  font-size: 12px;
  color: var(--color-text-secondary);
  cursor: pointer;
  transition: all var(--transition-fast);
  white-space: nowrap;
}
.intent-btn:hover { border-color: var(--color-primary); color: var(--color-primary); }
.intent-btn.active {
  background: var(--color-primary-bg);
  border-color: var(--color-primary);
  color: var(--color-primary);
  font-weight: 500;
}

.command-fields { display: flex; gap: var(--space-2); }
.cmd-input { flex: 1; }
.cmd-priority { width: 120px; flex-shrink: 0; }

.input-row { display: flex; gap: var(--space-3); align-items: flex-end; }
.message-input { flex: 1; }
:deep(.message-input .el-textarea__inner) {
  border-radius: var(--radius-md);
  resize: none;
  font-family: var(--font-sans);
  font-size: 14px;
}

.send-btn {
  width: 44px; height: 44px;
  border-radius: var(--radius-md);
  background: var(--color-primary);
  color: white;
  border: none;
  cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  font-size: 18px;
  flex-shrink: 0;
  transition: background var(--transition-fast), opacity var(--transition-fast);
  align-self: flex-end;
}
.send-btn:hover:not(:disabled) { background: var(--color-primary-dark); }
.send-btn:disabled { opacity: 0.4; cursor: not-allowed; }

.input-hint { font-size: 11px; color: var(--color-text-tertiary); text-align: right; }

/* Command fields animation */
.slide-down-enter-active, .slide-down-leave-active {
  transition: all var(--transition-fast); overflow: hidden;
}
.slide-down-enter-from, .slide-down-leave-to { opacity: 0; max-height: 0; }
.slide-down-enter-to, .slide-down-leave-from { max-height: 60px; }
</style>
