// =============================================================================
// R6 存储层合并: 本文件由 person / company / worker-engine 三服务的 types.ts
// 合并而来 (公司版为基底, 同名分歧取最宽版本)。三服务通过 shim 复用同一份定义。
// =============================================================================

/**
 * FileStore — 零依赖文件系统存储
 *
 * 将全部数据保存为单个 JSON 文件，无需安装数据库。
 * 适用于：网络受限环境、快速本地体验、CI/CD 测试场景。
 *
 * 存储位置（优先级从高到低）：
 *   1. FILE_STORE_PATH 环境变量
 *   2. 服务进程工作目录下的 ./data/store.json
 *
 * 注意：FileStore 为单进程设计，不支持多实例并发写入。
 */

import { Injectable } from '@nestjs/common'
import { randomUUID } from 'crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, resolve } from 'path'
import { IStore } from './store.interface'
import type {
  AddMemberInput,
  CognitionCreateInput,
  CognitionUpdateInput,
  CreateChatInput,
  CreateChatMessageInput,
  CreateCompanyInput,
  CreateEpisodicMemoryInput,
  CreatePersonInput,
  CreateReflectionRecordInput,
  CreateWorkspaceCommitInput,
  CreateWorkspacePushRequestInput,
  CreateWorkspaceSnapshotInput,
  DbChat,
  DbChatMessage,
  DbChatParticipant,
  DbChatSession,
  DbChatWithDetails,
  DbCognition,
  DbCompany,
  DbCompanyMember,
  DbCompanyWithMembers,
  DbEpisodicMemory,
  DbPersonToolAuth,
  DbPersonWithRelations,
  DbReflectionRecord,
  DbTodo,
  DbTool,
  DbWorkspaceCommit,
  DbWorkspacePushRequest,
  DbWorkspaceReview,
  DbWorkspaceSnapshot,
  UpdateCompanyInput,
  UpdatePersonInput,
  UpsertToolInput,
} from './types'

interface StoreData {
  persons:           Record<string, any>
  cognitions:        Record<string, any>  // keyed by personId
  todos:             Record<string, any>  // keyed by todo.id
  companies:         Record<string, any>  // keyed by company.id
  companyMembers:    Record<string, any>  // keyed by member.id
  chats:             Record<string, any>  // keyed by chat.id
  chatParticipants:  Record<string, any>  // keyed by participant.id
  chatSessions:      Record<string, any>  // keyed by session.id
  chatMessages:      Record<string, any>  // keyed by message.id
  episodicMemories:  Record<string, any>  // keyed by memory.id (Phase E2, no vector)
  reflectionRecords: Record<string, any>  // keyed by record.id (Phase E3)
  workspaceSnapshots: Record<string, any>
  workspaceCommits: Record<string, any>
  workspacePushRequests: Record<string, any>
  workspaceReviews: Record<string, any>
  tools:     Record<string, any>  // keyed by handler (= id in FileStore)
  toolAuths: Record<string, any>  // keyed by `${personId}:${toolId}`
}

// Revive ISO date strings back to Date objects when parsing JSON
function dateReviver(_key: string, val: unknown): unknown {
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(val)) {
    return new Date(val)
  }
  return val
}

@Injectable()
export class FileStore extends IStore {
  private readonly path: string
  private data: StoreData

  constructor() {
    super()
    this.path = resolve(process.env.FILE_STORE_PATH ?? './data/store.json')
    this.data = this.load()
  }

  private load(): StoreData {
    const defaults: StoreData = {
      persons: {}, cognitions: {}, todos: {},
      companies: {}, companyMembers: {}, chats: {}, chatParticipants: {}, chatSessions: {},
      chatMessages: {}, episodicMemories: {}, reflectionRecords: {},
      workspaceSnapshots: {}, workspaceCommits: {}, workspacePushRequests: {}, workspaceReviews: {},
      tools: {}, toolAuths: {},
    }
    if (existsSync(this.path)) {
      try {
        const parsed = JSON.parse(readFileSync(this.path, 'utf8'), dateReviver) as Partial<StoreData>
        return { ...defaults, ...parsed }
      } catch {
        console.warn(`[FileStore] Failed to parse ${this.path}, starting fresh`)
      }
    }
    return defaults
  }

  private save() {
    mkdirSync(dirname(this.path), { recursive: true })
    writeFileSync(this.path, JSON.stringify(this.data, null, 2), 'utf8')
  }

  private now() { return new Date() }
  private id()  { return randomUUID() }

  // ── Person ─────────────────────────────────────────────────────────────────

  async createPerson(input: CreatePersonInput): Promise<DbPersonWithRelations> {
    const now = this.now()
    const id  = this.id()

    const person = {
      id, cognitiveType: input.cognitiveType, status: 'ACTIVE', isTransferable: false,
      name: input.name, role: input.role, avatarAssetId: input.avatarAssetId ?? null,
      backstory: input.backstory ?? null, personality: input.personality, values: input.values,
      communicationStyle: input.communicationStyle ?? null, activityStatus: 'idle',
      currentActivity: null, isOnline: false, lastSeenAt: null,
      locationX: null, locationY: null, locationRoomId: null,
      episodicMemoryNs: null, semanticMemoryNs: null,
      memoryEnabled: false, canCreateProject: false,
      reflectionEnabled: false,
      createdAt: now, updatedAt: now,
    }
    this.data.persons[id] = person

    let cognition: any = null
    if (input.cognition) {
      cognition = this.buildCognitionRow(id, input.cognition)
      this.data.cognitions[id] = cognition
    }

    this.save()
    return { ...person, cognition }
  }

  async findPersons(filter?: { cognitiveType?: string; status?: string }): Promise<DbPersonWithRelations[]> {
    return Object.values(this.data.persons)
      .filter((p: any) => {
        if (filter?.cognitiveType && p.cognitiveType !== filter.cognitiveType) return false
        if (filter?.status && p.status !== filter.status) return false
        return true
      })
      .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((p: any) => this.attachRelations(p))
  }

  async findPerson(id: string): Promise<DbPersonWithRelations | null> {
    const p = this.data.persons[id]
    return p ? this.attachRelations(p) : null
  }

  async findPersonBasic(id: string): Promise<{ id: string; name: string } | null> {
    const p = this.data.persons[id]
    return p ? { id: p.id, name: p.name } : null
  }

