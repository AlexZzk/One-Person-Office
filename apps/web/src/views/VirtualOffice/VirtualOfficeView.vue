<template>
  <div class="office-view">
    <!-- 顶部 bar -->
    <header class="office-bar">
      <el-button text :icon="ArrowLeft" @click="$router.push(`/companies/${companyId}`)">
        返回公司详情
      </el-button>
      <div class="office-bar-title">
        <span class="office-title">🏢 {{ snapshot?.companyName || '虚拟办公室' }}</span>
        <el-tag v-if="snapshot" size="small" type="info">
          {{ snapshot.scene.name }}
        </el-tag>
      </div>
      <div class="office-bar-right">
        <span v-if="lastUpdated" class="last-updated">
          {{ formatTime(lastUpdated) }} 更新
        </span>
        <el-button size="small" :icon="RefreshRight" @click="refresh">刷新</el-button>
      </div>
    </header>

    <!-- 主体: 离线 / 加载中 / 场景 -->
    <main class="office-main">
      <OfflineBanner v-if="isOffline" :message="error || ''" @retry="refresh" />
      <div v-else-if="!snapshot && loading" class="office-loading">
        <el-skeleton :rows="8" animated />
      </div>
      <div v-else-if="snapshot" class="office-stage">
        <SceneCanvas :snapshot="snapshot" @member-click="onMemberClick" />

        <!-- 右下小图例 -->
        <div class="legend">
          <div class="legend-item"><span class="dot" style="background:#5fcc7e"></span>工位</div>
          <div class="legend-item"><span class="dot" style="background:#ffd54a"></span>会议中</div>
          <div class="legend-item"><span class="dot" style="background:#6ab0ff"></span>走访</div>
          <div class="legend-item"><span class="dot" style="background:#b084ff"></span>漫步</div>
          <div class="legend-item"><span class="dot" style="background:#555555"></span>离线</div>
        </div>

        <!-- 进行中会议侧栏 -->
        <aside v-if="snapshot.meetings.length" class="meetings-panel">
          <div class="panel-title">进行中会议 ({{ snapshot.meetings.length }})</div>
          <div v-for="m in snapshot.meetings" :key="m.roomId" class="meeting-row">
            <div class="meeting-row-head">
              <span class="meeting-badge" :class="m.status === 'active' ? 'badge-active' : 'badge-idle'">
                {{ m.status === 'active' ? '活跃' : '即将散会' }}
              </span>
              <span class="meeting-name">{{ displayChatName(m.chatName) }}</span>
            </div>
            <div class="meeting-meta">
              {{ m.roomLabel }} · {{ m.memberIds.length }} 人 · 最后活跃 {{ formatRelative(m.lastActiveAt) }}
            </div>
          </div>
        </aside>
      </div>
    </main>

    <PersonInspector
      v-model:visible="inspectorOpen"
      :member="selectedMember"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowLeft, RefreshRight } from '@element-plus/icons-vue'
import SceneCanvas from './components/SceneCanvas.vue'
import PersonInspector from './components/PersonInspector.vue'
import OfflineBanner from './components/OfflineBanner.vue'
import { useOfficeSnapshot } from './composables/useOfficeSnapshot'
import { displayChatName } from '@/utils/misc'
import type { MemberPresenceDto } from './types'

const route = useRoute()
const companyId = computed(() => String(route.params.id))

const { snapshot, loading, error, lastUpdated, refresh, isOffline } =
  useOfficeSnapshot(() => companyId.value, 10_000)

const inspectorOpen = ref(false)
const selectedMember = ref<MemberPresenceDto | null>(null)
function onMemberClick(m: MemberPresenceDto) {
  selectedMember.value = m
  inspectorOpen.value = true
}

function formatTime(d: Date | null) {
  if (!d) return ''
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}
function formatRelative(iso: string) {
  const dt = Date.now() - new Date(iso).getTime()
  if (dt < 60_000) return '刚刚'
  if (dt < 3600_000) return `${Math.floor(dt / 60_000)} 分钟前`
  if (dt < 86400_000) return `${Math.floor(dt / 3600_000)} 小时前`
  return new Date(iso).toLocaleDateString()
}
</script>

<style scoped>
.office-view {
  display: flex; flex-direction: column; height: 100vh; background: #14171e;
}
.office-bar {
  display: flex; align-items: center; gap: 16px;
  padding: 12px 20px; border-bottom: 1px solid var(--color-border);
  background: var(--color-bg-elevated, #1c1f2a);
  flex-shrink: 0;
}
.office-bar-title { flex: 1; display: flex; align-items: center; gap: 10px; }
.office-title { font-weight: 600; font-size: 15px; color: var(--color-text-primary); }
.office-bar-right { display: flex; align-items: center; gap: 12px; }
.last-updated { font-size: 11px; color: var(--color-text-tertiary); font-family: monospace; }

.office-main { flex: 1; overflow: auto; padding: 16px; position: relative; }
.office-loading { padding: 60px; }

.office-stage { position: relative; }

.legend {
  position: absolute; right: 16px; top: 16px;
  display: flex; flex-direction: column; gap: 4px;
  padding: 8px 12px;
  background: rgba(0,0,0,0.55);
  border: 1px solid rgba(255,255,255,0.08);
  border-radius: 6px;
  font-size: 11px; color: #d4d8e1;
}
.legend-item { display: flex; align-items: center; gap: 6px; }
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; }

.meetings-panel {
  position: absolute; left: 16px; bottom: 16px;
  width: 280px; max-height: 300px; overflow-y: auto;
  padding: 12px;
  background: rgba(0,0,0,0.6);
  border: 1px solid rgba(255,255,255,0.08);
  border-radius: 8px;
  color: #d4d8e1;
}
.panel-title { font-size: 12px; font-weight: 600; margin-bottom: 8px; color: #fff; }
.meeting-row { padding: 6px 0; border-top: 1px solid rgba(255,255,255,0.06); }
.meeting-row:first-of-type { border-top: none; }
.meeting-row-head { display: flex; align-items: center; gap: 6px; }
.meeting-badge {
  display: inline-block; padding: 1px 6px; border-radius: 3px;
  font-size: 10px; font-weight: 600;
}
.badge-active { background: #ffd54a; color: #1a1d24; }
.badge-idle { background: #888; color: #fff; }
.meeting-name { font-size: 12px; }
.meeting-meta { font-size: 10px; color: #8a93a7; margin-top: 2px; }
</style>
