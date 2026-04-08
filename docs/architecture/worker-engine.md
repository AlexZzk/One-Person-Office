# Worker Engine 设计文档

> 版本：v1.0  
> 日期：2026-04-08  
> 状态：设计定稿，待实现

---

## 一、设计目标

Worker Engine 是所有 AI / ROBOT 类型 Person 的**自主执行运行时**。

当前系统的 Person 只具备"被动响应"能力：收到聊天消息时才通过 `ChatService` 同步生成回复。Worker Engine 引入后，Person 获得**主动执行**能力：

- 从自己的 TodoList 中取出任务，独立判断并执行
- 主动向他人发送消息推进项目协作
- 按需调用工具完成具体操作
- 完成后自动通知委派方

---

## 二、Worker 与 Person 的绑定关系

### 核心约束：每个 Person 的事情只能由自己完成

Worker Engine 内部运行一个调度器（IdleLoop），负责发现"有待处理任务的空闲 Person"并触发执行。但**执行过程严格绑定到单个 Person 的身份**，不存在跨 Person 代理或共享上下文。

```
┌────────────────────────────────────────────────────────────────┐
│                      Worker Engine 调度器                        │
│                                                                │
│   发现 Person1 有待处理任务 ──► 以 Person1 身份创建 ExecutionContext │
│   发现 Person2 有待处理任务 ──► 以 Person2 身份创建 ExecutionContext │
│                                                                │
│   [ ExecutionContext(Person1) ]   [ ExecutionContext(Person2) ] │
│   ┌─────────────────────────┐     ┌────────────────────────┐  │
│   │ SOUL: Person1 的人格     │     │ SOUL: Person2 的人格    │  │
│   │ 工具: Person1 的授权工具  │     │ 工具: Person2 的授权工具 │  │
│   │ 记忆: Person1 的历史记忆  │     │ 记忆: Person2 的历史记忆 │  │
│   │ 消息: from=Person1.id   │     │ 消息: from=Person2.id  │  │
│   │ 状态: Person1.status    │     │ 状态: Person2.status   │  │
│   └─────────────────────────┘     └────────────────────────┘  │
└────────────────────────────────────────────────────────────────┘
```

### 绑定保证的具体实现

每个 `ExecutionContext` 携带且仅携带一个 `personId`，所有操作通过该 ID 限定范围：

| 操作 | 约束 |
|------|------|
| 读取 SOUL | `store.findPerson(ctx.personId)` |
| 读取 Todo | `store.findTodos(ctx.personId, 'in_progress')` |
| 读取工具授权 | `store.findPersonToolAuthorizations(ctx.personId)` |
| 读取记忆 | `store.findEpisodicMemories(ctx.personId, ...)` |
| 读取聊天历史 | `store.findChatMessages(chatId)` — chatId 来自 Todo.sourceId，必须是 ctx.personId 所在的 Chat |
| 发送消息 | `fromPersonId: ctx.personId`（不可伪造） |
| 更新状态 | `store.updatePersonActivity(ctx.personId, ...)` |
| 调用 LLM | 使用 `ctx.personId` 对应的 Cognition 配置 |

**Person1 的执行器不会读取 Person2 的任何数据，也不会以 Person2 的名义发出任何消息。**

### 并发关系

同一时刻，多个 Person 可以同时处于执行状态（各自独立）：

```
时间轴：
t=0   IdleLoop 扫描
t=1   发现 Person1、Person3 有待处理任务
t=2   Person1 执行器启动（async，不阻塞）
t=2   Person3 执行器启动（async，不阻塞）
t=3   Person1 调用 LLM（独立）
t=3   Person3 调用工具（独立）
t=8   Person1 完成，状态回 idle
t=11  Person3 完成，状态回 idle
```

Person1 的执行和 Person3 的执行**完全并发、互不干扰**。

---

## 三、整体架构

### 服务边界