  async updatePerson(
    id: string,
    data: UpdatePersonInput,
    cognition?: { create: CognitionCreateInput; update: CognitionUpdateInput },
  ): Promise<DbPersonWithRelations> {
    const p = this.data.persons[id]
    // Backward compatibility: default new flags to false for old records
    if (p.memoryEnabled === undefined) p.memoryEnabled = false
    if (p.reflectionEnabled === undefined) p.reflectionEnabled = false
    Object.assign(p, { ...data, updatedAt: this.now() })

    if (cognition) {
      const existing = this.data.cognitions[id]
      if (existing) {
        Object.assign(existing, this.buildUpdateFields(cognition.update), { updatedAt: this.now() })
      } else {
        this.data.cognitions[id] = this.buildCognitionRow(id, cognition.create)
      }
    }

    this.save()
    return this.attachRelations(p)
  }

  async deletePerson(id: string): Promise<void> {
    delete this.data.persons[id]
    delete this.data.cognitions[id]
    // cascade todos
    for (const [tid, t] of Object.entries(this.data.todos) as any[]) {
      if (t.personId === id) delete this.data.todos[tid]
    }
    this.save()
  }

  // ── Cognition ──────────────────────────────────────────────────────────────

  async findCognition(personId: string): Promise<DbCognition | null> {
    return this.data.cognitions[personId] ?? null
  }

  async upsertCognition(
    personId: string,
    create: CognitionCreateInput,
    update: CognitionUpdateInput,
  ): Promise<DbCognition> {
    const existing = this.data.cognitions[personId]
    if (existing) {
      Object.assign(existing, this.buildUpdateFields(update), { updatedAt: this.now() })
    } else {
      this.data.cognitions[personId] = this.buildCognitionRow(personId, create)
    }
    this.save()
    return this.data.cognitions[personId]
  }

  async deleteCognition(personId: string): Promise<void> {
    delete this.data.cognitions[personId]
    this.save()
  }

  // ── Todos ──────────────────────────────────────────────────────────────────

  async findTodoById(id: string): Promise<DbTodo | null> {
    return (this.data.todos[id] as DbTodo | undefined) ?? null
  }

  async findTodos(personId: string, status?: string): Promise<DbTodo[]> {
    return Object.values(this.data.todos)
      .filter((t: any) => t.personId === personId && (!status || t.status === status))
      .sort((a: any, b: any) => b.priority - a.priority || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) as DbTodo[]
  }

  async findTodosByPersonIds(
    personIds: string[],
    opts?: { excludeTerminal?: boolean },
  ): Promise<DbTodo[]> {
    if (!personIds.length) return []
    const ids = new Set(personIds)
    const terminal = new Set(['done', 'cancelled', 'deferred'])
    return Object.values(this.data.todos)
      .filter((t: any) => ids.has(t.personId))
      .filter((t: any) => (opts?.excludeTerminal ? !terminal.has(t.status) : true))
      .sort((a: any, b: any) => b.priority - a.priority || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) as DbTodo[]
  }

  async createTodo(data: {
    personId: string; title: string; description?: string; priority: number;
    status: string; sourceType: string; sourceId?: string; sourcePersonId?: string | null;
    chatId?: string | null; sessionId?: string | null; projectId?: string | null;
    requirementId?: string | null; codeRepoId?: string | null;
    parentTodoId?: string | null; delegatedByPersonId?: string | null;
    waitingForTodoIds?: string; blockedReason?: string | null; blockedDetail?: string | null;
    interruptable: boolean; dueAt?: Date | null; waitingChatId?: string | null;
    waitingForPersonId?: string | null;
    branch?: string | null;
  }): Promise<DbTodo> {
    const todo = {
      id: this.id(), description: null, sourceId: null, sourcePersonId: null, dueAt: null,
      chatId: null, sessionId: null, projectId: null,
      requirementId: null, codeRepoId: null,
      parentTodoId: null, delegatedByPersonId: null, waitingForTodoIds: '[]',
      blockedReason: null, blockedDetail: null,
      startedAt: null, completedAt: null, waitingChatId: null, waitingForPersonId: null, branch: null, ...data, createdAt: this.now(),
    }
    this.data.todos[todo.id] = todo
    this.save()
    return todo
  }

  async updateTodo(id: string, data: {
    status?: string; startedAt?: Date | null; completedAt?: Date | null;
    waitingChatId?: string | null; waitingForPersonId?: string | null;
    waitingForTodoIds?: string; blockedReason?: string | null; blockedDetail?: string | null;
    chatId?: string | null; sessionId?: string | null;
    branch?: string | null;
    projectId?: string | null; requirementId?: string | null; codeRepoId?: string | null;
    dueAt?: Date | null;
  }): Promise<DbTodo> {
    const todo = this.data.todos[id]
    if (!todo) throw new Error(`Todo ${id} not found`)
    Object.assign(todo, data)
    this.save()
    return todo
  }

  // ── Person Activity (Worker Engine) ───────────────────────────────────────

  async updatePersonActivity(id: string, data: {
    activityStatus: string; currentActivity?: string | null; isOnline?: boolean; lastSeenAt?: Date
  }): Promise<void> {
    const person = this.data.persons[id]
    if (!person) return
    Object.assign(person, { ...data, updatedAt: this.now() })
    this.save()
  }

  // ── Company ────────────────────────────────────────────────────────────────

  async createCompany(input: CreateCompanyInput): Promise<DbCompany> {
    const now = this.now()
    const company = {
      id: this.id(), name: input.name,
      description: input.description ?? null, industry: input.industry ?? null,
      logoUrl: input.logoUrl ?? null, sharedWorkspacePath: input.sharedWorkspacePath ?? null, status: 'ACTIVE',
      createdAt: now, updatedAt: now,
    }
    this.data.companies[company.id] = company
    this.save()
    return company
  }

