# 情节记忆系统（Episodic Memory）

> 版本：v1.0
> 日期：2026-04-05
> 阶段：Phase E2

---

## 一、概述

情节记忆让 AI Person 具备**跨会话记忆能力**——能记住之前的对话经历，表现出真正"认识你"的感觉，而非每次都从零开始。

**核心流程**：
```
用户与 AI 对话 → 关闭话题（Session）
      │
      ▼
MemoryService.summarizeAndStore()
  ├── 加载 Session 全部消息
  ├── LLM 从 AI Person 视角生成摘要（2-5 句）
  ├── EmbeddingService 将摘要转为向量
  └── 存入 EpisodicMemory 表（PostgreSQL + pgvector）

下次对话开始时（CognitionService.thinkForChat）
  ├── EmbeddingService 将当前消息转为向量
  ├── pgvector 余弦相似度检索 Top-K 历史记忆
  └── 相关摘要注入 System Prompt → 上下文感知回复
```

---

## 二、启用条件

记忆功能需要以下全部条件同时满足：

| 条件 | 说明 |
|------|------|
| PostgreSQL + pgvector | 数据库支持向量存储 |
| Person.memoryEnabled = true | 每个 Person 独立开关，默认关闭 |
| Embedding 配置 | Person 个人配置 或 系统 .env 配置 |

**任一条件不满足时，记忆功能静默跳过，不影响正常对话**。

---

## 三、Embedding 配置层级

优先级从高到低：

```
1. Person 个人配置（Cognition.embeddingProvider/Model/Token/BaseUrl）
      ↓ 未配置则
2. 系统环境变量（EMBEDDING_PROVIDER/MODEL/TOKEN/BASE_URL）
      ↓ 未配置则
3. 记忆功能不可用（静默降级）
```

**支持的 Provider**：
- `openai`：调用 OpenAI 官方 Embedding API（`text-embedding-3-small` 等）
- `custom`：OpenAI 兼容协议，支持 Ollama / vLLM / One-API 等本地或自部署模型

**配置示例（.env）**：
```bash
# 使用 OpenAI
EMBEDDING_PROVIDER=openai
EMBEDDING_MODEL=text-embedding-3-small
EMBEDDING_TOKEN=sk-...

# 使用 Ollama（本地）
EMBEDDING_PROVIDER=custom
EMBEDDING_MODEL=nomic-embed-text
EMBEDDING_TOKEN=ollama
EMBEDDING_BASE_URL=http://localhost:11434/v1
```

---

## 四、记忆触发时机

**仅当用户主动关闭 Session（话题）时触发**。

这是设计决策：Session 关闭 = 项目完成，此时生成记忆语义最完整、信息价值最高。

```
用户点击「关闭当前话题（项目完成）」
      │
      ▼
POST /chats/:chatId/sessions/:sessionId/close
      │
      ▼
ChatService.closeSession()
  ├── 标记 Session.status = "closed"
  └── 对每个 AI 参与者（memoryEnabled=true）：
      异步触发 MemoryService.summarizeAndStore()（不阻塞响应）
```

**不触发记忆的情况**：
- N 条消息阈值（仅是上下文窗口大小概念，不触发持久化记忆）
- Session 自然超时
- 系统重启

---

## 五、记忆检索

每次 AI 生成回复前，自动检索相关历史经历：

```typescript
// CognitionService.thinkForChat() 中
if (person.memoryEnabled) {
  const relevantMemories = await memoryService.retrieveRelevant(
    personId,
    userMessage,  // 当前消息作为查询
    cognition,
    topK = 3,     // 最多检索 3 条
  )
  // 注入 System Prompt：
  // "--- Relevant Past Experiences ---
  //  [Memory 1]: 上周与用户讨论了项目A的需求，最终确定了三个优先功能...
  //  [Memory 2]: ..."
}
```

检索算法：余弦距离（pgvector `<=>` 操作符）

---

## 六、数据模型

```sql
CREATE TABLE episodic_memories (
  id           TEXT PRIMARY KEY,
  person_id    TEXT NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  source_type  TEXT NOT NULL,  -- "chat_session" | "reflection"
  source_id    TEXT NOT NULL,  -- ChatSession.id or ReflectionRecord.id
  chat_id      TEXT,           -- 便于追溯原始对话
  summary      TEXT NOT NULL,  -- LLM 生成的摘要（人类可读）
  embedding    vector(1536),   -- pgvector 向量（维度由 EMBEDDING_DIMENSIONS 决定）
  importance   FLOAT DEFAULT 0.5,
  access_count INT DEFAULT 0,
  accessed_at  TIMESTAMP,
  created_at   TIMESTAMP DEFAULT NOW()
);

-- 索引（按 person 分区的向量检索）
CREATE INDEX ON episodic_memories (person_id);
```

---

## 七、优雅降级

系统设计保证在无记忆环境下完全可用：

| 场景 | 行为 |
|------|------|
| `STORAGE_ADAPTER=file`（FileStore） | `isVectorAvailable()` 返回 false；所有记忆操作静默跳过 |
| PostgreSQL 未安装 pgvector | 首次查询 `episodic_memories` 失败 → 缓存 false → 后续跳过 |
| Embedding 未配置 | `EmbeddingService.isConfigured()` 返回 false → 跳过 |
| `Person.memoryEnabled = false` | 调用方检查 → 不调用 MemoryService |
| LLM 摘要生成失败 | try-catch 捕获 → warn 日志 → 不存储 → 不影响主流程 |

---

## 八、FileStore 模式说明

FileStore 不支持向量检索，但提供以下：
- `createEpisodicMemory()`：将摘要存储到 JSON 文件（无向量字段）
- `findEpisodicMemories()`：按时间返回记忆列表
- `searchEpisodicMemoriesByVector()`：始终返回空数组
- `isVectorAvailable()`：始终返回 false

这意味着在 FileStore 模式下：
- 记忆写入会被静默跳过（因为 `isVectorAvailable() = false`）
- 用户不会看到错误，只是记忆功能不可用
- 切换到 PostgreSQL 后自动启用（存量 JSON 数据不迁移）

---

## 九、API

### 关闭 Session（触发记忆）
```
POST /chats/:chatId/sessions/:sessionId/close
Response: 204 No Content
```

### 开关 Person 记忆
```
PATCH /persons/:id
Body: { "memoryEnabled": true }
```

### 配置 Person Embedding
```
PATCH /persons/:id/cognition
Body: {
  "embeddingProvider": "openai",
  "embeddingModel": "text-embedding-3-small",
  "embeddingToken": "sk-..."
}
```

---

## 十、相关文件

| 文件 | 说明 |
|------|------|
| `services/person/src/memory/embedding.service.ts` | Embedding API 调用，多级配置解析 |
| `services/person/src/memory/memory.service.ts` | 核心记忆逻辑（写入/检索/降级） |
| `services/person/src/memory/memory.module.ts` | NestJS 模块定义 |
| `services/person/src/cognition/cognition.service.ts` | 对话前注入相关记忆 |
| `services/person/src/chat/chat.service.ts` | `closeSession()` 触发记忆写入 |
| `services/person/src/storage/store.interface.ts` | 记忆存储抽象接口 |
| `services/person/src/storage/prisma.store.ts` | pgvector 实现 |
| `services/person/src/storage/file.store.ts` | 降级 stub 实现 |
| `packages/data-access/prisma/schema.prisma` | EpisodicMemory 模型定义 |