```
┌──────────────────────────────┐    ┌─────────────────────────────┐
│        person-service        │    │       worker-engine         │
│         (:8081)              │    │         (:8082)             │
│                              │    │                             │
│  [HTTP 入口，处理前端请求]      │    │  [后台进程，无 HTTP 业务接口]  │
│                              │    │                             │
│  PersonModule                │    │  IdleLoopModule             │
│  ChatModule                  │    │  TodoExecutorModule         │
│  ToolModule                  │    │  PersonStateModule          │
│  CognitionModule             │    │  ExecutionCognitionModule   │
│  CompanyModule               │    │                             │
│  MemoryModule                │    │  （复用相同的 NestJS 模块）   │
│  ReflectionModule            │    │                             │
└──────────────┬───────────────┘    └──────────────┬──────────────┘
               │                                   │
               └──────────────┬────────────────────┘
                              ▼
               ┌──────────────────────────┐
               │        共享数据层          │
               │   IStore（Prisma / File） │
               │   PostgreSQL + pgvector  │
               │   Redis（可选，任务队列）  │
               └──────────────────────────┘
```

**两个服务直接共享数据库，不通过 HTTP 相互调用。**  
worker-engine 使用与 person-service 完全相同的 IStore 抽象层（`packages/data-access`）。

### Worker Engine 内部模块结构

```
worker-engine/src/
├── app.module.ts              ← 注册所有模块
├── main.ts                    ← 启动入口，端口 8082
│
├── idle-loop/
│   ├── idle-loop.module.ts
│   └── idle-loop.service.ts   ← 定时扫描，并发分发
│
├── executor/
│   ├── executor.module.ts
│   ├── executor.service.ts    ← 单次 Todo 执行主循环
│   └── action-handlers/
│       ├── complete.handler.ts
│       ├── send-message.handler.ts
│       ├── execute-tool.handler.ts
│       ├── create-subtodo.handler.ts
│       └── defer.handler.ts
│
├── execution-cognition/
│   ├── execution-cognition.module.ts
│   └── execution-cognition.service.ts  ← 任务模式 LLM 调用
│
├── person-state/
│   ├── person-state.module.ts
│   └── person-state.service.ts  ← activityStatus 状态机
│
└── health/                    ← 现有，保持不变
```

---

## 四、核心数据流

### 完整执行时序

```
[Worker Engine 启动]
    │
    ▼
[PersonStateService.initializeAll()]
所有 status='ACTIVE' 的 AI/ROBOT Person
activityStatus → 'idle', isOnline → true
    │
    ▼
[IdleLoop 每 30 秒触发]
    │
    ▼
[查询所有 activityStatus='idle' AND status='ACTIVE' 的 Person]
    │
    ├── Person1: 有 3 个 pending Todo → 取优先级最高的 Todo-A
    │       │
    │       ▼
    │   [原子更新，防并发重复拾取]
    │   Person1.activityStatus → 'busy'
    │   Person1.currentActivity → Todo-A.title
    │   Todo-A.status → 'in_progress'
    │   Todo-A.startedAt → now()
    │       │
    │       ▼
    │   [ExecutorService.execute(person1, todoA)] ← async，不阻塞 IdleLoop
    │
    └── Person2: 有 1 个 pending Todo → 取 Todo-B
            │
            ▼
        [同上，并发执行]


[ExecutorService.execute(person, todo) 内部流程]
    │
    ▼
[BuildExecutionContext]
    ├── 加载 Person SOUL（name, role, personality, values, backstory）
    ├── 加载已授权工具列表（PersonToolAuthorization）
    ├── 检索相关记忆（若 memoryEnabled，基于 todo.title 向量检索）
    └── 加载相关聊天历史（todo.sourceId 指向的 Chat，最近 10 条）
    │
    ▼
[执行循环，最多 MAX_STEPS=5 步]
    │
    ├── [Step N] ExecutionCognitionService.thinkForTask(person, todo, context, history)
    │       │
    │       ▼
    │   [LLM 返回：思考过程 + <execution> action block]
    │       │
    │       ├── action: execute_tool
    │       │       → ToolRunnerService.execute(toolId, input, personId)
    │       │       → 将工具结果追加到 executionHistory
    │       │       → 继续下一步
    │       │
    │       ├── action: send_message
    │       │       → ChatService.sendMessage(chatId, {
    │       │           fromPersonId: person.id,  ← 严格绑定
    │       │           content, toPersonId,
    │       │           intent: 'RESULT_REPORT'    ← 不触发对方自动回复
    │       │         })
    │       │       → 追加到 executionHistory
    │       │       → 继续下一步（或结束）
    │       │
    │       ├── action: complete
    │       │       → Todo.status → 'done', Todo.completedAt → now()
    │       │       → PersonState → 'idle'
    │       │       → 通知委派者（若有 sourcePersonId）
    │       │       → 退出循环
    │       │
    │       ├── action: defer
    │       │       → Todo.status → 'deferred'
    │       │       → PersonState → 'idle'
    │       │       → 退出循环
    │       │
    │       └── action: create_subtodo
    │               → store.createTodo({..., sourceType:'SELF', sourceId: todo.id})
    │               → 原 Todo → 'done'（已拆分）
    │               → PersonState → 'idle'
    │               → 退出循环
    │
    └── [超出 MAX_STEPS] → Todo → 'deferred'，PersonState → 'idle'
```

