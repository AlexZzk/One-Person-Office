// ─── DB row types (mirror Prisma schema) ──────────────────────────────────────
// Defined inline to avoid the Prisma + pnpm virtual-store TypeScript resolution
// issue. These must stay in sync with packages/data-access/prisma/schema.prisma.

export type DbPerson = {
  id: string
  cognitiveType: string
  status: string
  isTransferable: boolean
  name: string
  role: string
  avatarAssetId: string | null
  backstory: string | null
  personality: string   // JSON string
  values: string        // JSON string
  communicationStyle: string | null
  activityStatus: string
  currentActivity: string | null
  isOnline: boolean
  lastSeenAt: Date | null
  locationX: number | null
  locationY: number | null
  locationRoomId: string | null
  episodicMemoryNs: string | null
  semanticMemoryNs: string | null
  createdAt: Date
  updatedAt: Date
}

export type DbCognition = {
  id: string
  updatedAt: Date
  mode: string
  modelSource: string
  llmProvider: string | null
  llmModel: string | null
  llmToken: string | null
  llmTokenOwnerId: string | null
  customBaseUrl: string | null
  customModelAlias: string | null
  customSkipSsl: boolean
  customBypassProxy: boolean
  customNoProxy: string | null
  watchProvider: string | null
  watchModel: string | null
  watchToken: string | null
  watchBaseUrl: string | null
  ruleConfig: string | null
  personId: string
}

export type DbSkill = {
  id: string
  name: string
  type: string
  proficiency: number
  description: string | null
  acquiredAt: Date
  updatedAt: Date
  personId: string
}

export type DbTodo = {
  id: string
  personId: string
  title: string
  description: string | null
  priority: number
  status: string
  sourceType: string
  sourceId: string | null
  sourcePersonId: string | null
  interruptable: boolean
  dueAt: Date | null
  createdAt: Date
  startedAt: Date | null
  completedAt: Date | null
}

export type DbConversation = {
  id: string
  personId: string
  sessionId: string
  type: string
  status: string
  createdAt: Date
  updatedAt: Date
}

export type DbMessage = {
  id: string
  conversationId: string
  role: string
  content: string
  intent: string | null
  senderPersonId: string | null
  deliveryMode: string
  createdAt: Date
}

// ─── Company types ────────────────────────────────────────────────────────────

export type DbCompany = {
  id: string
  name: string
  description: string | null
  industry: string | null
  logoUrl: string | null
  status: string
  createdAt: Date
  updatedAt: Date
}

export type DbCompanyMember = {
  id: string
  companyId: string
  personId: string
  role: string
  title: string | null
  joinedAt: Date
}

export type DbCompanyWithMembers = DbCompany & {
  members: Array<DbCompanyMember & { person: DbPerson }>
}

export interface CreateCompanyInput {
  name: string
  description?: string
  industry?: string
  logoUrl?: string
}

export interface UpdateCompanyInput {
  name?: string
  description?: string
  industry?: string
  logoUrl?: string
  status?: string
}

export interface AddMemberInput {
  companyId: string
  personId: string
  role: string
  title?: string
}

// ─── Chat types ───────────────────────────────────────────────────────────────

export type DbChat = {
  id: string
  type: string        // "direct" | "group"
  name: string | null
  createdAt: Date
  updatedAt: Date
}

export type DbChatParticipant = {
  id: string
  chatId: string
  personId: string
  role: string        // "member" | "admin"
  joinedAt: Date
}

export type DbChatSession = {
  id: string
  chatId: string
  topic: string
  status: string      // "active" | "closed"
  createdByPersonId: string
  createdAt: Date
  closedAt: Date | null
}

export type DbChatMessage = {
  id: string
  chatId: string
  sessionId: string | null
  fromPersonId: string
  toPersonId: string | null
  content: string
  intent: string | null
  mentionedIds: string  // JSON string: string[]
  relayDepth: number
  metadata: string | null
  createdAt: Date
}

export type DbChatWithDetails = DbChat & {
  participants: Array<DbChatParticipant & { person: DbPerson }>
  sessions: DbChatSession[]
  messages: DbChatMessage[]
}

export interface CreateChatInput {
  type: 'direct' | 'group'
  name?: string
  participantIds: string[]
  initialSessionTopic?: string  // direct chat 的初始话题
  createdByPersonId: string
}

export interface CreateChatMessageInput {
  chatId: string
  sessionId?: string | null
  fromPersonId: string
  toPersonId?: string | null
  content: string
  intent?: string | null
  mentionedIds?: string[]
  relayDepth?: number
  metadata?: string | null
}

// ─── Composite types ──────────────────────────────────────────────────────────

export type DbPersonWithRelations = DbPerson & {
  skills: DbSkill[]
  cognition: DbCognition | null
}

export type DbConversationWithMessages = DbConversation & {
  messages: DbMessage[]
}

// ─── Input types ──────────────────────────────────────────────────────────────

export interface CreatePersonInput {
  cognitiveType: string
  name: string
  role: string
  avatarAssetId?: string
  backstory?: string
  personality: string
  values: string
  communicationStyle?: string
  skills?: Array<{ name: string; type: string; proficiency: number; description?: string }>
  cognition?: CognitionCreateInput
}

export interface UpdatePersonInput {
  name?: string
  role?: string
  avatarAssetId?: string
  backstory?: string
  personality?: string
  values?: string
  communicationStyle?: string
}

export interface CognitionCreateInput {
  personId: string
  mode: string
  modelSource?: string
  llmProvider?: string
  llmModel?: string
  llmToken?: string
  ruleConfig?: string
  customBaseUrl?: string
  customModelAlias?: string
  customSkipSsl?: boolean
  customBypassProxy?: boolean
  customNoProxy?: string
  watchProvider?: string
  watchModel?: string
  watchToken?: string
  watchBaseUrl?: string
}

export interface CognitionUpdateInput {
  mode?: string
  modelSource?: string
  llmProvider?: string
  llmModel?: string
  llmToken?: string
  ruleConfig?: string
  customBaseUrl?: string
  customModelAlias?: string
  customSkipSsl?: boolean
  customBypassProxy?: boolean
  customNoProxy?: string
  watchProvider?: string
  watchModel?: string
  watchToken?: string
  watchBaseUrl?: string
}
