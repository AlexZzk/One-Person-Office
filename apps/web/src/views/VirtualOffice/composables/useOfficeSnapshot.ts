import { ref, onMounted, onUnmounted, computed } from 'vue'
import type { SnapshotDto } from '../types'
import { getSnapshot } from '../api'

/**
 * 轮询 snapshot. 默认 10s 一次. 失败不抛 — error 字段供 UI 显示.
 *
 * 失败策略: 第一次失败立刻显示离线; 后续每次重试, 不指数退避 (10s 已经够慢).
 */
export function useOfficeSnapshot(companyId: () => string, intervalMs = 10_000) {
  const snapshot = ref<SnapshotDto | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  const lastUpdated = ref<Date | null>(null)

  let timer: ReturnType<typeof setInterval> | null = null

  async function fetch() {
    loading.value = true
    try {
      const s = await getSnapshot(companyId())
      snapshot.value = s
      lastUpdated.value = new Date()
      error.value = null
    } catch (err: any) {
      error.value = err?.response?.data?.message ?? err?.message ?? '虚拟办公室服务暂不可用'
    } finally {
      loading.value = false
    }
  }

  onMounted(() => {
    fetch()
    timer = setInterval(fetch, intervalMs)
  })
  onUnmounted(() => {
    if (timer) clearInterval(timer)
  })

  const isOffline = computed(() => snapshot.value === null && error.value !== null)

  return { snapshot, loading, error, lastUpdated, refresh: fetch, isOffline }
}
