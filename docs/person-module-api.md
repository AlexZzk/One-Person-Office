# Person 模块 API 参考

> 版本：v1.0（E1）
> 服务地址：`http://localhost:8081`
> 内容类型：`application/json`

---

## 目录

1. [数据模型](#1-数据模型)
2. [Person CRUD](#2-person-crud)
3. [Cognition 大脑配置](#3-cognition-大脑配置)
4. [Skills 技能管理](#4-skills-技能管理)
5. [消息系统](#5-消息系统)
6. [TodoItem 任务查询](#6-todoitem-任务查询)
7. [错误处理](#7-错误处理)
8. [消息路由详解](#8-消息路由详解)
9. [LLM 系统提示词构建](#9-llm-系统提示词构建)

---

## 1. 数据模型

### PersonDTO（完整响应体）

```typescript
{
  id:              string            // cuid
  cognitiveType:   "AI" | "ROBOT" | "HUMAN"
  status:          "ACTIVE" | "INACTIVE" | "PENDING_ACTIVATION"
  isTransferable:  boolean

  identity: {
    name:           string           // 姓名
    role:           string           // 职能/头衔
    department?:    string           // 部门（E2 填写）
    avatarAssetId?: string
  }

  soul: {
    backstory?:          string      // 背景故事
    personality:         string[]    // 性格标签
    values:              string[]    // 价值观标签
    communicationStyle?: string      // 沟通风格
  }

  skills: Skill[]                    // 见下方 Skill 结构

  cognition?: {                      // HUMAN 类型无此字段
    mode: "LLM" | "RULE"
    llm?: {
      provider:       string         // "anthropic" | "openai"
      model:          string         // "claude-sonnet-4-6" | "gpt-4o"
      hasCredential:  boolean        // token 是否已配置，原始 token 永不返回
    }
    rule?: {
      ruleEngine:   string
      description?: string
    }
  }

  state: {
    activityStatus:   "idle" | "busy" | "reflecting" | "wandering" | "offline"
    currentActivity?: string
    isOnline:         boolean
    lastSeenAt?:      string         // ISO 8601
    location?:        { x: number; y: number; roomId?: string }
  }

  createdAt: string                  // ISO 8601
  updatedAt: string
}
```

### Skill

```typescript
{
  id:           string
  name:         string
  type:         "TECHNICAL" | "SOFT" | "DOMAIN" | "TOOL"
  proficiency:  number               // 0-100
  description?: string
  acquiredAt:   string               // ISO 8601
  updatedAt:    string
}
```

### TodoItem

```typescript
{
  id:               string
  personId:         string
  title:            string
  description?:     string
  priority:         number           // 0-100，越高越优先
  status:           "PENDING" | "IN_PROGRESS" | "DONE" | "CANCELLED" | "DEFERRED"
  sourceType:       "COMMAND" | "DELEGATION" | "REFLECTION" | "SCHEDULE" | "SELF"
  sourceId?:        string           // 来源消息 ID
  sourcePersonId?:  string           // 发起人 ID
  interruptable:    boolean
  dueAt?:           string           // ISO 8601
  createdAt:        string
  startedAt?:       string
  completedAt?:     string
}
```

### MessageResult（发送消息响应）

```typescript
{
  messageId:      string
  conversationId: string
  sessionId:      string
  status:         "replied" | "queued" | "delivered" | "accepted" | "rejected"
  reply?:         string             // CHAT 同步模式下有值
  todoItemId?:    string             // COMMAND / DELEGATION 时有值
  jobId?:         string             // async 模式时有值
  timestamp:      string             // ISO 8601
}
```

---

## 2. Person CRUD

### 创建 Person

```
POST /persons
```

**请求体**

```json
{
  "cognitiveType": "AI",
  "identity": {
    "name": "Alice",
    "role": "产品经理"
  },
  "soul": {
    "backstory": "从一家初创公司成长起来，见过混乱也见过秩序",
    "personality": ["严谨", "好奇", "直率"],
    "values": ["用数据说话", "用户第一"],
    "communicationStyle": "简洁直接，观点鲜明"
  },
  "skills": [
    { "name": "需求分析", "type": "DOMAIN", "proficiency": 85 },
    { "name": "数据分析", "type": "TECHNICAL", "proficiency": 70 }
  ],
  "cognition": {
    "mode": "LLM",
    "provider": "anthropic",
    "model": "claude-sonnet-4-6",
    "token": "sk-ant-..."
  }
}
```

**必填字段**：`cognitiveType`、`identity.name`、`identity.role`、`soul.personality`（可为空数组）、`soul.values`（可为空数组）

**响应**：`201 Created` → `PersonDTO`

---

### 查询 Person 列表

```
GET /persons
```

**Query 参数**

| 参数 | 类型 | 说明 |
|------|------|------|
| `cognitiveType` | `AI` \| `ROBOT` \| `HUMAN` | 按类型筛选 |
| `status` | `ACTIVE` \| `INACTIVE` \| `PENDING_ACTIVATION` | 按状态筛选 |

**示例**
```
GET /persons?cognitiveType=AI&status=ACTIVE
```

**响应**：`200 OK` → `PersonDTO[]`

---

### 获取单个 Person

```
GET /persons/:id
```

**响应**：`200 OK` → `PersonDTO`，不存在时 `404`

---

### 更新 Person

```
PATCH /persons/:id
```

所有字段可选，只更新传入的字段（SOUL/Identity 字段按子对象粒度合并）。

**请求体示例**

```json
{
  "identity": {
    "role": "高级产品经理"
  },
  "soul": {
    "personality": ["严谨", "好奇", "直率", "富有同理心"],
    "communicationStyle": "结构化表达，善用框架"
  }
}
```

**响应**：`200 OK` → 更新后的 `PersonDTO`

---

### 删除 Person

```
DELETE /persons/:id
```

级联删除：Skills、Cognition、Conversations、Messages、TodoItems 全部删除。

**响应**：`204 No Content`

---

## 3. Cognition 大脑配置

> Cognition 通过 `PATCH /persons/:id` 可在创建时一并传入。以下接口用于独立读写。

### 获取 Cognition

```
GET /persons/:id/cognition
```

**响应**：`200 OK` → Cognition 对象（`token` 永远不返回，只返回 `hasCredential: boolean`）

```json
{
  "mode": "LLM",
  "llm": {
    "provider": "anthropic",
    "model": "claude-sonnet-4-6",
    "hasCredential": true
  }
}
```

---

### 配置 / 更新 Cognition（Upsert）

```
PATCH /persons/:id/cognition
```

**请求体**

```json
{
  "mode": "LLM",
  "provider": "anthropic",
  "model": "claude-sonnet-4-6",
  "token": "sk-ant-..."
}
```

- `token` 为可选，留空则保持已有 token 不变
- 首次配置时 `token` 为必填（否则 CHAT 时会报 422）

**响应**：`200 OK` → Cognition 对象

---

### 移除 Cognition

```
DELETE /persons/:id/cognition
```

移除后该 Person 将无法处理 `CHAT` / `OPINION_REQUEST` 类型消息（返回 422）。

**响应**：`204 No Content`

---

## 4. Skills 技能管理

### 获取技能列表

```
GET /persons/:id/skills
```

**响应**：`200 OK` → `Skill[]`，按 `acquiredAt` 升序

---

### 添加技能

```
POST /persons/:id/skills
```

**请求体**

```json
{
  "name": "Python",
  "type": "TECHNICAL",
  "proficiency": 75,
  "description": "数据处理与自动化脚本"
}
```

**字段规则**

| 字段 | 必填 | 约束 |
|------|------|------|
| `name` | ✅ | 非空字符串 |
| `type` | ✅ | `TECHNICAL` \| `SOFT` \| `DOMAIN` \| `TOOL` |
| `proficiency` | ✅ | 整数，0–100 |
| `description` | 否 | 字符串 |

**响应**：`201 Created` → `Skill`

---

### 更新技能

```
PATCH /persons/:id/skills/:skillId
```

**请求体**（字段均可选）

```json
{
  "proficiency": 85,
  "description": "熟悉 pandas、numpy，具备机器学习基础"
}
```

**响应**：`200 OK` → `Skill`

---

### 删除技能

```
DELETE /persons/:id/skills/:skillId
```

**响应**：`204 No Content`

---

## 5. 消息系统

### 发送消息

```
POST /persons/:id/messages
```

**请求体**

```typescript
{
  intent:          string            // 见 Intent 枚举
  content:         string            // 消息正文，必填
  sessionId?:      string            // 对话会话 ID，不传则自动生成
  senderPersonId?: string            // Person 互发时填入发送方 ID
  deliveryMode?:   "sync" | "async"  // 默认 sync
  priority?:       number            // 0-100，默认 50（COMMAND/DELEGATION 有效）

  // COMMAND / DELEGATION 专属
  taskTitle?:       string
  taskDescription?: string
  taskDueAt?:       string           // ISO 8601
}
```

**Intent 枚举**

| Intent | 触发动作 | 响应 status |
|--------|---------|-------------|
| `CHAT` | LLM 对话 → assistant 回复 | `replied` |
| `OPINION_REQUEST` | LLM 对话 → 生成意见 | `replied` |
| `COMMAND` | 创建 TodoItem（sourceType=COMMAND） | `accepted` |
| `DELEGATION` | 创建 TodoItem（sourceType=DELEGATION） | `accepted` |
| `NOTIFY` | 仅存储，不触发处理 | `delivered` |
| `FEEDBACK` | 仅存储，不触发处理 | `delivered` |
| `RESULT_REPORT` | 仅存储，不触发处理 | `delivered` |
| `SYSTEM_NOTICE` | 仅存储，不触发处理 | `delivered` |

**CHAT 示例**

```json
// 请求
{
  "intent": "CHAT",
  "content": "请帮我分析一下这个需求文档有哪些问题",
  "sessionId": "session-abc-123"
}

// 响应 200
{
  "messageId": "msg_01abc",
  "conversationId": "conv_01xyz",
  "sessionId": "session-abc-123",
  "status": "replied",
  "reply": "这份需求文档主要存在三个问题……",
  "timestamp": "2026-03-30T10:00:00.000Z"
}
```

**COMMAND 示例**

```json
// 请求
{
  "intent": "COMMAND",
  "content": "请撰写本周产品迭代的需求文档",
  "taskTitle": "撰写 v2.3 需求文档",
  "taskDescription": "包含用户故事、验收标准、技术依赖说明",
  "taskDueAt": "2026-04-04T18:00:00.000Z",
  "priority": 80
}

// 响应 202
{
  "messageId": "msg_02def",
  "conversationId": "conv_01xyz",
  "sessionId": "session-auto-xxx",
  "status": "accepted",
  "todoItemId": "todo_03ghi",
  "timestamp": "2026-03-30T10:01:00.000Z"
}
```

---

### 获取对话历史

```
GET /persons/:id/conversations/:sessionId
```

**响应**：`200 OK` → `ConversationDTO`（含完整消息列表）

```json
{
  "id": "conv_01xyz",
  "personId": "person_01",
  "sessionId": "session-abc-123",
  "type": "direct",
  "status": "active",
  "messages": [
    {
      "id": "msg_01",
      "role": "user",
      "content": "请帮我分析……",
      "intent": "CHAT",
      "deliveryMode": "sync",
      "createdAt": "2026-03-30T10:00:00.000Z"
    },
    {
      "id": "msg_02",
      "role": "assistant",
      "content": "这份需求文档……",
      "deliveryMode": "sync",
      "createdAt": "2026-03-30T10:00:01.000Z"
    }
  ],
  "createdAt": "2026-03-30T10:00:00.000Z",
  "updatedAt": "2026-03-30T10:00:01.000Z"
}
```

---

### 列出所有对话

```
GET /persons/:id/conversations
```

**响应**：`200 OK` → `ConversationDTO[]`，按 `updatedAt` 降序，含最新一条消息预览

---

## 6. TodoItem 任务查询

### 查询任务列表

```
GET /persons/:id/todos
```

**Query 参数**

| 参数 | 类型 | 说明 |
|------|------|------|
| `status` | `PENDING` \| `IN_PROGRESS` \| `DONE` \| `CANCELLED` \| `DEFERRED` | 按状态筛选 |

**响应**：`200 OK` → `TodoItem[]`，按 `priority` 降序，相同优先级按 `createdAt` 升序

---

### 更新任务状态

```
PATCH /persons/:id/todos/:todoId
```

**请求体**

```json
{
  "status": "IN_PROGRESS"
}
```

**响应**：`200 OK` → 更新后的 `TodoItem`

---

## 7. 错误处理

所有错误响应遵循统一格式：

```json
{
  "statusCode": 422,
  "message": "Person 'Alice' has no LLM token configured. Provide a token via PATCH /persons/{id}/cognition",
  "error": "Unprocessable Entity"
}
```

**常见错误码**

| HTTP 状态码 | 场景 |
|-------------|------|
| `400 Bad Request` | 请求体格式错误，字段类型不符 |
| `404 Not Found` | Person / Skill / Conversation 不存在 |
| `422 Unprocessable Entity` | 逻辑校验失败（见下表） |
| `500 Internal Server Error` | LLM 调用失败、数据库异常 |

**422 详细场景**

| 场景 | 错误信息 |
|------|---------|
| 发送 CHAT 但 Person 无 Cognition | `Person 'X' has no cognition configured` |
| 发送 CHAT 但 Cognition 不是 LLM 模式 | `Cognition mode is RULE, cannot process CHAT` |
| 发送 CHAT 但未配置 token | `Person 'X' has no LLM token configured...` |
| 发送 CHAT 但 LLM 调用超时 | `LLM provider timeout` |

---

## 8. 消息路由详解

```
POST /persons/:id/messages
         │
         ▼
  MessageService.send()
         │
         ├─ [COMMAND / DELEGATION]
         │       ↓
         │   prisma.todoItem.create({
         │     sourceType: intent,         // "COMMAND" 或 "DELEGATION"
         │     title: taskTitle ?? content,
         │     priority, dueAt, ...
         │   })
         │       ↓
         │   return { status: "accepted", todoItemId }
         │
         ├─ [CHAT / OPINION_REQUEST]
         │       ↓
         │   CognitionService.think(personId, conversationId, content)
         │       ↓
         │   1. 验证 Cognition（存在 + LLM 模式 + hasToken）
         │   2. buildSystemPrompt(person.soul)
         │   3. loadHistory(conversationId, limit=40)
         │   4. createLLMProvider(cog.llmProvider).call({...})
         │       ↓
         │   存储 assistant message
         │       ↓
         │   return { status: "replied", reply }
         │
         └─ [NOTIFY / FEEDBACK / RESULT_REPORT / SYSTEM_NOTICE]
                 ↓
             仅存储 user message
                 ↓
             return { status: "delivered" }
```

---

## 9. LLM 系统提示词构建

CHAT 请求发出时，`CognitionService.buildSystemPrompt()` 从 Person.soul 构建以下系统提示词结构：

```
你是 {name}，{role}。

{如果有 backstory}
你的背景：{backstory}

你的性格特点：{personality.join("、")}

你的核心价值观：{values.join("、")}

你的沟通风格：{communicationStyle}

请始终以这个身份和性格回应，保持一致性。
```

**示例输出**

```
你是 Alice，产品经理。

你的背景：从一家初创公司成长起来，见过混乱也见过秩序。

你的性格特点：严谨、好奇、直率

你的核心价值观：用数据说话、用户第一

你的沟通风格：简洁直接，观点鲜明

请始终以这个身份和性格回应，保持一致性。
```

随后，历史消息（最近 40 条 user + assistant）作为 `messages` 数组传入 LLM，当前用户消息追加为最后一条。

---

## 附录：环境变量

| 变量 | 示例值 | 说明 |
|------|--------|------|
| `DATABASE_URL` | `file:packages/data-access/prisma/clawoffice.db` | SQLite（E1）；E2+ 改为 PostgreSQL |
| `PERSON_PORT` | `8081` | Person 服务监听端口 |

**启动服务**

```bash
# 开发模式（热重载）
pnpm dev:person

# 生产模式（编译后运行）
pnpm build
node --env-file=.env services/person/dist/main.js
```

**数据库操作**

```bash
# 同步 schema 到本地 SQLite（开发用）
pnpm db:push

# 查看数据（可视化界面）
pnpm db:studio
```
