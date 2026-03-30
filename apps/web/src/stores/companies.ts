import { defineStore } from 'pinia'
import { ref } from 'vue'
import * as companiesApi from '@/api/companies'
import type { CompanyDTO, CompanyMemberDTO, CreateCompanyDTO, UpdateCompanyDTO, AddMemberDTO } from '@claw/shared'

export const useCompaniesStore = defineStore('companies', () => {
  const list = ref<CompanyDTO[]>([])
  const current = ref<(CompanyDTO & { members: CompanyMemberDTO[] }) | null>(null)
  const loading = ref(false)

  async function fetchAll() {
    loading.value = true
    try {
      list.value = await companiesApi.listCompanies()
    } finally {
      loading.value = false
    }
  }

  async function fetchOne(id: string) {
    loading.value = true
    try {
      current.value = await companiesApi.getCompany(id)
      return current.value
    } finally {
      loading.value = false
    }
  }

  async function create(dto: CreateCompanyDTO) {
    const company = await companiesApi.createCompany(dto)
    list.value.unshift(company)
    return company
  }

  async function update(id: string, dto: UpdateCompanyDTO) {
    const updated = await companiesApi.updateCompany(id, dto)
    const idx = list.value.findIndex(c => c.id === id)
    if (idx !== -1) list.value[idx] = updated
    if (current.value?.id === id) current.value = { ...current.value, ...updated }
    return updated
  }

  async function remove(id: string) {
    await companiesApi.deleteCompany(id)
    list.value = list.value.filter(c => c.id !== id)
    if (current.value?.id === id) current.value = null
  }

  async function addMember(companyId: string, dto: AddMemberDTO) {
    const member = await companiesApi.addMember(companyId, dto)
    if (current.value?.id === companyId) {
      current.value.members.push(member)
      current.value.memberCount = current.value.members.length
    }
    return member
  }

  async function removeMember(companyId: string, memberId: string) {
    await companiesApi.removeMember(companyId, memberId)
    if (current.value?.id === companyId) {
      current.value.members = current.value.members.filter(m => m.id !== memberId)
      current.value.memberCount = current.value.members.length
    }
  }

  return {
    list, current, loading,
    fetchAll, fetchOne, create, update, remove,
    addMember, removeMember,
  }
})