---

## 五、Person 状态机

### activityStatus 合法状态与转换

```
         ┌──────────────────────────────────────────┐
         │                                          │
         ▼                                          │
    ┌─────────┐   Worker 启动    ┌────────┐          │
    │ offline │ ──────────────► │  idle  │          │
    └─────────┘                 └────┬───┘          │
         ▲                          │               │
         │ Worker 关闭              │ 有 Todo 待执行  │
         │ (服务停止)                │               │
         │                          ▼               │
         │                      ┌────────┐          │
         │                      │  busy  │──────────┘
         │                      └────┬───┘  Todo 完成 / defer / error
         │                          │
         │                          │ [E3] Session 关闭触发反思
         │                          ▼
         │                    ┌───────────┐
         │                    │ reflecting│
         │                    └─────┬─────┘
         │                          │ 反思完成
         │                          ▼
         │                      ┌────────┐
         └──────────────────────│  idle  │
                                └────────┘

[E4 预留]
    idle ──► wandering  （无任务时主动探索）
    wandering ──► idle  （wandering 结束）
```

### PersonStateService 接口

```typescript
class PersonStateService {
  /** Worker 启动时初始化所有 ACTIVE AI Person 上线 */
  async initializeAll(): Promise<void>

  /** Worker 关闭时将所有 Person 标记为离线 */
  async shutdownAll(): Promise<void>

  /** Todo 开始执行前调用 */
  async markBusy(personId: string, currentActivity: string): Promise<void>

  /** Todo 执行结束后调用（不论成功还是 defer） */
  async markIdle(personId: string): Promise<void>

  /** E3 触发时调用（现有 ReflectionService 调用） */
  async markReflecting(personId: string): Promise<void>
}
```

---

## 六、任务执行模式的 LLM 调用

### 与聊天模式的区别

| 维度 | ChatMode（现有） | TaskMode（新增） |
|------|----------------|----------------|
| 触发时机 | 收到消息时，同步响应 | Worker 定时拾取，异步执行 |
| 响应格式 | 自由文本 + 可选 action | 思考过程 + **必须有** execution block |
| 上下文来源 | 聊天历史 + 记忆 | Todo 详情 + 相关聊天历史 + 工具能力 |
| 允许的动作 | `todo` 创建、`relay` 转发 | 完整 WorkerAction 集合（见下节）|
| 历史加载范围 | 当前 Chat 的历史 | Todo 来源 Chat 的历史（最近 N 条）|

