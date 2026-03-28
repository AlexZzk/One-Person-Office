# Person 通信协议规范

> 版本：v0.2
> 日期：2026-03-28

---

## 一、设计背景

backer-cloud-claw 中通信体验差强人意，根本原因在于：

- 通信是**同步直传**的：A 生成文本 → 直接作为 B 的输入，没有独立的通信层
- 每次通信都是**无状态**的：没有对话线程，Person 对之前的交流"失忆"
- 消息是**单一的任务指令**：没有意图区分，收到就执行，没有协商空间
- 多人协作时**消息顺序混乱**，没有上下文关联

ClawOffice 重新设计了通信层，以**异步消息 + 意图驱动**为核心。

---

## 二、核心设计原则

1. **消息是通信的基本单元**：所有来源的输入（User 指令、Person 委派、系统通知）统一用消息表达
2. **意图明确**：每条消息携带 intent 标记，Person 根据意图决定响应方式和优先级
3. **消息与执行解耦**：消息到达不等于立刻执行，由 Person 的 Action 层（TodoList）管理执行顺序
4. **Person 有自主权**：收到委派任务时，Person 可接受、拒绝或协商，不是无条件执行
5. **状态影响响应**：Person 的 activityStatus 决定如何处理收到的消息
6. **关系影响行为**：Person 对高信任度协作者的消息响应更积极（Relationship 层）
7. **异步优先**：Person 间通信不阻塞等待回复，像收发邮件而不是打电话

---

## 三、消息流向总览

```
发送方               接收方         Intent            行为特征
────────────────────────────────────────────────────────────────────
User            →  Person        COMMAND（指令）     转为 TodoItem 排队或立即执行
User            →  Person        CHAT（对话）        上下文交流，依状态响应
Person          →  User          NOTIFY（主动通知）  Person 发起，无需等待回复
Person(A)       →  Person(B)     DELEGATION（委派）  B 评估后决定接受/拒绝/协商
Person(A)       →  Person(B)     CHAT               双向交流
Person          →  Person[]      BROADCAST（广播）   一对多，各自独立处理
```

---

## 四、消息结构

```typescript
interface PersonMessage {
  id: string
  threadId: string              // 所属 Thread ID（同一话题的消息共享）
  companyId?: string            // 所属公司（可选，Person 无公司时为 null）

  // 发送方
  senderId: string              // Person ID 或 'system'
  senderType: 'person' | 'system' | 'user'

  // 接收方
  receiverId: string            // Person ID 或 'broadcast'
  receiverType: 'person' | 'broadcast' | 'department'

  // 内容
  intent: MessageIntent
  content: string
  attachments?: Attachment[]

  // 上下文
  relatedTodoId?: string        // 关联的 TodoItem ID
  replyToMessageId?: string

  // 状态
  status: 'pending' | 'read' | 'processing' | 'replied' | 'archived'
  priority: 'low' | 'normal' | 'high' | 'urgent'

  createdAt: Date
  readAt?: Date
}
```

---

## 五、消息意图（MessageIntent）

意图决定接收方如何处理消息，以及是否生成 TodoItem：

| 意图 | 说明 | 默认优先级 | 是否生成 TodoItem |
|------|------|----------|-----------------|
| `COMMAND` | 指令，要求执行特定操作 | high | ✅ 是 |
| `DELEGATION` | 委派任务，请求对方执行 | high | ✅ 是（接受后） |
| `CHAT` | 对话交流 | normal | ❌ 否（直接响应） |
| `NOTIFY` | 通知，不需要执行操作 | low | ❌ 否 |
| `RESULT_REPORT` | 汇报任务执行结果 | normal | ❌ 否 |
| `OPINION_REQUEST` | 请求意见或建议 | normal | ⚠️ 可选 |
| `FEEDBACK` | 对对方工作的反馈 | normal | ❌ 否 |
| `SYSTEM_NOTICE` | 系统通知（公司模块发出）| normal | ❌ 否 |

---

## 六、Person activityStatus 与消息处理

Person 的状态决定如何响应收到的消息：

| activityStatus | COMMAND | DELEGATION | CHAT |
|---------------|---------|------------|------|
| `idle` | 立即转 TodoItem 执行 | 立即评估，接受则执行 | 立即响应 |
| `busy` | 加入 TodoItem 队列 | 加入队列等待评估 | 延迟响应（完成当前任务后） |
| `reflecting` | 加入队列 | 加入队列 | 延迟响应 |
| `offline` | 持久化，上线后处理 | 持久化，上线后处理 | 持久化，上线后处理 |

