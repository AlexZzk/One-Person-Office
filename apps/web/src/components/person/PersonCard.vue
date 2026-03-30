<template>
  <div class="person-card" @click="$emit('click', person)">
    <div class="card-header">
      <PersonAvatar :name="person.identity.name" :type="person.cognitiveType" size="lg" />
      <div class="header-meta">
        <div class="person-name">{{ person.identity.name }}</div>
        <div class="person-role">{{ person.identity.role }}</div>
      </div>
      <el-tag :type="statusTagType" size="small" class="status-tag">
        {{ statusLabel }}
      </el-tag>
    </div>

    <!-- SOUL preview -->
    <div v-if="person.soul.personality.length" class="personality-tags">
      <el-tag
        v-for="trait in person.soul.personality.slice(0, 3)"
        :key="trait"
        size="small"
        class="trait-tag"
      >{{ trait }}</el-tag>
      <span v-if="person.soul.personality.length > 3" class="more-traits">
        +{{ person.soul.personality.length - 3 }}
      </span>
    </div>

    <!-- Footer -->
    <div class="card-footer">
      <div class="footer-left">
        <el-tag :color="typeColor" class="type-tag" size="small">
          {{ cogTypeLabel(person.cognitiveType) }}
        </el-tag>
        <span v-if="person.cognition" class="cognition-hint">
          {{ person.cognition.mode === 'LLM'
              ? `${person.cognition.llm?.provider ?? ''} / ${person.cognition.llm?.model ?? ''}`
              : 'RULE' }}
        </span>
      </div>
      <div class="footer-right">
        <el-icon class="action-icon" title="发起对话" @click.stop="$emit('chat', person)">
          <ChatDotRound />
        </el-icon>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { ChatDotRound } from '@element-plus/icons-vue'
import PersonAvatar from './PersonAvatar.vue'
import { cogTypeLabel } from '@/utils/misc'
import type { PersonDTO } from '@claw/shared'

const props = defineProps<{ person: PersonDTO }>()
defineEmits<{
  click: [person: PersonDTO]
  chat:  [person: PersonDTO]
}>()

const statusTagType = computed(() =>
  ({ ACTIVE: 'success', INACTIVE: 'info', PENDING_ACTIVATION: 'warning' } as const)[props.person.status] ?? 'info'
)
const statusLabel = computed(() =>
  ({ ACTIVE: '活跃', INACTIVE: '停用', PENDING_ACTIVATION: '待激活' })[props.person.status] ?? props.person.status
)

const typeColor = computed(() => {
  return { AI: '#5E6AD2', HUMAN: '#0EA5E9', ROBOT: '#8B5CF6' }[props.person.cognitiveType] ?? '#6B7280'
})
</script>

<style scoped>
.person-card {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-5);
  cursor: pointer;
  transition: box-shadow var(--transition-fast), transform var(--transition-fast), border-color var(--transition-fast);
}

.person-card:hover {
  box-shadow: var(--shadow-md);
  transform: translateY(-1px);
  border-color: var(--color-primary);
}

.card-header {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  margin-bottom: var(--space-4);
}

.header-meta {
  flex: 1;
  min-width: 0;
}

.person-name {
  font-size: 15px;
  font-weight: 600;
  color: var(--color-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.person-role {
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status-tag {
  flex-shrink: 0;
}

.personality-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: var(--space-4);
  min-height: 22px;
}

.trait-tag {
  background: var(--color-border-light) !important;
  color: var(--color-text-secondary) !important;
  border-color: transparent !important;
  font-size: 11px;
}

.more-traits {
  font-size: 11px;
  color: var(--color-text-tertiary);
  align-self: center;
}

.card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.footer-left {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.type-tag {
  color: white !important;
  border: none !important;
  font-size: 11px;
  font-weight: 600;
  flex-shrink: 0;
}

.cognition-hint {
  font-size: 11px;
  color: var(--color-text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.footer-right {
  display: flex;
  gap: var(--space-2);
}

.action-icon {
  font-size: 18px;
  color: var(--color-text-tertiary);
  cursor: pointer;
  padding: var(--space-1);
  border-radius: var(--radius-sm);
  transition: color var(--transition-fast), background var(--transition-fast);
}
.action-icon:hover {
  color: var(--color-primary);
  background: var(--color-primary-bg);
}
</style>
