# 员工通信协议规范

> 版本：v0.1
> 日期：2026-03-28

---

## 一、设计背景

backer-cloud-claw 中员工间通信体验差强人意，根本原因在于：

- 通信是**同步直传**的：A 生成文本 → 直接作为 B 的输入，没有独立的通信层
- 每次通信都是**无状态**的：没有对话线程，员工对之前的交流"失忆"
- 消息是**单一的任务指令**：没有意图区分，收到就执行，没有协商空间
- 多人协作时**消息顺序混乱**，没有上下文关联

ClawOffice 重新设计了员工通信层，以**异步消息 + 意图驱动**为核心。

---

## 二、核心设计原则

1. **异步优先**：员工不阻塞等待回复，像收发邮件而不是打电话
2. **意图明确**：每条消息携带意图标记，员工根据意图决定响应方式和优先级
3. **线程化**：同一任务/话题的消息形成 Thread，员工回复时可读取完整上下文
4. **员工有自主权**：收到委派任务时，员工可接受、拒绝或协商，不是无条件执行
5. **关系影响行为**：员工对高信任度同事的消息响应更积极

---

## 三、消息结构

```typescript
interface EmployeeMessage {
  id: string                    // 消息唯一 ID
  threadId: string              // 所属 Thread ID（同一话题的消息共享）
  companyId: string             // 所属公司

  // 发送方
  senderId: string              // 员工 ID 或 'system'（系统消息）
  senderType: 'employee' | 'system' | 'human_user'

  // 接收方
  receiverId: string            // 员工 ID 或 'broadcast'（全公司广播）
  receiverType: 'employee' | 'broadcast' | 'department'

  // 消息内容
  intent: MessageIntent         // 意图标记（见下方）
  content: string               // 消息正文
  attachments?: Attachment[]    // 附件（文件引用、数据、结果）

  // 上下文
  relatedTaskId?: string        // 关联的任务 ID
  replyToMessageId?: string     // 回复的消息 ID

  // 状态
  status: 'pending' | 'read' | 'replied' | 'archived'
  priority: 'low' | 'normal' | 'high' | 'urgent'

  createdAt: Date
  readAt?: Date
}
```

---

## 四、消息意图（MessageIntent）

意图是通信协议的核心，决定接收方如何响应：

| 意图 | 说明 | 默认优先级 | 期望响应 |
|------|------|----------|---------|
| `task_delegation` | 委派任务，请求对方执行 | high | 接受/拒绝/协商 |
| `result_report` | 汇报任务执行结果 | normal | 收悉/反馈 |
| `information_share` | 分享信息，不需要对方执行操作 | low | 可选确认 |
| `opinion_request` | 请求对方的意见或建议 | normal | 提供意见 |
| `clarification_request` | 请求对方澄清某个问题 | high | 提供澄清 |
| `collaboration_invite` | 邀请对方加入协作 | normal | 接受/拒绝 |
| `feedback` | 对对方工作的反馈 | normal | 可选确认 |
| `system_notice` | 系统通知（公司模块发出） | normal | 无需回复 |

---

## 五、Thread（对话线程）

同一任务/话题下的消息组织成 Thread，确保员工回复时有完整上下文：

```typescript
interface MessageThread {
  id: string
  companyId: string
  topic: string               // 话题描述，方便检索
  relatedTaskId?: string      // 关联任务
  participantIds: string[]    // 参与者列表
  messageCount: number
  createdAt: Date
  lastActivityAt: Date
  status: 'active' | 'resolved' | 'archived'
}
```

**线程读取规则**：
- Worker 执行任务时，自动读取该任务相关 Thread 的历史消息
- Thread 消息数量超过阈值时，自动生成摘要，避免 Prompt 过长
- 已 resolved 的 Thread 不再加入 Prompt，但可手动检索

---

## 六、员工响应机制

### 收件箱模型

每个员工有独立的消息收件箱：

```
收件箱（Inbox）
  ├── 未读消息（按优先级排序）
  ├── 待回复消息
  └── 历史归档
```

Worker 执行引擎在每次任务开始前，会先检查收件箱中的 `urgent` 和 `high` 优先级消息，决定是否先处理这些消息。

### 响应决策流程

收到 `task_delegation` 消息时：

```
读取消息内容 + Thread 历史
      │
      ▼
评估自身能力（SOUL 能力层）
  ├── 有相关技能且熟练度满足？
  └── 当前工作负载是否允许？
      │
      ▼
参考关系层信任度（发送方是否信任？）
      │
      ▼
决策：
  ├── 接受（reply: task_accepted）
  ├── 拒绝（reply: task_rejected + 原因）
  └── 协商（reply: task_negotiation + 修改建议）
```

---

## 七、通信模式

### 7.1 直接消息（1:1）

最常见的模式，员工 A → 员工 B：

```
A.worker-engine
  │  push: employee.message queue
  │  { senderId: A, receiverId: B, intent: task_delegation, ... }
  ▼
Redis Queue (employee.message)
  │
  ▼
B.worker-engine（在 B 的下一个任务周期读取）
  │  处理消息，执行委派任务
  ▼
B → push result_report → A
```

### 7.2 任务委派链

主 Worker 将大任务拆解后委派给多个子 Worker：

```
主 Worker（Alice）
  ├── 委派子任务 1 → Worker Bob（data_analysis）
  ├── 委派子任务 2 → Worker Carol（report_writing）
  └── 等待所有子任务完成（异步轮询，不阻塞）
        │
        ▼（Bob 和 Carol 异步执行）
        │
        ▼
  收到所有 result_report
        │
        ▼
  Alice 汇总结果，完成主任务
```

### 7.3 公司广播

公司模块向全体员工发送系统通知：

```
company-service
  │  push: employee.message queue
  │  { senderId: 'system', receiverId: 'broadcast', intent: system_notice, ... }
  ▼
所有在线 Worker 的收件箱
```

### 7.4 意见征询

员工需要在几个同事中征询意见：

```
Alice 发送 opinion_request → Bob、Carol、Dave

Bob: 提供意见 A
Carol: 提供意见 B
Dave: 无回复（超时）

Alice: 收集有效回复，综合意见，继续任务
```

---

## 八、超时与失效处理

| 场景 | 处理方式 |
|------|---------|
| 委派任务超时未响应 | 发送方记录，可选择重新委派或自行处理 |
| 接收方离线（服务停止）| 消息留存队列，服务恢复后自动处理 |
| 协商多轮无结果 | 超过 N 轮后自动上报给公司模块（人工介入） |
| 消息积压过多 | 低优先级消息可被归档，释放收件箱空间 |

---

## 九、通信记录的存储与检索

| 数据 | 存储位置 | 用途 |
|------|---------|------|
| 消息结构化记录 | PostgreSQL | 状态管理、统计、审计 |
| Thread 消息内容（向量化） | pgvector | 员工执行任务时语义检索历史通信 |
| 活跃 Thread 缓存 | Redis | 快速读取当前任务上下文 |

---

## 十、与 SOUL 关系层的联动

每次成功的协作完成后，自动更新双方的关系层：

```
任务委派成功完成
  └── A.relationships[B].collaborationCount += 1
  └── A.relationships[B].trustScore 根据结果质量调整
  └── B.relationships[A].collaborationCount += 1
  └── B.relationships[A].notes 由 B 的 AI 自动生成协作印象
```

这让员工随着时间推移真正"认识"自己的同事，通信质量随协作次数增加而提升。
