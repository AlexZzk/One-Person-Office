<template>
  <div ref="containerRef" class="scene-canvas-wrap">
    <div v-if="loading" class="scene-loading">加载场景中…</div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import type { SnapshotDto, MemberPresenceDto } from '../types'
import { SceneRenderer } from '../pixi/SceneRenderer'

const props = defineProps<{
  snapshot: SnapshotDto | null
}>()
const emit = defineEmits<{
  (e: 'memberClick', m: MemberPresenceDto): void
}>()

const containerRef = ref<HTMLElement>()
const loading = ref(true)
let renderer: SceneRenderer | null = null

onMounted(async () => {
  if (!containerRef.value) return
  // 异步加载 + 实例化, 失败不阻塞 Vue
  try {
    renderer = new SceneRenderer()
    await renderer.init(containerRef.value, {
      onMemberClick: (m) => emit('memberClick', m),
    })
    if (props.snapshot) {
      await renderer.setSnapshot(props.snapshot)
    }
  } catch (err) {
    console.error('[SceneCanvas] renderer init failed', err)
  } finally {
    loading.value = false
  }
})

onBeforeUnmount(() => {
  renderer?.destroy()
  renderer = null
})

watch(() => props.snapshot, async (snap) => {
  if (renderer && snap) {
    await renderer.setSnapshot(snap)
  }
})
</script>

<style scoped>
.scene-canvas-wrap {
  position: relative;
  width: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  background: #14171e;
  border-radius: 8px;
  overflow: hidden;
  min-height: 500px;
}
.scene-loading {
  color: #888;
  font-family: monospace;
  font-size: 14px;
}
</style>
