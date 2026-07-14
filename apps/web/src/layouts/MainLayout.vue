<template>
  <div class="app-shell">
    <AppSidebar :collapsed="sidebarCollapsed" @toggle="sidebarCollapsed = !sidebarCollapsed" />
    <div class="app-main" :class="{ 'sidebar-collapsed': sidebarCollapsed }">
      <!-- UI-v4: 内容区是悬浮在环境光背景上的玻璃卡片, 不再全屏贴边 -->
      <div class="content-card">
        <router-view />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import AppSidebar from '@/components/AppSidebar.vue'

const sidebarCollapsed = ref(false)
</script>

<style scoped>
.app-shell {
  height: 100vh;
  overflow: hidden;
}

.app-main {
  height: 100vh;
  margin-left: calc(var(--sidebar-width) + var(--shell-gap) * 2);
  padding: var(--shell-gap) var(--shell-gap) var(--shell-gap) 0;
  transition: margin-left var(--transition-normal);
  min-width: 0;
}

.app-main.sidebar-collapsed {
  margin-left: calc(var(--sidebar-collapsed-width) + var(--shell-gap) * 2);
}

.content-card {
  height: 100%;
  overflow: auto;
  background: var(--glass-bg);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  border: 1px solid var(--glass-border);
  border-radius: var(--radius-xl);
  box-shadow: var(--shadow-lg);
}
</style>
