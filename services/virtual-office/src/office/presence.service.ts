import { Injectable, Logger } from '@nestjs/common'
import {
  AnimationKind,
  MeetingDto,
  MemberPresenceDto,
  PresenceState,
} from './dto/snapshot.dto'
import { SceneAnchor, SceneLayout, SceneRoom } from '../asset/asset-resolver'
import { UpstreamMember } from '../upstream/company.client'
import { UpstreamChat } from '../upstream/person.client'
import { OfficeConfig, PersonAppearance } from '../storage/file.store'

interface ComputeInput {
  members: UpstreamMember[]
  chats: UpstreamChat[]
  layout: SceneLayout
  config: OfficeConfig
  resolveAvatarUri: (bodyAssetId: string) => string
  /** UTC now; 注入便于测试 */
  now?: Date
}

export interface ComputeResult {
  members: MemberPresenceDto[]
  meetings: MeetingDto[]
  /** 服务可能改写了 deskAssignments / personAppearance; 调用方负责持久化 */
  configChanged: boolean
}

const DEFAULT_AVATAR_BODIES = [
  'avatar-casual-male',
  'avatar-casual-female',
  'avatar-formal-suit',
  'avatar-hoodie-dev',
]

/**
 * 位置状态机. 设计见 docs (虚拟办公室设计文档).
 *
 * 输入: 成员列表 + 全部 chats + scene 布局 + OfficeConfig.
 * 输出: 每个成员的渲染态 + 会议室聚合.
 *
 * 决策顺序 (优先级从高到低):
 *   1) offline               → state='offline', 工位空, 头像灰
 *   2) 在活跃 group chat 里  → state='in-meeting', 会议室座位
 *   3) busy / reflecting     → state='at-desk', 工位坐姿
 *   4) 5 分钟内有新建 direct chat 给同事 → state='walking-to'
 *   5) wandering             → state='wandering', 公共区漫步
 *   6) 兜底                  → state='at-desk' idle
 */
@Injectable()
export class PresenceService {
  private readonly logger = new Logger(PresenceService.name)