### ExecutionCognitionService.thinkForTask() 系统提示模板

```
你是 {person.name}，{person.role}。

背景：{person.backstory}
性格特点：{person.personality}
核心价值观：{person.values}
沟通风格：{person.communicationStyle}

---

你现在正在独立处理一项工作任务。这不是对话场景，请专注于完成任务本身。

【当前任务】
标题：{todo.title}
描述：{todo.description}
优先级：{todo.priority}/100
来源：由 {sourcePersonName} 委派（{todo.sourceType}）
创建时间：{todo.createdAt}

【可用工具】
{toolDescriptions}  （若无已授权工具则省略此节）

【相关历史】
{recentChatHistory}  （与委派者的最近对话，提供上下文）

{relevantMemories}   （若启用记忆，检索到的相关历史经验）

---

【已执行步骤】（本次执行的历史，首步为空）
{executionHistory}

---

请思考如何完成这个任务，然后在回复末尾附上**恰好一个** execution block：

直接完成任务：
<execution>{"action":"complete","result":"任务完成的结果摘要"}</execution>

向某人发送消息：
<execution>{"action":"send_message","targetChatId":"...","targetPersonName":"...","content":"消息内容"}</execution>

调用工具：
<execution>{"action":"execute_tool","toolId":"...","input":{...}}</execution>

拆分为子任务：
<execution>{"action":"create_subtodo","title":"...","description":"...","priority":50}</execution>

暂时无法执行：
<execution>{"action":"defer","reason":"无法执行的原因"}</execution>

注意：
- 不要输出多个 execution block
- 如果已经完成了必要的步骤，选择 complete
- 如果需要更多信息才能执行，先 send_message 询问，再在下一步继续
```

---

## 七、Action Block 扩展

### 现有 Action 类型（ChatService 中使用）

| 类型 | 触发场景 | 处理方 |
|------|---------|------|
| `todo` | AI 聊天回复中决定创建任务 | ChatService（已实现）|
| `relay` | AI 聊天回复中转发给他人 | ChatService（已实现）|

### 新增 WorkerAction 类型（仅 Worker Engine 中解析）

| 类型 | 描述 | Todo 最终状态 |
|------|------|------------|
| `complete` | 任务直接完成，result 字段记录产出 | `done` |
| `send_message` | 发送消息给指定对话/人 | 继续执行，不改变 Todo 状态 |
| `execute_tool` | 调用已授权工具 | 继续执行，结果追加到历史 |
| `create_subtodo` | 将任务拆分为更具体的子任务 | 原 Todo → `done`，产出新 Todo |
| `defer` | 暂时无法执行（信息不足/被阻塞）| `deferred` |

### send_message 的链式反应

```
ExecutorService 执行 send_message
    │
    ▼
ChatService.sendMessage({
  fromPersonId: person.id,          ← 严格来自当前执行的 Person
  content: action.content,
  toPersonId: action.targetPersonId,
  intent: 'RESULT_REPORT',           ← 不触发 ChatService 的 AI 自动回复
  chatId: action.targetChatId,
})
    │
    ├── 如果接收方是人类用户：
    │   → 消息出现在用户 UI 中，等待用户查看
    │
    └── 如果接收方是另一个 AI Person：
        → 该 AI 的 Worker 在下一轮 IdleLoop 中
          看到新的 Todo（由委派消息产生），自行执行
          （不是立即同步回复，而是进入自己的任务队列）
```

---

## 八、需要新增的数据层接口

### IStore 新增方法

```typescript
// 更新 TodoItem 状态
abstract updateTodo(id: string, data: {
  status?: string          // 'pending'|'in_progress'|'done'|'cancelled'|'deferred'
  startedAt?: Date | null
  completedAt?: Date | null
}): Promise<DbTodo>

// 更新 Person 活动状态
abstract updatePersonActivity(id: string, data: {
  activityStatus: string   // 'idle'|'busy'|'reflecting'|'wandering'|'offline'
  currentActivity?: string | null
  isOnline?: boolean
  lastSeenAt?: Date
}): Promise<void>
```

