import { Module } from '@nestjs/common'
import { HealthModule } from './health/health.module'
import { PersonModule } from './person/person.module'
import { MessageModule } from './message/message.module'
import { CompanyModule } from './company/company.module'
import { ChatModule } from './chat/chat.module'

/**
 * 人员服务根模块（person-service）
 *
 * Phase E1：
 *   - PersonModule：Person CRUD + Skill 管理 + Cognition 管理  ✅
 *   - MessageModule：消息接收（intent 路由 → TodoItem / 直接响应）✅
 *
 * Phase C1：
 *   - CompanyModule：公司 CRUD + Person 关联（成员管理）✅
 *
 * Phase P2P：
 *   - ChatModule：Person-to-Person 通信 + 群聊                 ✅
 *     - Direct Chat：两人会话，含 ChatSession 话题隔离
 *     - Group Chat：多人项目群，主管必须在群内
 *     - 防无限循环：relayDepth >= 3 不再触发 AI 自动回复
 *
 * Phase E2：
 *   - MemoryModule：记忆系统
 */
@Module({
  imports: [HealthModule, PersonModule, MessageModule, CompanyModule, ChatModule],
})
export class AppModule {}
