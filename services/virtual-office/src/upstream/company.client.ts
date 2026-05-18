import { Injectable, Logger } from '@nestjs/common'

export interface UpstreamMember {
  personId: string
  name: string
  role: string
  title: string | null
  activityStatus: string
  currentActivity: string | null
  isOnline: boolean
  lastSeenAt: string | null
  cognitiveType: string
}

export interface UpstreamTodo {
  id: string
  personId: string
  title: string
  status: string
  chatId: string | null
  projectId: string | null
}

export interface UpstreamDashboard {
  companyId: string
  companyName: string
  members: UpstreamMember[]
  todos: UpstreamTodo[]
}

@Injectable()
export class CompanyClient {
  private readonly logger = new Logger(CompanyClient.name)
  private readonly baseUrl: string

  constructor() {
    this.baseUrl = (process.env.COMPANY_SERVICE_URL ?? 'http://localhost:8083').replace(/\/+$/, '')
  }

  async getDashboard(companyId: string): Promise<UpstreamDashboard | null> {
    const url = `${this.baseUrl}/companies/${companyId}/dashboard`
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) })
      if (!res.ok) {
        this.logger.warn(`[CompanyClient] dashboard ${companyId}: ${res.status}`)
        return null
      }
      return await res.json() as UpstreamDashboard
    } catch (err: any) {
      this.logger.warn(`[CompanyClient] dashboard ${companyId} failed: ${err?.message}`)
      return null
    }
  }
}
