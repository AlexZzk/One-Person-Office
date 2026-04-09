import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import * as personsApi from '@/api/persons'
import type { PersonDTO, CreatePersonDTO, UpdatePersonDTO } from '@claw/shared'

export const usePersonsStore = defineStore('persons', () => {
  const list = ref<PersonDTO[]>([])
  const current = ref<PersonDTO | null>(null)
  const loading = ref(false)

  const aiPersons    = computed(() => list.value.filter(p => p.cognitiveType === 'AI'))
  const humanPersons = computed(() => list.value.filter(p => p.cognitiveType === 'HUMAN'))
  const activeCount  = computed(() => list.value.filter(p => p.status === 'ACTIVE').length)

  async function fetchAll(filters?: { cognitiveType?: string; status?: string }) {
    loading.value = true
    try {
      list.value = await personsApi.listPersons(filters)
    } finally {
      loading.value = false
    }
  }

  /** Silent background refresh — no loading spinner, used for activity status polling */
  async function refreshAll() {
    try {
      list.value = await personsApi.listPersons()
    } catch { /* ignore */ }
  }

  async function fetchOne(id: string) {
    loading.value = true
    try {
      current.value = await personsApi.getPerson(id)
      return current.value
    } finally {
      loading.value = false
    }
  }

  async function create(dto: CreatePersonDTO) {
    const person = await personsApi.createPerson(dto)
    list.value.unshift(person)
    return person
  }

  async function update(id: string, dto: UpdatePersonDTO) {
    const updated = await personsApi.updatePerson(id, dto)
    const idx = list.value.findIndex(p => p.id === id)
    if (idx !== -1) list.value[idx] = updated
    if (current.value?.id === id) current.value = updated
    return updated
  }

  async function remove(id: string) {
    await personsApi.deletePerson(id)
    list.value = list.value.filter(p => p.id !== id)
    if (current.value?.id === id) current.value = null
  }

  return {
    list, current, loading,
    aiPersons, humanPersons, activeCount,
    fetchAll, refreshAll, fetchOne, create, update, remove,
  }
})
