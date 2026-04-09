<template>
  <aside class="sidebar" :class="{ collapsed }">
    <!-- Logo -->
    <div class="sidebar-logo" @click="router.push('/')">
      <div class="logo-icon">
        <el-icon><OfficeBuilding /></el-icon>
      </div>
      <transition name="fade">
        <span v-if="!collapsed" class="logo-text">ClawOffice</span>
      </transition>
    </div>

    <!-- Navigation -->
    <nav class="sidebar-nav">
      <div v-for="group in navGroups" :key="group.label" class="nav-group">
        <transition name="fade">
          <div v-if="!collapsed" class="nav-group-label">{{ group.label }}</div>
        </transition>
        <router-link
          v-for="item in group.items"
          :key="item.path"
          :to="item.disabled ? '#' : item.path"
          class="nav-item"
          :class="{ disabled: item.disabled, active: isActive(item) }"
          :title="collapsed ? item.label : undefined"
          @click.prevent="!item.disabled && router.push(item.path)"
        >
          <el-icon class="nav-icon"><component :is="item.icon" /></el-icon>
          <transition name="fade">
            <span v-if="!collapsed" class="nav-label">{{ item.label }}</span>
          </transition>
          <transition name="fade">
            <el-tag
              v-if="!collapsed && item.badge"
              size="small"
              :type="item.badge.type"
              class="nav-badge"
            >{{ item.badge.text }}</el-tag>
          </transition>
        </router-link>
      </div>
    </nav>

    <!-- Bottom actions -->
    <div class="sidebar-bottom">
      <button class="collapse-btn" @click="$emit('toggle')" :title="collapsed ? '展开' : '收起'">
        <el-icon>
          <DArrowLeft v-if="!collapsed" />
          <DArrowRight v-else />
        </el-icon>
      </button>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import {
  OfficeBuilding, Grid, User, ChatDotRound,
  DataAnalysis, Setting, DArrowLeft, DArrowRight, Tools, Connection,
} from '@element-plus/icons-vue'

defineProps<{ collapsed: boolean }>()
defineEmits<{ toggle: [] }>()

const router = useRouter()
const route  = useRoute()

interface NavItem {
  path: string
  label: string
  icon: unknown
  disabled?: boolean
  badge?: { text: string; type: 'info' | 'warning' | 'success' | 'danger' }
}

const navGroups = computed<Array<{ label: string; items: NavItem[] }>>(() => [
  {
    label: '工作台',
    items: [
      { path: '/dashboard', label: '总览',    icon: Grid },
      { path: '/persons',   label: 'Persons', icon: User },
      { path: '/companies', label: '公司',    icon: OfficeBuilding },
      { path: '/pull-requests', label: 'PR', icon: Connection },
      { path: '/chat',      label: '会话',    icon: ChatDotRound },
      { path: '/tools',     label: '工具库',  icon: Tools },
    ],
  },
  {
    label: '即将推出',
    items: [
      {
        path: '/office', label: '虚拟办公室', icon: ChatDotRound,
        disabled: true, badge: { text: '计划中', type: 'warning' as const },
      },
      {
        path: '/analytics', label: '数据分析', icon: DataAnalysis,
        disabled: true, badge: { text: '计划中', type: 'warning' as const },
      },
    ],
  },
  {
    label: '系统',
    items: [
      { path: '/settings', label: '设置', icon: Setting },
    ],
  },
])

function isActive(item: { path: string }) {
  return route.path === item.path || route.path.startsWith(item.path + '/')
}
</script>

<style scoped>
.sidebar {
  position: fixed;
  top: 0;
  left: 0;
  bottom: 0;
  width: var(--sidebar-width);
  background: var(--color-sidebar-bg);
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--color-sidebar-border);
  transition: width var(--transition-normal);
  z-index: 100;
  overflow: hidden;
}

.sidebar.collapsed {
  width: var(--sidebar-collapsed-width);
}

/* Logo */
.sidebar-logo {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-5) var(--space-4);
  cursor: pointer;
  border-bottom: 1px solid var(--color-sidebar-border);
  min-height: 56px;
  flex-shrink: 0;
}

.logo-icon {
  width: 28px;
  height: 28px;
  background: var(--color-primary);
  border-radius: var(--radius-sm);
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  font-size: 16px;
  flex-shrink: 0;
}

.logo-text {
  font-size: 15px;
  font-weight: 600;
  color: var(--color-sidebar-text-active);
  white-space: nowrap;
  letter-spacing: -0.2px;
}

/* Navigation */
.sidebar-nav {
  flex: 1;
  padding: var(--space-3) var(--space-2);
  overflow-y: auto;
  overflow-x: hidden;
}

.nav-group {
  margin-bottom: var(--space-5);
}

.nav-group-label {
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.8px;
  color: var(--color-sidebar-text);
  padding: 0 var(--space-3);
  margin-bottom: var(--space-1);
  opacity: 0.6;
  white-space: nowrap;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  color: var(--color-sidebar-text);
  text-decoration: none;
  cursor: pointer;
  transition: background var(--transition-fast), color var(--transition-fast);
  margin-bottom: 2px;
  min-height: 34px;
  white-space: nowrap;
}

.nav-item:hover:not(.disabled) {
  background: var(--color-sidebar-hover);
  color: var(--color-sidebar-text-active);
}

.nav-item.active {
  background: var(--color-sidebar-active);
  color: var(--color-sidebar-text-active);
}

.nav-item.disabled {
  opacity: 0.45;
  cursor: not-allowed;
  pointer-events: none;
}

.nav-icon {
  font-size: 16px;
  flex-shrink: 0;
  width: 16px;
}

.nav-label {
  font-size: 13px;
  font-weight: 450;
  flex: 1;
}

.nav-badge {
  flex-shrink: 0;
}

/* Bottom */
.sidebar-bottom {
  border-top: 1px solid var(--color-sidebar-border);
  padding: var(--space-3) var(--space-2);
  flex-shrink: 0;
}

.collapse-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 32px;
  background: transparent;
  border: none;
  border-radius: var(--radius-sm);
  color: var(--color-sidebar-text);
  cursor: pointer;
  transition: background var(--transition-fast), color var(--transition-fast);
}
.collapse-btn:hover {
  background: var(--color-sidebar-hover);
  color: var(--color-sidebar-text-active);
}

/* Fade transition for labels */
.fade-enter-active,
.fade-leave-active {
  transition: opacity var(--transition-fast);
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