**打断机制（interruptable）**：

`urgent` 优先级的 COMMAND 可以打断正在执行的 `interruptable = true` 的 TodoItem，暂存当前进度，优先处理紧急指令。

---

## 七、消息 → TodoItem 转换

COMMAND 和 DELEGATION 消息到达后，不直接执行，而是进入 Action 层（TodoList）：

```
消息到达（COMMAND / DELEGATION）
      │
      ▼
消息持久化（PersonMessage 表）
      │
      ▼
DELEGATION 类型？
  ├── 是 → Person 评估（Capability + Action 队列 + Relationship.trustScore）
  │          ├── 接受 → 创建 TodoItem，reply DELEGATION_ACCEPTED
  │          ├── 拒绝 → reply DELEGATION_REJECTED + 原因
  │          └── 协商 → reply DELEGATION_NEGOTIATE + 修改建议
  └── 否（COMMAND）→ 直接创建 TodoItem
      │
      ▼
TodoItem 加入 Action 队列（按 priority 排序）
      │
      ▼
Worker 引擎在 Person idle 时取出执行
```

---

## 八、Thread（对话线程）

同一任务/话题下的消息组织成 Thread，确保有完整上下文：

```typescript
interface MessageThread {
  id: string
  topic: string
  companyId?: string
  relatedTodoId?: string
  participantIds: string[]
  createdAt: Date
  lastActivityAt: Date
  status: 'active' | 'resolved' | 'archived'
}
```

**线程读取规则**：
- 执行 TodoItem 时，自动读取关联 Thread 的历史消息
- Thread 消息数量超过阈值时，自动生成摘要，避免 Prompt 过长
- 已 resolved 的 Thread 不再注入 Prompt，但可手动检索

---

## 九、通信模式

### 9.1 User → Person（指令/对话）

```
User: POST /persons/:personId/messages  { intent: COMMAND, content: "..." }
      │
      ▼
person-service 接收，创建 PersonMessage
      │
      ▼
intent = COMMAND → 创建 TodoItem → Worker 引擎执行
intent = CHAT    → 直接触发 AI 响应（依 activityStatus）
```

### 9.2 Person → Person（1:1 委派）

```
Person A（Worker 引擎执行中）
  │  决定委派子任务给 B
  │  push: person.message 队列
  │  { senderId: A, receiverId: B, intent: DELEGATION, ... }
  ▼
Redis Queue
  │
  ▼
Person B 的消息处理流程
  │  评估后接受 → 创建 TodoItem
  ▼
Person B 完成后 → push RESULT_REPORT → Person A
```

### 9.3 任务委派链（多 Person 协作）

```
主 Person（Alice）
  ├── 分析任务 → 拆解子任务
  ├── DELEGATION → Person Bob（子任务 1）
  ├── DELEGATION → Person Carol（子任务 2）
  └── 异步等待（不阻塞，Alice 的 TodoItem 状态 = waiting_for_delegation）
        │
        ▼（Bob 和 Carol 异步执行）
  收到所有 RESULT_REPORT
        │
        ▼
  Alice 汇总结果，完成主 TodoItem
```

### 9.4 广播（Person → Company 内所有人）

```
company-service 或 Person
  │  push: person.message 队列
  │  { receiverId: 'broadcast', intent: SYSTEM_NOTICE, ... }
  ▼
所有在线 Person 的消息收件箱
```

---

## 十、超时与失效处理

| 场景 | 处理方式 |
|------|---------|
| DELEGATION 超时未响应 | 发送方记录超时，可选择重新委派或自行处理 |
| 接收方 offline | 消息持久化，Person 上线后自动处理 |
| 协商多轮无结果 | 超过 N 轮后自动通知公司模块（人工介入） |
| 消息积压 | 低优先级消息可归档，释放 inbox 空间 |

---

## 十一、与各 Person 系统的联动

| 事件 | 影响的 Person 系统 |
|------|-----------------|
| CHAT 消息交流完成 | Memory（对话写入情节记忆）|
| DELEGATION 完成 | Relationship（双方 trustScore 更新）|
| COMMAND 执行完成 | Reflection（触发反思）→ Capability（技能更新）|
| DELEGATION 完成 | Reflection（触发反思）→ Action（可能生成改进 TodoItem）|
