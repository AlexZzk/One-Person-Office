/**
 * identity.ts
 *
 * 当前登录身份（主管账号）。
 * 现阶段用 localStorage 持久化，预留接口供后续账号体系接管。
 *
 * 使用方式：
 *   const identity = useIdentityStore()
 *   identity.personId        // 当前主管 Person ID (string | null)
 *   identity.setPersonId(id) // 切换身份（null 表示退出）
 */

import { defineStore } from 'pinia'
import { ref } from 'vue'

const STORAGE_KEY = 'clawoffice.identity.personId'

export const useIdentityStore = defineStore('identity', () => {
  const personId = ref<string | null>(localStorage.getItem(STORAGE_KEY))

  function setPersonId(id: string | null) {
    personId.value = id
    if (id) {
      localStorage.setItem(STORAGE_KEY, id)
    } else {
      localStorage.removeItem(STORAGE_KEY)
    }
  }

  return { personId, setPersonId }
})
