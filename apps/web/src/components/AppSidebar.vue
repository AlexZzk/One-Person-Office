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
      <button class="collapse-btn" @click="toggleTheme" :title="isDark ? '切换到浅色' : '切换到暗色'">
        <el-icon>
          <Sunny v-if="isDark" />
          <Moon v-else />
        </el-icon>
      </button>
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
import { computed, ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import {
  OfficeBuilding, Grid, User, ChatDotRound,
  Setting, DArrowLeft, DArrowRight, Tools, Connection, Moon, Sunny,
} from '@element-plus/icons-vue'

// ── 主题切换 (初始化在 main.ts, 这里只负责切换与记忆) ─────────────────────
const isDark = ref(document.documentElement.classList.contains('dark'))
function toggleTheme() {
  isDark.value = !isDark.value
  document.documentElement.classList.toggle('dark', isDark.value)
  localStorage.setItem('claw-theme', isDark.value ? 'dark' : 'light')
}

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

// IA 重组: 按"每天要做的事 / 组织资产 / 系统"分组;
// 删掉"即将推出·数据分析"死项 (不可点的导航是纯噪音)。
const navGroups = computed<Array<{ label: string; items: NavItem[] }>>(() => [
  {
    label: '工作',
    items: [
      { path: '/dashboard',     label: '总览',     icon: Grid },
      { path: '/chat',          label: '会话',     icon: ChatDotRound },
      { path: '/pull-requests', label: '交付审核', icon: Connection },
    ],
  },
  {
    label: '组织',
    items: [
      { path: '/companies', label: '公司', icon: OfficeBuilding },
      { path: '/persons',   label: '员工', icon: User },
      { path: '/tools',     label: '工具', icon: Tools },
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
  top: var(--shell-gap);
  left: var(--shell-gap);
  bottom: var(--shell-gap);
  border-radius: var(--radius-xl);
  box-shadow: var(--shadow-lg);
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
  position: relative;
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

/* 现代化 active 指示条: 左侧主色短棒 */
.nav-item.active::before {
  content: '';
  position: absolute;
  left: -2px;
  top: 50%;
  transform: translateY(-50%);
  width: 3px;
  height: 16px;
  border-radius: var(--radius-full);
  background: var(--color-primary);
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
  display: flex;
  gap: var(--space-1);
}
/* 折叠态: 两个按钮纵向堆叠, 不再挤在 56px 宽度里 */
.sidebar.collapsed .sidebar-bottom { flex-direction: column; align-items: center; }
.sidebar.collapsed .collapse-btn { width: 36px; }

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