  compute(input: ComputeInput): ComputeResult {
    const now = input.now ?? new Date()
    let configChanged = false

    // 索引
    const desksAnchors = input.layout.anchors.filter(a => a.kind === 'desk')
    const meetingSeatsByRoom = new Map<string, SceneAnchor[]>()
    for (const a of input.layout.anchors) {
      if (a.kind === 'meeting-seat' && a.roomId) {
        const list = meetingSeatsByRoom.get(a.roomId) ?? []
        list.push(a)
        meetingSeatsByRoom.set(a.roomId, list)
      }
    }
    const wanderPoints = input.layout.anchors.filter(a => a.kind === 'walk-point')
    const meetingRooms = input.layout.rooms.filter(r => r.kind === 'meeting')

    // 1) 给新成员分配 desk / appearance; 清理指向不存在 anchor 的 stale 分配
    //    (老场景 desk-15 在新场景里不存在 → 必须重分配)
    const validDeskIds = new Set(desksAnchors.map(a => a.id))
    for (const [pid, anchorId] of Object.entries(input.config.deskAssignments)) {
      if (!validDeskIds.has(anchorId)) {
        delete input.config.deskAssignments[pid]
        configChanged = true
      }
    }
    const usedDesks = new Set(Object.values(input.config.deskAssignments))
    for (const m of input.members) {
      if (!input.config.deskAssignments[m.personId]) {
        const free = desksAnchors.find(a => !usedDesks.has(a.id))
        if (free) {
          input.config.deskAssignments[m.personId] = free.id
          usedDesks.add(free.id)
          configChanged = true
        }
      }
      const cur = input.config.personAppearance[m.personId]
      // 老 bodyAssetId (例如已删的 avatar-default-male) → 重置到默认池
      const validBody = cur && DEFAULT_AVATAR_BODIES.includes(cur.bodyAssetId)
      if (!cur || !validBody) {
        const idx = simpleHash(m.personId) % DEFAULT_AVATAR_BODIES.length
        input.config.personAppearance[m.personId] = {
          bodyAssetId: DEFAULT_AVATAR_BODIES[idx],
          outfitAssetIds: cur?.outfitAssetIds ?? [],
        }
        configChanged = true
      }
    }

    // 2) 计算"活跃 group chat" → 占用会议室
    const idleTimeoutMs = (input.config.meetingIdleTimeoutMin ?? 10) * 60_000
    const memberIdSet = new Set(input.members.map(m => m.personId))

    // 同一时刻一个 person 不能在两个会议室; 多 chat 时按最近活跃排序, 第一条胜出
    const activeGroupChats = input.chats
      .filter(c => c.type === 'group' && c.lastMessage)
      .filter(c => now.getTime() - new Date(c.lastMessage!.createdAt).getTime() <= idleTimeoutMs)
      .filter(c => c.participants.some(p => memberIdSet.has(p.personId)))
      .sort((a, b) =>
        new Date(b.lastMessage!.createdAt).getTime() - new Date(a.lastMessage!.createdAt).getTime(),
      )

    // chat.id → roomId 稳定映射 (按已分配的房间记忆; 先到先占)
    const chatToRoom = new Map<string, string>()
    const roomOccupied = new Set<string>()
    for (const chat of activeGroupChats) {
      // 选第一个未被占的 meeting room
      const room = meetingRooms.find(r => !roomOccupied.has(r.id))
      if (!room) break
      chatToRoom.set(chat.id, room.id)
      roomOccupied.add(room.id)
    }

    // person → 活跃 group chat (取第一个被映射到房间的)
    const personMeetingChat = new Map<string, UpstreamChat>()
    for (const chat of activeGroupChats) {
      if (!chatToRoom.has(chat.id)) continue
      for (const p of chat.participants) {
        if (memberIdSet.has(p.personId) && !personMeetingChat.has(p.personId)) {
          personMeetingChat.set(p.personId, chat)
        }
      }
    }

    // 3) 1v1 走过去检测 — 最近 5 分钟内 direct chat 有新消息且发送方/接收方是本公司同事
    const walkingTo = new Map<string, string>()  // sender → target personId
    const walkWindowMs = 5 * 60_000
    for (const chat of input.chats) {
      if (chat.type !== 'direct' || !chat.lastMessage) continue
      const dt = now.getTime() - new Date(chat.lastMessage.createdAt).getTime()
      if (dt > walkWindowMs) continue
      const from = chat.lastMessage.fromPersonId
      if (!memberIdSet.has(from)) continue
      // 发送方走向另一参与者
      const other = chat.participants.find(p => p.personId !== from && memberIdSet.has(p.personId))
      if (other) walkingTo.set(from, other.personId)
    }

    // 4) 为每个 member 决策
    const out: MemberPresenceDto[] = []
    // 每个房间内已坐的 seats
    const seatCursor = new Map<string, number>()

    for (const m of input.members) {
      const appearance = input.config.personAppearance[m.personId] ?? {
        bodyAssetId: DEFAULT_AVATAR_BODIES[0],
        outfitAssetIds: [],
      }
      const deskAnchorId = input.config.deskAssignments[m.personId]
      const deskAnchor = desksAnchors.find(a => a.id === deskAnchorId)

      let state: PresenceState = 'at-desk'
      let animation: AnimationKind = 'idle'
      let position = deskAnchor ? { x: deskAnchor.x, y: deskAnchor.y, anchorKind: 'desk', anchorId: deskAnchor.id } : { x: 32, y: 32 }
      let meetingRoomId: string | undefined
      let walkingToPersonId: string | undefined

      // 规则 1: offline
      if (m.activityStatus === 'offline' || !m.isOnline) {
        state = 'offline'
        animation = 'idle'
      }
      // 规则 2: 在活跃会议
      else if (personMeetingChat.has(m.personId)) {
        const chat = personMeetingChat.get(m.personId)!
        const roomId = chatToRoom.get(chat.id)!
        meetingRoomId = roomId
        state = 'in-meeting'
        animation = 'talking'
        const seats = meetingSeatsByRoom.get(roomId) ?? []
        const cursor = seatCursor.get(roomId) ?? 0
        if (seats.length) {
          const seat = seats[cursor % seats.length]
          position = { x: seat.x, y: seat.y, anchorKind: 'meeting-seat', anchorId: seat.id }
          seatCursor.set(roomId, cursor + 1)
        }
      }
      // 规则 3: busy / reflecting → 工位干活
      else if (m.activityStatus === 'busy' || m.activityStatus === 'reflecting') {
        state = 'at-desk'
        animation = m.activityStatus === 'reflecting' ? 'idle' : 'typing'
      }
      // 规则 4: 1v1 走过去
      else if (walkingTo.has(m.personId)) {
        walkingToPersonId = walkingTo.get(m.personId)!
        const target = input.members.find(x => x.personId === walkingToPersonId)
        const targetDesk = target ? desksAnchors.find(a => a.id === input.config.deskAssignments[target.personId]) : null
        if (targetDesk) {
          // 站到目标工位旁边 (右侧偏移 40px)
          position = { x: targetDesk.x + 40, y: targetDesk.y, anchorKind: 'desk-near', anchorId: targetDesk.id }
          state = 'walking-to'
          animation = 'walk'
        }
      }
      // 规则 5: wandering → 漫步点
      else if (m.activityStatus === 'wandering') {
        const wp = wanderPoints[simpleHash(m.personId) % Math.max(wanderPoints.length, 1)]
        if (wp) {
          position = { x: wp.x, y: wp.y, anchorKind: 'walk-point', anchorId: wp.id }
          state = 'wandering'
          animation = 'walk'
        }
      }
      // 规则 6: 兜底 → 工位 idle

      out.push({
        personId: m.personId,
        name: m.name,
        cognitiveType: m.cognitiveType,
        role: m.role,
        title: m.title,
        appearance: {
          bodyAssetId: appearance.bodyAssetId,
          bodyUri: input.resolveAvatarUri(appearance.bodyAssetId),
          outfitAssetIds: appearance.outfitAssetIds ?? [],
        },
        position,
        state,
        animation,
        activityStatus: m.activityStatus,
        currentActivity: m.currentActivity,
        isOnline: m.isOnline,
        ...(meetingRoomId ? { meetingRoomId } : {}),
        ...(walkingToPersonId ? { walkingToPersonId } : {}),
      })
    }

    // 5) Meetings 列表
    const meetings: MeetingDto[] = []
    for (const chat of activeGroupChats) {
      const roomId = chatToRoom.get(chat.id)
      if (!roomId) continue
      const room = meetingRooms.find(r => r.id === roomId)
      const lastAt = chat.lastMessage!.createdAt
      const dt = now.getTime() - new Date(lastAt).getTime()
      meetings.push({
        roomId,
        roomLabel: room?.label ?? roomId,
        chatId: chat.id,
        chatName: chat.name ?? '群聊',
        memberIds: chat.participants.map(p => p.personId).filter(id => memberIdSet.has(id)),
        lastActiveAt: lastAt,
        status: dt < idleTimeoutMs / 2 ? 'active' : 'idle',
      })
    }

    return { members: out, meetings, configChanged }
  }
}

function simpleHash(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0
  return Math.abs(h)
}
