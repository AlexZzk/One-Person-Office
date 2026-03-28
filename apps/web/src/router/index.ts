import { createRouter, createWebHistory } from 'vue-router'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      component: () => import('../views/HomeView.vue'),
    },
    // Phase E1：员工管理页面
    // { path: '/employees', component: () => import('../views/EmployeesView.vue') },
    // { path: '/employees/:id/chat', component: () => import('../views/ChatView.vue') },
  ],
})

export default router