以上两个方法需在 **PrismaStore** 和 **FileStore** 中同时实现。

---

## 九、Worker Engine 的执行边界约定

| 约定 | 说明 |
|------|------|
| **一 Person 一时刻一任务** | Person 处于 `busy` 状态时，IdleLoop 跳过该 Person，直到其回到 `idle` |
| **执行步数上限** | 单个 Todo 最多执行 `MAX_EXECUTION_STEPS=5` 步，超出强制 defer |
| **执行超时** | 单个 Todo 最长执行时间 `MAX_EXECUTION_DURATION=5min`，超时强制 defer |
| **send_message 使用 RESULT_REPORT** | Worker 发出的消息 intent 为 `RESULT_REPORT`，不触发 ChatService 的 AI 自动回复，防止回路 |
| **工具执行超时** | 由 ToolRunnerService 自行保证（已有 timeout 配置），Worker 不重复实现 |
| **Worker Engine 不处理聊天触发的即时回复** | 聊天的即时 AI 自动回复仍由 ChatService 负责（同步、即时）|
| **跨 Person 零共享** | ExecutionContext 只携带且只使用当前 Person 的数据，不读取、不操作其他 Person |

---

## 十、实现路线图

| 步骤 | 内容 | 文件范围 | 依赖 |
|------|------|---------|------|
| **Step 1** | IStore 新增 `updateTodo` + `updatePersonActivity`（FileStore + PrismaStore）| `services/person/src/storage/` | 无 |
| **Step 2** | `PersonStateModule`：状态转换方法 + Worker 启动时初始化所有 Person 上线 | `worker-engine/src/person-state/` | Step 1 |
| **Step 3** | `ExecutionCognitionModule`：`thinkForTask()` 实现，包含任务专用提示词 + execution block 解析 | `worker-engine/src/execution-cognition/` | 无 |
| **Step 4** | `TodoExecutorModule`：执行主循环，先支持 `complete` + `send_message`（不含工具）| `worker-engine/src/executor/` | Step 1、2、3 |
| **Step 5** | `IdleLoopModule`：定时扫描 + 并发分发（确保 Person 隔离）| `worker-engine/src/idle-loop/` | Step 4 |
| **Step 6** | 接入工具执行：`execute_tool` action handler | `worker-engine/src/executor/action-handlers/` | Step 5、现有 ToolRunnerService |
| **Step 7** | 完成通知：Todo 完成后自动在来源 Chat 通知委派者 | `worker-engine/src/executor/executor.service.ts` | Step 5 |
| **Step 8** | 前端展示：Person 卡片显示 `activityStatus` + `currentActivity` | `apps/web/src/` | Step 2 |

---

## 十一、与现有系统的集成关系

### 不变的部分

- `ChatService` 的即时 AI 自动回复（聊天场景）完全不变
- `RelayToPerson` 逻辑不变
- `ReflectionService` 触发逻辑不变（在 Session 关闭时由 ChatService 触发，与 Worker 无关）

### 打通的关键流

```
[用户在聊天中向 AI 发指令]
      │
      ▼
ChatService.generateAIReply()
      │
      ▼
AI 回复 + <action>{"type":"todo","title":"..."}
      │
      ▼
TodoItem 创建（status: 'pending'）← 现有逻辑
      │
      ▼                           ← Worker Engine 接手这里
[IdleLoop 在下一轮扫描中发现]
      │
      ▼
ExecutorService.execute(person, todo)
      │
      ▼
[AI 独立完成任务，发消息通知用户]
```

两个系统（ChatService 即时回复 + Worker Engine 异步执行）**共用同一个 TodoItem 表作为任务队列**，通过 `sourceType` 字段区分任务来源。
