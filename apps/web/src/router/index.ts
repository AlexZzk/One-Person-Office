import { createRouter, createWebHistory } from 'vue-router'
import MainLayout from '@/layouts/MainLayout.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      component: MainLayout,
      children: [
        {
          path: '',
          redirect: '/dashboard',
        },
        {
          path: 'dashboard',
          name: 'Dashboard',
          component: () => import('@/views/DashboardView.vue'),
        },
        {
          path: 'chat',
          name: 'Conversations',
          component: () => import('@/views/ConversationsView.vue'),
        },
        {
          path: 'persons',
          name: 'Persons',
          component: () => import('@/views/PersonsView.vue'),
        },
        {
          path: 'persons/:id',
          name: 'PersonDetail',
          component: () => import('@/views/PersonsView.vue'),
        },
        {
          path: 'companies',
          name: 'Companies',
          component: () => import('@/views/CompaniesView.vue'),
        },
        {
          path: 'pull-requests',
          name: 'PullRequests',
          component: () => import('@/views/PullRequestsView.vue'),
        },
        {
          path: 'companies/:id',
          name: 'CompanyDetail',
          component: () => import('@/views/CompanyDetailView.vue'),
        },
        {
          path: 'tools',
          name: 'Tools',
          component: () => import('@/views/ToolsView.vue'),
        },
        {
          path: 'settings',
          name: 'Settings',
          component: () => import('@/views/SettingsView.vue'),
        },
      ],
    },
  ],
})

export default router
