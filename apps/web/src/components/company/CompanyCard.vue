<template>
  <div class="company-card" @click="$emit('click', company)">
    <!-- Header -->
    <div class="card-header">
      <div class="company-logo">
        <img v-if="company.logoUrl" :src="company.logoUrl" :alt="company.name" class="logo-img" />
        <el-icon v-else class="logo-placeholder"><OfficeBuilding /></el-icon>
      </div>
      <div class="header-meta">
        <div class="company-name">{{ company.name }}</div>
        <div v-if="company.industry" class="company-industry">{{ company.industry }}</div>
      </div>
      <el-tag :type="company.status === 'ACTIVE' ? 'success' : 'info'" size="small" class="status-tag">
        {{ company.status === 'ACTIVE' ? '运营中' : '停用' }}
      </el-tag>
    </div>

    <!-- Description -->
    <div v-if="company.description" class="company-desc">{{ company.description }}</div>

    <!-- Footer -->
    <div class="card-footer">
      <div class="member-count">
        <el-icon><User /></el-icon>
        <span>{{ company.memberCount }} 名成员</span>
      </div>
      <div class="footer-date">{{ formatDate(company.createdAt) }}</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { OfficeBuilding, User } from '@element-plus/icons-vue'
import type { CompanyDTO } from '@claw/shared'

defineProps<{ company: CompanyDTO }>()
defineEmits<{ click: [company: CompanyDTO] }>()

function formatDate(d: Date | string) {
  return new Date(d).toLocaleDateString('zh-CN', { year: 'numeric', month: 'short', day: 'numeric' })
}
</script>

<style scoped>
.company-card {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-5);
  cursor: pointer;
  transition: box-shadow var(--transition-fast), transform var(--transition-fast), border-color var(--transition-fast);
}
.company-card:hover {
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

.company-logo {
  width: 44px;
  height: 44px;
  border-radius: var(--radius-md);
  background: var(--color-primary-bg);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  overflow: hidden;
}
.logo-img { width: 100%; height: 100%; object-fit: cover; }
.logo-placeholder { font-size: 22px; color: var(--color-primary); }

.header-meta {
  flex: 1;
  min-width: 0;
}
.company-name {
  font-size: 15px;
  font-weight: 600;
  color: var(--color-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.company-industry {
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-top: 2px;
}

.status-tag { flex-shrink: 0; }

.company-desc {
  font-size: 13px;
  color: var(--color-text-secondary);
  margin-bottom: var(--space-4);
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  line-height: 1.5;
}

.card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.member-count {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  color: var(--color-text-secondary);
}
.footer-date {
  font-size: 12px;
  color: var(--color-text-tertiary);
}
</style>
