<template>
  <div class="offline-banner">
    <div class="banner-icon">🏢</div>
    <div class="banner-title">虚拟办公室服务离线</div>
    <div class="banner-desc">{{ message || '后端 virtual-office-service 不可达, 锦上添花模块, 主应用照常使用.' }}</div>
    <el-button size="small" :icon="RefreshRight" @click="$emit('retry')">重试</el-button>
    <div class="banner-hint">
      启动: <code>pnpm --filter @claw/virtual-office-service dev</code> (端口 8084)
    </div>
  </div>
</template>

<script setup lang="ts">
import { RefreshRight } from '@element-plus/icons-vue'

defineProps<{ message?: string }>()
defineEmits<{ (e: 'retry'): void }>()
</script>

<style scoped>
.offline-banner {
  height: 100%;
  display: flex; flex-direction: column;
  align-items: center; justify-content: center;
  gap: 12px;
  padding: 60px 20px;
  text-align: center;
}
.banner-icon { font-size: 64px; opacity: 0.5; }
.banner-title { font-size: 18px; font-weight: 600; color: var(--color-text-primary); }
.banner-desc { font-size: 13px; color: var(--color-text-secondary); max-width: 460px; line-height: 1.6; }
.banner-hint {
  margin-top: 16px; font-size: 11px; color: var(--color-text-tertiary);
  font-family: monospace;
}
.banner-hint code {
  background: var(--color-bg-secondary); padding: 2px 6px; border-radius: 3px;
}
</style>
