<template>
  <div class="person-avatar" :class="[`size-${size}`, `type-${type.toLowerCase()}`]" :title="name">
    <span class="avatar-initials">{{ initials }}</span>
    <span class="avatar-type-dot" :title="typeLabel" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { cogTypeLabel } from '@/utils/misc'

const props = withDefaults(defineProps<{
  name: string
  type: string   // CognitiveType
  size?: 'sm' | 'md' | 'lg' | 'xl'
}>(), { size: 'md' })

const initials = computed(() =>
  props.name
    .split(/\s+/)
    .map(w => w[0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase() || '?'
)

const typeLabel = computed(() => cogTypeLabel(props.type))
</script>

<style scoped>
.person-avatar {
  position: relative;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 600;
  flex-shrink: 0;
  user-select: none;
}

/* Sizes */
.size-sm  { width: 28px; height: 28px; font-size: 11px; }
.size-md  { width: 36px; height: 36px; font-size: 13px; }
.size-lg  { width: 48px; height: 48px; font-size: 16px; }
.size-xl  { width: 64px; height: 64px; font-size: 22px; }

/* Type colors */
.type-ai    { background: var(--color-type-ai-bg);    color: var(--color-type-ai); }
.type-human { background: var(--color-type-human-bg); color: var(--color-type-human); }
.type-robot { background: var(--color-type-robot-bg); color: var(--color-type-robot); }

.avatar-initials {
  line-height: 1;
}

/* Status dot */
.avatar-type-dot {
  position: absolute;
  bottom: 1px;
  right: 1px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  border: 2px solid var(--color-bg-surface);
}
.type-ai    .avatar-type-dot { background: var(--color-type-ai); }
.type-human .avatar-type-dot { background: var(--color-type-human); }
.type-robot .avatar-type-dot { background: var(--color-type-robot); }

.size-sm .avatar-type-dot { width: 6px; height: 6px; }
.size-xl .avatar-type-dot { width: 12px; height: 12px; }
</style>