  async findCompanies(): Promise<DbCompany[]> {
    return Object.values(this.data.companies)
      .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()) as DbCompany[]
  }

  async findCompany(id: string): Promise<DbCompanyWithMembers | null> {
    const c = this.data.companies[id]
    if (!c) return null
    const members = Object.values(this.data.companyMembers)
      .filter((m: any) => m.companyId === id)
      .sort((a: any, b: any) => new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime())
      .map((m: any) => ({ ...m, person: this.data.persons[m.personId] ?? null }))
    return { ...c, members }
  }

  async updateCompany(id: string, data: UpdateCompanyInput): Promise<DbCompany> {
    const c = this.data.companies[id]
    Object.assign(c, { ...data, updatedAt: this.now() })
    this.save()
    return c
  }

  async deleteCompany(id: string): Promise<void> {
    delete this.data.companies[id]
    for (const [mid, m] of Object.entries(this.data.companyMembers) as any[]) {
      if (m.companyId === id) delete this.data.companyMembers[mid]
    }
    this.save()
  }

  // ── CompanyMember ──────────────────────────────────────────────────────────

  async addMember(input: AddMemberInput): Promise<DbCompanyMember> {
    // 仅检查 (companyId, personId) 唯一; 跨公司唯一规则由 service 层按
    // person.cognitiveType 区分 (AI=1, HUMAN=多).
    const sameCompanyDup = Object.values(this.data.companyMembers)
      .find((m: any) => m.personId === input.personId && m.companyId === input.companyId)
    if (sameCompanyDup) {
      throw new Error(`Person ${input.personId} is already a member of company ${input.companyId}`)
    }

    const member = {
      id: this.id(), companyId: input.companyId, personId: input.personId,
      role: input.role, title: input.title ?? null, workspacePath: input.workspacePath ?? null, joinedAt: this.now(),
    }
    this.data.companyMembers[member.id] = member
    this.save()
    return member
  }

  async updateMember(id: string, data: { role?: string; title?: string; workspacePath?: string }): Promise<DbCompanyMember> {
    const m = this.data.companyMembers[id]
    Object.assign(m, data)
    this.save()
    return m
  }

  async removeMember(id: string): Promise<void> {
    delete this.data.companyMembers[id]
    this.save()
  }

  async findMember(companyId: string, personId: string): Promise<DbCompanyMember | null> {
    return Object.values(this.data.companyMembers)
      .find((m: any) => m.companyId === companyId && m.personId === personId) as DbCompanyMember | null ?? null
  }

  async findMemberById(id: string): Promise<DbCompanyMember | null> {
    return this.data.companyMembers[id] ?? null
  }

  async findPersonCompanies(personId: string): Promise<DbCompanyMember[]> {
    return Object.values(this.data.companyMembers)
      .filter((m: any) => m.personId === personId) as DbCompanyMember[]
  }

  async findCompanyGroupChat(companyId: string): Promise<DbChatWithDetails | null> {
    const chat = Object.values(this.data.chats).find((c: any) => c.companyId === companyId)
    if (!chat) return null
    return this.attachChatDetails(chat)
  }

  // ── Workspace collaboration ────────────────────────────────────────────────

  async createWorkspaceSnapshot(input: CreateWorkspaceSnapshotInput): Promise<DbWorkspaceSnapshot> {
    const row = {
      id: this.id(),
      companyId: input.companyId,
      personId: input.personId,
      refName: input.refName,
      baseSnapshotId: input.baseSnapshotId ?? null,
      createdAt: this.now(),
    }
    this.data.workspaceSnapshots[row.id] = row
    this.save()
    return row
  }

  async findLatestWorkspaceSnapshot(companyId: string, refName: string): Promise<DbWorkspaceSnapshot | null> {
    const rows = Object.values(this.data.workspaceSnapshots)
      .filter((s: any) => s.companyId === companyId && s.refName === refName)
      .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    return (rows[0] as DbWorkspaceSnapshot) ?? null
  }

  async createWorkspaceCommit(input: CreateWorkspaceCommitInput): Promise<DbWorkspaceCommit> {
    const row = {
      id: this.id(),
      companyId: input.companyId,
      personId: input.personId,
      projectPath: input.projectPath,
      branch: input.branch,
      message: input.message,
      changedFiles: JSON.stringify(input.changedFiles ?? []),
      taskId: input.taskId,
      createdAt: this.now(),
    }
    this.data.workspaceCommits[row.id] = row
    this.save()
    return row
  }

  async findWorkspaceCommitsByBranch(companyId: string, personId: string, branch: string): Promise<DbWorkspaceCommit[]> {
    return Object.values(this.data.workspaceCommits)
      .filter((c: any) => c.companyId === companyId && c.personId === personId && c.branch === branch)
      .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()) as DbWorkspaceCommit[]
  }

  async createWorkspacePushRequest(input: CreateWorkspacePushRequestInput): Promise<DbWorkspacePushRequest> {
    const row = {
      id: this.id(),
      companyId: input.companyId,
      personId: input.personId,
      projectId: input.projectId ?? null,
      codeRepoId: input.codeRepoId ?? null,
      projectPath: input.projectPath,
      sourceBranch: input.sourceBranch,
      targetRef: input.targetRef,
      taskId: input.taskId ?? null,
      summary: input.summary,
      status: 'open',
      reviewComment: null,
      reviewedByPersonId: null,
      reviewedAt: null,
      mergedByPersonId: null,
      mergedAt: null,
      createdAt: this.now(),
    }
    this.data.workspacePushRequests[row.id] = row
    this.save()
    return row
  }

  async listWorkspacePushRequests(companyId: string, status?: string): Promise<DbWorkspacePushRequest[]> {
    return Object.values(this.data.workspacePushRequests)
      .filter((pr: any) => pr.companyId === companyId)
      .filter((pr: any) => (status ? pr.status === status : true))
      .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()) as DbWorkspacePushRequest[]
  }

  async listAllWorkspacePushRequests(filter?: { companyId?: string; status?: string; projectPath?: string; personId?: string; projectId?: string; sourceBranch?: string }): Promise<DbWorkspacePushRequest[]> {
    return Object.values(this.data.workspacePushRequests)
      .filter((pr: any) => (filter?.companyId ? pr.companyId === filter.companyId : true))
      .filter((pr: any) => (filter?.status ? pr.status === filter.status : true))
      .filter((pr: any) => (filter?.projectPath ? pr.projectPath === filter.projectPath : true))
      .filter((pr: any) => (filter?.personId ? pr.personId === filter.personId : true))
      .filter((pr: any) => (filter?.projectId ? pr.projectId === filter.projectId : true))
      .filter((pr: any) => (filter?.sourceBranch ? pr.sourceBranch === filter.sourceBranch : true))
      .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()) as DbWorkspacePushRequest[]
  }

  async findWorkspacePushRequest(id: string): Promise<DbWorkspacePushRequest | null> {
    return this.data.workspacePushRequests[id] ?? null
  }

  async updateWorkspacePushRequest(
    id: string,
    data: Partial<{
      status: string
      reviewComment: string | null
      reviewedByPersonId: string | null
      reviewedAt: Date | null
      mergedByPersonId: string | null
      mergedAt: Date | null
    }>,
  ): Promise<DbWorkspacePushRequest> {
    const row = this.data.workspacePushRequests[id]
    Object.assign(row, data)
    this.save()
    return row
  }

  async createWorkspaceReview(data: {
    companyId: string
    pushRequestId: string
    reviewerPersonId: string
    decision: string
    comment?: string | null
  }): Promise<DbWorkspaceReview> {
    const row = {
      id: this.id(),
      companyId: data.companyId,
      pushRequestId: data.pushRequestId,
      reviewerPersonId: data.reviewerPersonId,
      decision: data.decision,
      comment: data.comment ?? null,
      createdAt: this.now(),
    }
    this.data.workspaceReviews[row.id] = row
    this.save()
    return row
  }

  async listWorkspaceReviews(pushRequestId: string): Promise<DbWorkspaceReview[]> {
    return Object.values(this.data.workspaceReviews)
      .filter((r: any) => r.pushRequestId === pushRequestId)
      .sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) as DbWorkspaceReview[]
  }

  // ── Chat ───────────────────────────────────────────────────────────────────

  async findDirectChat(personAId: string, personBId: string): Promise<DbChat | null> {
    const chats = Object.values(this.data.chats).filter((c: any) => c.type === 'direct')
    for (const chat of chats as any[]) {
      const parts = Object.values(this.data.chatParticipants).filter((p: any) => p.chatId === chat.id)
      const ids = parts.map((p: any) => p.personId)
      if (ids.includes(personAId) && ids.includes(personBId) && ids.length === 2) return chat as DbChat
    }
    return null
  }

  async createChat(input: CreateChatInput): Promise<DbChatWithDetails> {
    const now = this.now()
    const chat = {
      id: this.id(),
      type: input.type,
      name: input.name ?? null,
      companyId: input.companyId ?? null,
      projectId: input.projectId ?? null,
      createdAt: now,
      updatedAt: now,
    }
    this.data.chats[chat.id] = chat

    const participants = input.participantIds.map((pid, i) => {
      const p = { id: this.id(), chatId: chat.id, personId: pid, role: i === 0 ? 'admin' : 'member', joinedAt: now }
      this.data.chatParticipants[p.id] = p
      return { ...p, person: this.data.persons[pid] }
    })

    let sessions: any[] = []
    if (input.type === 'direct' && input.initialSessionTopic) {
      const s = {
        id: this.id(),
        chatId: chat.id,
        topic: input.initialSessionTopic,
        status: 'active',
        createdByPersonId: input.createdByPersonId,
        projectId: input.initialSessionProjectId ?? null,
        createdAt: now,
        closedAt: null,
      }
      this.data.chatSessions[s.id] = s
      sessions = [s]
    }

    this.save()
    return { ...chat, participants, sessions, messages: [] }
  }

  async findChat(id: string): Promise<DbChatWithDetails | null> {
    const chat = this.data.chats[id]
    if (!chat) return null
    return this.attachChatDetails(chat)
  }

  async listChats(personId?: string): Promise<DbChatWithDetails[]> {
    let chats = Object.values(this.data.chats) as any[]
    if (personId) {
      const myIds = new Set(Object.values(this.data.chatParticipants).filter((p: any) => p.personId === personId).map((p: any) => p.chatId))
      chats = chats.filter((c: any) => myIds.has(c.id))
    }
    return chats.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()).map(c => this.attachChatDetails(c))
  }

  async updateChat(id: string, data: { name?: string; type?: string; projectId?: string | null }): Promise<DbChat> {
    const c = this.data.chats[id]
    Object.assign(c, {
      ...(data.name !== undefined && { name: data.name }),
      ...(data.type !== undefined && { type: data.type }),
      ...(data.projectId !== undefined && { projectId: data.projectId }),
      updatedAt: this.now(),
    })
    this.save()
    return c
  }

  async addChatParticipant(chatId: string, personId: string, role = 'member'): Promise<DbChatParticipant> {
    const p = { id: this.id(), chatId, personId, role, joinedAt: this.now() }
    this.data.chatParticipants[p.id] = p
    this.save()
    return p
  }

  async removeChatParticipant(chatId: string, personId: string): Promise<void> {
    for (const [id, p] of Object.entries(this.data.chatParticipants) as any[]) {
      if (p.chatId === chatId && p.personId === personId) { delete this.data.chatParticipants[id]; break }
    }
    this.save()
  }

  async findChatParticipant(chatId: string, personId: string): Promise<DbChatParticipant | null> {
    return Object.values(this.data.chatParticipants).find((p: any) => p.chatId === chatId && p.personId === personId) as DbChatParticipant | null ?? null
  }

  async createChatSession(data: { chatId: string; topic: string; createdByPersonId: string; projectId?: string | null }): Promise<DbChatSession> {
    const s = {
      id: this.id(),
      chatId: data.chatId,
      topic: data.topic,
      createdByPersonId: data.createdByPersonId,
      projectId: data.projectId ?? null,
      status: 'active',
      createdAt: this.now(),
      closedAt: null,
    }
    this.data.chatSessions[s.id] = s
    this.save()
    return s
  }

  async findChatSessions(chatId: string): Promise<DbChatSession[]> {
    return Object.values(this.data.chatSessions).filter((s: any) => s.chatId === chatId).sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) as DbChatSession[]
  }

  async updateChatSession(sessionId: string, data: { topic?: string; projectId?: string | null }): Promise<DbChatSession> {
    const s = this.data.chatSessions[sessionId]
    if (!s) throw new Error(`ChatSession ${sessionId} not found`)
    Object.assign(s, {
      ...(data.topic !== undefined && { topic: data.topic }),
      ...(data.projectId !== undefined && { projectId: data.projectId }),
    })
    this.save()
    return s
  }

  async closeChatSession(sessionId: string): Promise<DbChatSession> {
    const s = this.data.chatSessions[sessionId]
    Object.assign(s, { status: 'closed', closedAt: this.now() })
    this.save()
    return s
  }

  async createChatMessage(input: CreateChatMessageInput): Promise<DbChatMessage> {
    const msg = {
      id: this.id(), chatId: input.chatId, sessionId: input.sessionId ?? null,
      fromPersonId: input.fromPersonId, toPersonId: input.toPersonId ?? null,
      content: input.content, intent: input.intent ?? null,
      mentionedIds: JSON.stringify(input.mentionedIds ?? []),
      relayDepth: input.relayDepth ?? 0, metadata: input.metadata ?? null,
      createdAt: this.now(),
    }
    this.data.chatMessages[msg.id] = msg
    this.save()
    return msg
  }

  async findChatMessages(chatId: string, opts?: { sessionId?: string; limit?: number; offset?: number }): Promise<DbChatMessage[]> {
    let msgs = Object.values(this.data.chatMessages)
      .filter((m: any) => m.chatId === chatId && (opts?.sessionId === undefined || m.sessionId === opts.sessionId))
      .sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) as DbChatMessage[]
    const offset = opts?.offset ?? 0
    const end = msgs.length - offset
    if (end <= 0) return []
    const limit = opts?.limit ?? end
    return msgs.slice(Math.max(0, end - limit), end)
  }

  async countChatMessages(chatId: string, sessionId?: string): Promise<number> {
    return Object.values(this.data.chatMessages).filter((m: any) => m.chatId === chatId && (sessionId === undefined || m.sessionId === sessionId)).length
  }

  async findChatsByProjectId(projectId: string): Promise<DbChat[]> {
    return Object.values(this.data.chats)
      .filter((c: any) => c.projectId === projectId)
      .sort((a: any, b: any) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()) as DbChat[]
  }

  async touchChat(id: string): Promise<void> {
    if (this.data.chats[id]) { this.data.chats[id].updatedAt = this.now(); this.save() }
  }

  async clearAllCompanies(): Promise<void> {
    this.data.companies = {}
    this.data.companyMembers = {}
    this.save()
  }

  private attachChatDetails(chat: any): DbChatWithDetails {
    const participants = Object.values(this.data.chatParticipants)
      .filter((p: any) => p.chatId === chat.id)
      .sort((a: any, b: any) => new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime())
      .map((p: any) => ({ ...p, person: this.data.persons[p.personId] ?? null }))
    const sessions = Object.values(this.data.chatSessions)
      .filter((s: any) => s.chatId === chat.id)
      .sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    const messages = Object.values(this.data.chatMessages)
      .filter((m: any) => m.chatId === chat.id)
      .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 1)
    return { ...chat, participants, sessions, messages } as DbChatWithDetails
  }

  // ── Tool management ───────────────────────────────────────────────────────

  async findTools(): Promise<DbTool[]> {
    return Object.values(this.data.tools) as DbTool[]
  }

  async findToolById(id: string): Promise<DbTool | null> {
    // In FileStore id === handler
    return (this.data.tools[id] as DbTool) ?? null
  }

  async findToolByHandler(handler: string): Promise<DbTool | null> {
    return (this.data.tools[handler] as DbTool) ?? null
  }

  async upsertToolByHandler(data: UpsertToolInput): Promise<DbTool> {
    const existing = this.data.tools[data.handler]
    if (existing) return existing as DbTool
    const now = this.now()
    const tool: DbTool = {
      id: data.handler,
      name: data.name, type: data.type, description: data.description,
      version: data.version ?? '1.0.0', handler: data.handler,
      handlerType: data.handlerType ?? 'builtin',
      handlerUrl: data.handlerUrl ?? null,
      inputSchema: JSON.stringify(data.inputSchema ?? {}),
      outputSchema: JSON.stringify(data.outputSchema ?? {}),
      configSchema: JSON.stringify(data.configSchema ?? {}),
      config: JSON.stringify(data.config ?? {}),
      enabled: data.enabled ?? true,
      builtIn: data.builtIn ?? true,
      createdAt: now, updatedAt: now,
    }
    this.data.tools[data.handler] = tool
    this.save()
    return tool
  }

  async createTool(data: UpsertToolInput): Promise<DbTool> {
    return this.upsertToolByHandler({ ...data, builtIn: false })
  }

  async updateToolById(id: string, data: Partial<UpsertToolInput>): Promise<DbTool> {
    const tool = this.data.tools[id]
    if (!tool) throw new Error(`Tool ${id} not found`)
    if (data.name !== undefined) tool.name = data.name
    if (data.description !== undefined) tool.description = data.description
    if (data.enabled !== undefined) tool.enabled = data.enabled
    if (data.handlerUrl !== undefined) tool.handlerUrl = data.handlerUrl
    if (data.config !== undefined) tool.config = JSON.stringify(data.config)
    tool.updatedAt = this.now()
    this.save()
    return tool as DbTool
  }

  async deleteToolById(id: string): Promise<void> {
    delete this.data.tools[id]
    this.save()
  }

  // ── Tool authorization ────────────────────────────────────────────────────

  async findPersonToolAuths(personId: string): Promise<Array<DbPersonToolAuth & { tool: DbTool }>> {
    return (Object.values(this.data.toolAuths) as any[])
      .filter((a: any) => a.personId === personId)
      .map((a: any) => {
        const tool = this.data.tools[a.toolId] as DbTool | undefined
        if (!tool) return null
        return { ...a, tool }
      })
      .filter(Boolean) as Array<DbPersonToolAuth & { tool: DbTool }>
  }

  async getPersonToolAuth(personId: string, toolId: string): Promise<DbPersonToolAuth | null> {
    const key = `${personId}:${toolId}`
    return (this.data.toolAuths[key] as DbPersonToolAuth) ?? null
  }

  async upsertPersonToolAuth(personId: string, toolId: string, config: Record<string, unknown>): Promise<void> {
    const key = `${personId}:${toolId}`
    const now = this.now()
    const existing = this.data.toolAuths[key]
    if (existing) {
      existing.config = JSON.stringify(config)
      existing.updatedAt = now
    } else {
      this.data.toolAuths[key] = {
        id: this.id(), personId, toolId, config: JSON.stringify(config),
        createdAt: now, updatedAt: now,
      }
    }
    this.save()
  }

  async deletePersonToolAuth(personId: string, toolId: string): Promise<void> {
    const key = `${personId}:${toolId}`
    delete this.data.toolAuths[key]
    this.save()
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private attachRelations(p: any): DbPersonWithRelations {
    return {
      ...p,
      cognition: this.data.cognitions[p.id] ?? null,
    }
  }

  private buildCognitionRow(personId: string, src: CognitionCreateInput) {
    return {
      id: this.id(), personId, updatedAt: this.now(),
      mode: src.mode, modelSource: src.modelSource ?? 'personal',
      llmProvider: src.llmProvider ?? null, llmModel: src.llmModel ?? null,
      llmToken: src.llmToken ?? null, llmTokenOwnerId: null,
      customBaseUrl: src.customBaseUrl ?? null, customAuthToken: src.customAuthToken ?? null, customModelAlias: src.customModelAlias ?? null,
      customSkipSsl: src.customSkipSsl ?? false, customBypassProxy: src.customBypassProxy ?? false,
      customNoProxy: src.customNoProxy ?? null, llmTimeoutMs: src.llmTimeoutMs ?? null, llmMaxTokens: src.llmMaxTokens ?? null,
      watchProvider: src.watchProvider ?? null, watchModel: src.watchModel ?? null,
      watchToken: src.watchToken ?? null, watchBaseUrl: src.watchBaseUrl ?? null,
      ruleConfig: src.ruleConfig ?? null,
      // Phase E2: Embedding config
      embeddingProvider: src.embeddingProvider ?? null,
      embeddingModel: src.embeddingModel ?? null,
      embeddingToken: src.embeddingToken ?? null,
      embeddingBaseUrl: src.embeddingBaseUrl ?? null,
    }
  }

  private buildUpdateFields(update: CognitionUpdateInput) {
    const fields: Record<string, unknown> = {}
    const keys: (keyof CognitionUpdateInput)[] = [
      'mode', 'modelSource', 'llmProvider', 'llmModel', 'llmToken', 'ruleConfig',
      'customBaseUrl', 'customAuthToken', 'customModelAlias', 'customSkipSsl', 'customBypassProxy', 'customNoProxy', 'llmTimeoutMs', 'llmMaxTokens',
      'watchProvider', 'watchModel', 'watchToken', 'watchBaseUrl',
      // Phase E2
      'embeddingProvider', 'embeddingModel', 'embeddingToken', 'embeddingBaseUrl',
    ]
    for (const k of keys) {
      if (update[k] !== undefined) fields[k] = update[k]
    }
    return fields
  }

  // ── Episodic Memory stubs (Phase E2) ───────────────────────────────────────
  // FileStore has no vector engine; memory features gracefully degrade.

  async isVectorAvailable(): Promise<boolean> {
    return false
  }

  async createEpisodicMemory(input: CreateEpisodicMemoryInput): Promise<DbEpisodicMemory> {
    const record: DbEpisodicMemory = {
      id: this.id(),
      personId: input.personId,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      chatId: input.chatId ?? null,
      summary: input.summary,
      importance: input.importance ?? 0.5,
      accessCount: 0,
      accessedAt: null,
      createdAt: this.now(),
    }
    this.data.episodicMemories[record.id] = record
    this.save()
    return record
  }

  async searchEpisodicMemoriesByVector(
    _personId: string,
    _embedding: number[],
    _topK = 5,
  ): Promise<DbEpisodicMemory[]> {
    // No vector engine in FileStore; return empty
    return []
  }

  async findEpisodicMemories(personId: string, limit = 20): Promise<DbEpisodicMemory[]> {
    return Object.values(this.data.episodicMemories)
      .filter((m: any) => m.personId === personId)
      .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit) as DbEpisodicMemory[]
  }

  // ── Reflection (Phase E3) ──────────────────────────────────────────────────

  async createReflectionRecord(input: CreateReflectionRecordInput): Promise<DbReflectionRecord> {
    const record: DbReflectionRecord = {
      id:          this.id(),
      personId:    input.personId,
      sourceType:  input.sourceType,
      sourceId:    input.sourceId,
      chatId:      input.chatId ?? null,
      summary:     input.summary,
      insights:    JSON.stringify(input.insights),
      rawOutput:   input.rawOutput ?? null,
      createdAt:   this.now(),
    }
    this.data.reflectionRecords[record.id] = record
    this.save()
    return record
  }

  async findReflectionRecords(personId: string, limit = 20): Promise<DbReflectionRecord[]> {
    return Object.values(this.data.reflectionRecords)
      .filter((r: any) => r.personId === personId)
      .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit) as DbReflectionRecord[]
  }

  // ── Project stubs (Phase P1 — FileStore 暂不支持，返回空/抛出) ──────────────

  async createProject(input: import('./types').CreateProjectInput): Promise<import('./types').DbProject> {
    const now = this.now()
    const rec: import('./types').DbProject = { id: this.id(), companyId: input.companyId, name: input.name, description: input.description ?? null, status: 'active', createdByPersonId: input.createdByPersonId, createdAt: now, updatedAt: now }
    ;(this.data as any).projects = (this.data as any).projects ?? {}
    ;(this.data as any).projects[rec.id] = rec
    this.save(); return rec
  }

  async findProjects(companyId: string, status?: string): Promise<import('./types').DbProject[]> {
    const all = Object.values((this.data as any).projects ?? {}) as import('./types').DbProject[]
    return all.filter((p) => p.companyId === companyId && (!status || p.status === status)).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  }

  async findProject(id: string): Promise<import('./types').DbProject | null> {
    return ((this.data as any).projects ?? {})[id] ?? null
  }

  async updateProject(id: string, data: { name?: string; description?: string; status?: string; archiveTagName?: string | null }): Promise<import('./types').DbProject> {
    const p = ((this.data as any).projects ?? {})[id]
    if (!p) throw new Error(`Project ${id} not found`)
    Object.assign(p, data, { updatedAt: this.now() })
    this.save(); return p
  }

  async deleteProject(id: string): Promise<void> {
    delete ((this.data as any).projects ?? {})[id]
    this.save()
  }

  // M0.5: ProjectDocument / PersonalProjectCopy / PersonalDocument 已删除
  // (git 单轨制,所有项目内容存于文件系统;通过 listProjectFiles 等 API 操作)

  // ── BehaviorLog (M2.5) ───────────────────────────────────────────────────

  async createBehaviorLog(input: { personId: string; behaviorType: string; triggeredBy: string; result?: string | null }): Promise<void> {
    const slot = ((this.data as any).behaviorLogs ??= {} as Record<string, any>)
    const log = {
      id: this.id(),
      personId: input.personId,
      behaviorType: input.behaviorType,
      triggeredBy: input.triggeredBy,
      result: input.result ?? null,
      executedAt: this.now(),
    }
    slot[log.id] = log
    this.save()
  }

  async findBehaviorLogs(personId: string, limit = 50) {
    const all = Object.values(((this.data as any).behaviorLogs ?? {})) as any[]
    return all
      .filter((l) => l.personId === personId)
      .sort((a, b) => new Date(b.executedAt).getTime() - new Date(a.executedAt).getTime())
      .slice(0, limit)
  }

  async findBehaviorLogsByPersonIds(personIds: string[], limit = 30) {
    if (personIds.length === 0) return []
    const set = new Set(personIds)
    const all = Object.values(((this.data as any).behaviorLogs ?? {})) as any[]
    return all
      .filter((l) => set.has(l.personId))
      .sort((a, b) => new Date(b.executedAt).getTime() - new Date(a.executedAt).getTime())
      .slice(0, limit)
  }

  // ── Company-level Tool authorization (M2.5) ─────────────────────────────

  async upsertCompanyToolAuth(companyId: string, toolId: string, config: Record<string, unknown>): Promise<void> {
    const slot = ((this.data as any).companyToolAuths ??= {} as Record<string, any>)
    const key = `${companyId}:${toolId}`
    const now = this.now()
    const existing = slot[key]
    if (existing) {
      existing.config = JSON.stringify(config)
      existing.updatedAt = now
    } else {
      slot[key] = { companyId, toolId, config: JSON.stringify(config), grantedAt: now }
    }
    this.save()
  }

  async deleteCompanyToolAuth(companyId: string, toolId: string): Promise<void> {
    const slot = ((this.data as any).companyToolAuths ?? {}) as Record<string, any>
    delete slot[`${companyId}:${toolId}`]
    this.save()
  }

  async findCompanyToolAuths(companyId: string) {
    const all = Object.values(((this.data as any).companyToolAuths ?? {})) as any[]
    return all
      .filter((a) => a.companyId === companyId)
      .map((a) => {
        const tool = (this.data as any).tools?.[a.toolId] ?? { id: a.toolId, name: a.toolId, handler: a.toolId, type: 'config', description: 'system config', configSchema: '{}' }
        return { companyId: a.companyId, toolId: a.toolId, config: a.config, grantedAt: a.grantedAt, tool }
      })
      .filter(Boolean) as any[]
  }

  // ── PersonRelationship (M4.1) ─────────────────────────────────────────

  async bumpRelationship(fromPersonId: string, toPersonId: string, trustDelta: number): Promise<void> {
    if (fromPersonId === toPersonId) return
    const slot = ((this.data as any).personRelationships ??= {} as Record<string, any>)
    const key = `${fromPersonId}:${toPersonId}`
    const now = this.now()
    const existing = slot[key]
    if (existing) {
      existing.trustScore = Math.max(-100, Math.min(100, (existing.trustScore ?? 0) + trustDelta))
      existing.collaborationCount = (existing.collaborationCount ?? 0) + 1
      existing.lastInteractionAt = now
      existing.updatedAt = now
    } else {
      slot[key] = {
        id: this.id(),
        fromPersonId, toPersonId,
        trustScore: Math.max(-100, Math.min(100, trustDelta)),
        collaborationCount: 1,
        lastInteractionAt: now, notes: null,
        createdAt: now, updatedAt: now,
      }
    }
    this.save()
  }

  async findRelationship(fromPersonId: string, toPersonId: string) {
    const r = ((this.data as any).personRelationships ?? {})[`${fromPersonId}:${toPersonId}`]
    return r ? this.shapeRel(r) : null
  }

  async findRelationshipsForPerson(fromPersonId: string) {
    const slot = (this.data as any).personRelationships ?? {}
    return Object.values(slot)
      .filter((r: any) => r.fromPersonId === fromPersonId)
      .map((r: any) => this.shapeRel(r))
  }

  private shapeRel(r: any) {
    return {
      fromPersonId: r.fromPersonId,
      toPersonId: r.toPersonId,
      trustScore: r.trustScore ?? 0,
      collaborationCount: r.collaborationCount ?? 0,
      lastInteractionAt: r.lastInteractionAt ?? null,
      notes: r.notes ?? null,
    }
  }

  // ── M5.3 Phase 1: CodeRepo / ProjectRepo / Requirement (FileStore) ────

  async createCodeRepo(input: any) {
    const slot = ((this.data as any).codeRepos ??= {} as Record<string, any>)
    const id = this.id()
    const now = this.now()
    const row = {
      id, companyId: input.companyId, name: input.name,
      description: input.description ?? null,
      kind: input.kind ?? 'project',
      bareRepoPath: input.bareRepoPath,
      defaultBranch: input.defaultBranch ?? 'main',
      status: 'active',
      createdByPersonId: input.createdByPersonId,
      createdAt: now, updatedAt: now,
    }
    slot[id] = row
    this.save()
    return row
  }

  async findCodeRepo(id: string) {
    return ((this.data as any).codeRepos ?? {})[id] ?? null
  }

  async findCodeReposByCompany(companyId: string, filter?: { kind?: string; status?: string }) {
    const all = Object.values(((this.data as any).codeRepos ?? {})) as any[]
    return all.filter(r => r.companyId === companyId
      && (!filter?.kind   || r.kind === filter.kind)
      && (!filter?.status || r.status === filter.status))
  }

  async updateCodeRepo(id: string, patch: any) {
    const slot = ((this.data as any).codeRepos ?? {})
    const row = slot[id]
    if (!row) throw new Error(`CodeRepo ${id} not found`)
    Object.assign(row, patch, { updatedAt: this.now() })
    this.save()
    return row
  }

  async deleteCodeRepo(id: string) {
    const slot = ((this.data as any).codeRepos ?? {})
    delete slot[id]
    this.save()
  }

  async addProjectRepo(projectId: string, codeRepoId: string, role: string | null = null) {
    const slot = ((this.data as any).projectRepos ??= {} as Record<string, any>)
    const key = `${projectId}:${codeRepoId}`
    if (slot[key]) return slot[key]
    const row = {
      id: this.id(), projectId, codeRepoId, role,
      addedAt: this.now(),
    }
    slot[key] = row
    this.save()
    return row
  }

  async removeProjectRepo(projectId: string, codeRepoId: string) {
    const slot = ((this.data as any).projectRepos ?? {})
    delete slot[`${projectId}:${codeRepoId}`]
    this.save()
  }

  async findProjectRepos(projectId: string) {
    const all = Object.values(((this.data as any).projectRepos ?? {})) as any[]
    return all.filter(r => r.projectId === projectId)
  }

  async findProjectsByCodeRepo(codeRepoId: string) {
    const all = Object.values(((this.data as any).projectRepos ?? {})) as any[]
    return all.filter(r => r.codeRepoId === codeRepoId)
  }

  async createRequirement(input: any) {
    const slot = ((this.data as any).requirements ??= {} as Record<string, any>)
    const id = this.id()
    const now = this.now()
    const row = {
      id,
      companyId: input.companyId,
      projectId: input.projectId ?? null,
      codeRepoId: input.codeRepoId ?? null,
      title: input.title,
      description: input.description ?? null,
      status: input.status ?? 'planning',
      assigneePersonId: input.assigneePersonId ?? null,
      createdByPersonId: input.createdByPersonId,
      createdAt: now, updatedAt: now,
      completedAt: null,
    }
    slot[id] = row
    this.save()
    return row
  }

  async findRequirement(id: string) {
    return ((this.data as any).requirements ?? {})[id] ?? null
  }

  async findRequirements(filter: any) {
    const all = Object.values(((this.data as any).requirements ?? {})) as any[]
    return all.filter(r => r.companyId === filter.companyId
      && (filter.projectId === undefined  || r.projectId === filter.projectId)
      && (!filter.codeRepoId        || r.codeRepoId === filter.codeRepoId)
      && (!filter.assigneePersonId  || r.assigneePersonId === filter.assigneePersonId)
      && (!filter.status            || r.status === filter.status))
  }

  async updateRequirement(id: string, patch: any) {
    const slot = ((this.data as any).requirements ?? {})
    const row = slot[id]
    if (!row) throw new Error(`Requirement ${id} not found`)
    Object.assign(row, patch, { updatedAt: this.now() })
    this.save()
    return row
  }

  async deleteRequirement(id: string) {
    const slot = ((this.data as any).requirements ?? {})
    delete slot[id]
    this.save()
  }

  // ─── M5.x: 公司共有 LLM 配置 (file.store 走简易 JSON map) ──────────────

  async createCompanyLLMConfig(input: any) {
    const slot = ((this.data as any).companyLLMConfigs ??= {})
    const id = this.id()
    const row = {
      id, companyId: input.companyId, label: input.label, provider: input.provider, model: input.model,
      token: input.token ?? null, baseUrl: input.baseUrl ?? null, authToken: input.authToken ?? null,
      skipSsl: input.skipSsl ?? false, bypassProxy: input.bypassProxy ?? false, noProxy: input.noProxy ?? null,
      timeoutMs: input.timeoutMs ?? null, maxTokens: input.maxTokens ?? null, notes: input.notes ?? null,
      createdAt: this.now(), updatedAt: this.now(),
    }
    slot[id] = row
    this.save()
    return row
  }

  async findCompanyLLMConfig(id: string) {
    return ((this.data as any).companyLLMConfigs ?? {})[id] ?? null
  }

  async findCompanyLLMConfigsByCompany(companyId: string) {
    const all = (this.data as any).companyLLMConfigs ?? {}
    return Object.values(all).filter((r: any) => r?.companyId === companyId) as any
  }

  async updateCompanyLLMConfig(id: string, patch: any) {
    const slot = ((this.data as any).companyLLMConfigs ?? {})
    const row = slot[id]
    if (!row) throw new Error(`CompanyLLMConfig ${id} not found`)
    Object.assign(row, patch, { updatedAt: this.now() })
    this.save()
    return row
  }

  async deleteCompanyLLMConfig(id: string) {
    const slot = ((this.data as any).companyLLMConfigs ?? {})
    delete slot[id]
    this.save()
  }

  async findPersonsReferencingLLMConfig(configId: string) {
    const cogs = Object.values((this.data as any).cognitions ?? {}) as any[]
    const persons = (this.data as any).persons ?? {}
    return cogs
      .filter(c => c?.companyLlmConfigId === configId)
      .map(c => ({ personId: c.personId, personName: persons[c.personId]?.name ?? c.personId }))
  }
  async clearAllChats(): Promise<void> {
    this.data.chats = {}
    this.data.chatParticipants = {}
    this.data.chatSessions = {}
    this.data.chatMessages = {}
    this.save()
  }

  async clearAllPersons(): Promise<void> {
    this.data.persons = {}
    this.data.cognitions = {}
    this.data.todos = {}
    this.save()
  }

  async countUnreadMessages(chatId: string, since: Date, excludeFromPersonId: string): Promise<number> {
    return Object.values(this.data.chatMessages).filter(
      (m: any) => m.chatId === chatId && m.fromPersonId !== excludeFromPersonId && new Date(m.createdAt) > since,
    ).length
  }

  async findTodosByChatId(chatId: string): Promise<DbTodo[]> {
    return Object.values(this.data.todos)
      .filter((t: any) => t.chatId === chatId) as DbTodo[]
  }

  async markChatAsRead(chatId: string, personId: string): Promise<void> {
    const p = Object.values(this.data.chatParticipants).find(
      (p: any) => p.chatId === chatId && p.personId === personId,
    ) as any
    if (p) { p.lastReadAt = this.now(); this.save() }
  }

  async findChildTodos(parentTodoId: string): Promise<DbTodo[]> {
    return Object.values(this.data.todos)
      .filter((t: any) => t.parentTodoId === parentTodoId)
      .sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) as DbTodo[]
  }

  async findCoordinationGroupChat(parentTodoId: string): Promise<DbChatWithDetails | null> {
    const prefix = `_coord:${parentTodoId}`
    const chat = Object.values(this.data.chats).find(
      (c: any) => c?.type === 'group' && typeof c?.name === 'string' && c.name.startsWith(prefix),
    ) as any
    return chat ? this.attachChatDetails(chat) : null
  }

}
