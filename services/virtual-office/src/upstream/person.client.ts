import { Injectable, Logger } from '@nestjs/common'

export interface UpstreamChat {
  id: string
  type: string                            // 'direct' | 'group'
  name: string | null
  companyId: string | null
  participants: Array<{ personId: string; personName?: string }>
  lastMessage: { createdAt: string; fromPersonId: string; content: string } | null
  updatedAt: string
}

@Injectable()
export class PersonClient {
  private readonly logger = new Logger(PersonClient.name)
  private readonly baseUrl: string

  constructor() {
    this.baseUrl = (process.env.PERSON_SERVICE_URL ?? 'http://localhost:8082').replace(/\/+$/, '')
  }

  /**
   * 取一组 personId 的全部 chat. person-service /chats 接受 ?personId= 过滤,
   * 我们对每个 personId 调一次, 再去重 (chat.id).
   */
  async listChatsForPersons(personIds: string[]): Promise<UpstreamChat[]> {
    if (!personIds.length) return []
    const seen = new Map<string, UpstreamChat>()
    await Promise.all(
      personIds.map(async (pid) => {
        const url = `${this.baseUrl}/chats?personId=${encodeURIComponent(pid)}`
        try {
          const res = await fetch(url, { signal: AbortSignal.timeout(5000) })
          if (!res.ok) return
          const list = await res.json() as UpstreamChat[]
          for (const c of list) {
            if (!seen.has(c.id)) seen.set(c.id, c)
          }
        } catch (err: any) {
          this.logger.warn(`[PersonClient] listChats ${pid} failed: ${err?.message}`)
        }
      }),
    )
    return Array.from(seen.values())
  }
}
