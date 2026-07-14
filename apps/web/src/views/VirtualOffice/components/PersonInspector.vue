<template>
  <el-drawer append-to-body
    :model-value="visible"
    @update:model-value="$emit('update:visible', $event)"
    direction="rtl"
    size="380px"
    :with-header="false"
  >
    <div v-if="member" class="inspector">
      <div class="inspector-head">
        <div class="inspector-avatar">
          <img :src="apiUrl(member.appearance.bodyUri)" :alt="member.name" />
        </div>
        <div class="inspector-name-block">
          <div class="inspector-name">{{ member.name }}</div>
          <div class="inspector-role">{{ member.role }} · {{ member.cognitiveType }}</div>
        </div>
        <el-tag size="small" :type="stateTagType(member.state)">{{ stateLabel(member.state) }}</el-tag>
      </div>

      <div class="inspector-section">
        <div class="section-label">活动状态</div>
        <div class="section-row">
          <span class="row-label">activityStatus</span>
          <code>{{ member.activityStatus }}</code>
        </div>
        <div class="section-row" v-if="member.currentActivity">
          <span class="row-label">currentActivity</span>
          <span>{{ member.currentActivity }}</span>
        </div>
        <div class="section-row">
          <span class="row-label">在线</span>
          <span>{{ member.isOnline ? '是' : '否' }}</span>
        </div>
      </div>

      <div class="inspector-section">
        <div class="section-label">位置</div>
        <div class="section-row">
          <span class="row-label">渲染状态</span>
          <span>{{ stateLabel(member.state) }}</span>
        </div>
        <div class="section-row" v-if="member.meetingRoomId">
          <span class="row-label">会议室</span>
          <span>{{ member.meetingRoomId }}</span>
        </div>
        <div class="section-row" v-if="member.walkingToPersonId">
          <span class="row-label">走向</span>
          <span>{{ member.walkingToPersonId }}</span>
        </div>
        <div class="section-row">
          <span class="row-label">坐标</span>
          <code>{{ Math.round(member.position.x) }}, {{ Math.round(member.position.y) }}</code>
        </div>
      </div>

      <div class="inspector-section">
        <div class="section-label">装扮</div>
        <div class="section-row">
          <span class="row-label">body</span>
          <code>{{ member.appearance.bodyAssetId }}</code>
        </div>
        <div class="section-row" v-if="member.appearance.outfitAssetIds.length">
          <span class="row-label">outfit</span>
          <code>{{ member.appearance.outfitAssetIds.join(', ') }}</code>
        </div>
      </div>

      <div class="inspector-foot">
        <el-button size="small" text :icon="ArrowRight"
          @click="$router.push(`/persons/${member.personId}`)">
          打开 Person 详情
        </el-button>
      </div>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { ArrowRight } from '@element-plus/icons-vue'
import type { MemberPresenceDto } from '../types'
import { apiUrl } from '../types'

defineProps<{
  visible: boolean
  member: MemberPresenceDto | null
}>()
defineEmits<{
  (e: 'update:visible', v: boolean): void
}>()

function stateLabel(s: string) {
  return ({
    'at-desk': '工位办公',
    'walking-to': '走向同事',
    'in-meeting': '会议中',
    'wandering': '漫步',
    'offline': '离线',
  } as Record<string, string>)[s] ?? s
}
function stateTagType(s: string): 'success' | 'warning' | 'primary' | 'info' | 'danger' {
  if (s === 'in-meeting') return 'warning'
  if (s === 'at-desk') return 'success'
  if (s === 'walking-to') return 'primary'
  if (s === 'offline') return 'info'
  return 'info'
}
</script>

<style scoped>
.inspector { padding: 18px 22px; }
.inspector-head {
  display: flex; align-items: center; gap: 12px; margin-bottom: 22px;
  padding-bottom: 16px; border-bottom: 1px solid var(--color-border-light);
}
.inspector-avatar {
  width: 48px; height: 72px; background: #14171e; border-radius: 4px;
  display: flex; align-items: center; justify-content: center;
  image-rendering: pixelated;
}
.inspector-avatar img { width: 32px; height: 48px; image-rendering: pixelated; }
.inspector-name-block { flex: 1; min-width: 0; }
.inspector-name { font-weight: 600; font-size: 15px; color: var(--color-text-primary); }
.inspector-role { font-size: 11px; color: var(--color-text-tertiary); margin-top: 2px; }

.inspector-section { margin-bottom: 18px; }
.section-label {
  font-size: 11px; color: var(--color-text-tertiary); text-transform: uppercase;
  letter-spacing: 0.06em; margin-bottom: 8px;
}
.section-row {
  display: flex; justify-content: space-between; align-items: center;
  padding: 4px 0; font-size: 12px; gap: 8px;
}
.row-label { color: var(--color-text-secondary); flex-shrink: 0; }
.section-row code {
  font-family: 'SF Mono', Menlo, Consolas, monospace; font-size: 11px;
  background: var(--color-bg-secondary); padding: 1px 5px; border-radius: 3px;
  word-break: break-all;
}
.inspector-foot { margin-top: 24px; }
</style>
