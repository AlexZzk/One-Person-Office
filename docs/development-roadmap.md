# 开发路线图

> 版本：v0.2
> 日期：2026-03-28

---

## 一、总体开发顺序

```
前置：Monorepo 骨架
  └─► 人员模块（E1 → E5）      ← 最优先：Person 是一切的基础
        └─► 工具模块（T1 → T3）    ← E1 完成后可并行开始
        └─► 公司模块（C1 → C3）    ← E1 完成后开始；让 Person 入驻公司
              └─► UI 模块（U1 → U3）
              └─► 资产模块（A1）
                    └─► 市场模块（Phase 2）
```

**原则**：每个阶段（E1、T1 等）完成后都有独立可用的里程碑，后续模块在已有能力上叠加，不重写。

---

## 二、前置：Monorepo 骨架

**状态**：✅ 已完成并验证

**产出**：
- pnpm workspace 多包管理
- 共享类型包（`packages/shared`）
- 数据访问包（`packages/data-access`，含 Prisma）
- 三个 NestJS 服务骨架：`gateway`、`person`、`worker-engine`
- Vue3 前端骨架：`apps/web`
- Docker Compose（PostgreSQL + Redis）
- 一键启动脚本（Linux/Mac/Windows 三平台）

**验收**：所有服务编译通过，`/health` 端点正常响应 ✅

---

## 三、人员模块开发计划

人员模块构建**「人（Person）」**这一基础实体。不论 AI、机器人，还是真实用户，都是 Person 的具体形式，通过认知层（Cognition）的组合配置区分。

### Phase E1：核心实体 + 1 对 1 对话

**目标**：定义真正的「人」，创建一个有人格的 AI 类型 Person，通过 API 与他对话

**开发内容**：
- Prisma schema：Person（Identity + SOUL + State）+ Cognition（LLM 模式）+ TodoItem（Action 层）
- `person-service`：Person CRUD，支持 AI / HUMAN / ROBOT 三种认知类型
- Cognition 管理：LLM 配置（provider/model/token），credential 与 model_preference 分离
- 消息接收：`POST /persons/:id/messages`，intent 区分 COMMAND / CHAT，转 TodoItem 或直接响应
- `worker-engine` 最小版：轮询 TodoItem → 加载 SOUL → 构建 Prompt → 调用 AI → 返回响应
- `gateway-service` 最小版：路由转发 + JWT 鉴权
- 共享类型：PersonDTO（含独立的 identity / soul 字段）、TodoItem、SendMessageDTO

**验收**：
```
POST /persons                    → 创建 AI 类型 Person「Alice」（SOUL + Cognition）
POST /chat/:personId             → 发消息给 Alice
                                 → Alice 用她的性格和风格回应
GET  /persons/:personId          → 查看 Alice 的完整信息
```

**里程碑意义**：有了这个，就能演示"有人格的 AI"，验证整体架构可行。「人」的概念落地。

---

### Phase E2：记忆系统

**状态**：✅ 已完成（2026-04-05）

**目标**：Person 能记住之前的对话，表现出"认识你"的感觉

**已实现内容**：
- 数据库切换到 PostgreSQL + pgvector 扩展
- `EpisodicMemory` 模型：存储 LLM 生成的会话摘要 + pgvector 向量
- `EmbeddingService`：OpenAI 兼容协议（官方 API / Ollama / vLLM），多级配置优先级
- `MemoryService`：`summarizeAndStore()`（关闭 Session 触发）+ `retrieveRelevant()`（对话前检索）
- `Person.memoryEnabled` 开关：默认关闭，用户可单独为每个 Person 启用
- Embedding 配置层级：`Person.Cognition` 个人配置 → 系统 `.env` 默认配置
- Session 关闭 API：`POST /chats/:id/sessions/:sessionId/close`
- 优雅降级：FileStore / 无 pgvector 时记忆功能静默跳过，不影响正常对话
- 前端：Session 关闭按钮、Person 记忆开关、Cognition Embedding 配置界面

**使用方式**：
1. 启动 PostgreSQL + pgvector（docker compose up -d postgres）
2. 在 `.env` 配置 `DATABASE_URL` + `EMBEDDING_*` 或在 Person 的大脑配置中设置个人 Embedding
3. 在 Person 详情页启用「记忆系统」开关
4. 与 Person 对话，关闭话题（Session）后触发记忆生成
5. 下次对话时 Person 会自动检索相关历史经历

**验收**：
```
第一次：告诉 Alice 你喜欢喝咖啡 → 关闭话题（触发记忆写入）
新会话：问 Alice 你之前说过喜欢什么？
      → Alice 能回忆起"你提过喜欢咖啡"
```

---

### Phase E3：反思系统

**目标**：Person 能在工作后自我成长，技能熟练度随经历动态变化

**开发内容**：
- 反思 Prompt 模板（任务目标 + 执行过程 + 结果 → 自评 + 经验总结 + 技能调整）
- 对话/任务结束后触发反思（异步，不阻塞主流程）
- 解析反思结果，更新技能熟练度
- 反思记录写入情节记忆

**验收**：
```
多次完成编程相关对话后
→ Alice 的「编程技能」熟练度有所提升
→ 可查询 Alice 的反思记录列表
```

---

### Phase E4：行为系统

**目标**：Person（AI/ROBOT 类型）在空闲时有自主行为，不再是"等待被调用的函数"

**核心概念**：
- **被动行为（Reactive）**：收到消息/任务 → 响应执行（E1 已实现）
- **主动行为（Proactive）**：无任务时 → 自主触发（本阶段新增）

**开发内容**：
- 行为定义 Schema（触发条件、执行逻辑、优先级）
- ROBOT 认知类型正式启用（规则引擎驱动 Cognition.mode = RULE）
- 内置基础行为：
  - `idle_reflection`：空闲超过 N 分钟，自动整理近期记忆
  - `status_update`：定时更新自身状态描述
- Worker 引擎 Idle Loop：定时扫描空闲 Person，触发对应主动行为
- Person 状态机：`idle` / `busy` / `reflecting`（`wandering` 预留，办公室阶段启用）

**验收**：
```
Person 长时间无任务
→ 自动触发 idle_reflection
→ 状态变为 reflecting，完成后回到 idle
→ 可查询 Person 当前状态和最近行为日志
```

---

### Phase E5：真人 Person + 关系层

**目标**：真实用户可作为 HUMAN 类型 Person 参与，Person 间建立协作关系网络

**开发内容**：
- HUMAN 类型 Person Profile（无 Cognition，无自主行为）
- HUMAN 任务收件箱（接收委派任务，通过 API/UI 手动完成）
- 关系层 Schema（target_person_id、trust_score、collaboration_count、notes）
- 关系更新 Hook：每次协作完成后自动更新双方关系层

**验收**：
```
创建 HUMAN 类型 Person 账号
→ 接收 AI 类型 Person 委派的任务
→ 手动完成后，AI Person 关系层中记录协作历史
→ 多次协作后 trust_score 有变化
```

---

## 四、人员模块完成后：下一个模块

人员模块的 **E1 完成后**，即可开始以下模块（不必等到 E5）：

### 工具模块（Tool Module）

**为什么此时开始**：工具是独立实体，与 Person 无强依赖。E1 的 worker-engine 已具备调用工具的接口预留。

**开发阶段**：
| 阶段 | 内容 |
|------|------|
| T1 | 工具定义 + 注册（元信息、inputSchema、handler） |
| T2 | 归属管理（公司工具/Person 工具）+ 使用授权 |
| T3 | 工具直接调用 API（无需 Person）+ 副本机制 |

---

### 公司模块（Company Module）

**为什么此时开始**：有了 Person 才有组织的意义。E1 提供的 Person CRUD 是公司模块的基础。公司模块通过 `company_member` 表让 Person「成为员工」。

**开发阶段**：
| 阶段 | 内容 |
|------|------|
| C1 | 公司 CRUD + Person 关联（company_member 表，Person 在此获得「员工」身份） |
| C2 | 任务协调层（任务分发给 AI/HUMAN/ROBOT 类型 Person）+ 调度层（定时任务） |
| C3 | 多 Worker 协作（任务委派链）+ 公司内广播通信 |

**E1 + C1 组合**：可以把多个 Person 组织进一家公司并协调工作。

---

### UI 模块（UI Module）

**为什么在公司模块后开始**：UI 需要展示"公司场景"，没有公司模块就只是一个普通的管理界面。

**开发阶段**：
| 阶段 | 内容 |
|------|------|
| U1 | 基础管理界面（Person 列表、创建、对话、工具管理）← 可在 E1 后开始 |
| U2 | 2D 办公室场景（Gather 风格，Person 可视化在场景中）← 需要 C1 |
| U3 | 实时状态更新（WebSocket 推送 Person 状态、任务进度）← 需要 C2 |

---

### 资产模块（Asset Module）

**配合 UI 模块 U2 阶段开始**：为 Person 提供视觉形象（2D 贴图/动画），不影响核心功能。

---

## 五、完整时间线（模块视角）

```
Monorepo 骨架 ✅
    │
    ▼
E1：Person 核心实体 + 对话 ────────────────────────────────────────┐
    │                                                             │
    ├──► T1：工具定义注册                                          │
    │         └──► T2：归属授权                                    ▼
    │                   └──► T3：直接调用                     U1：管理界面
    │                                                             │
    └──► C1：公司 + Person 关联（Person 在此成为"员工"）            │
              └──► C2：任务协调调度                                 ▼
                        └──► C3：多 Worker 协作            U2：2D 办公室场景
                                                                  │
E2：记忆系统                                                       ▼
E3：反思系统                                             U3：实时状态推送
E4：行为系统 + ROBOT 类型激活 ──────────────────────► U2 激活 wandering 行为
E5：HUMAN Person + 关系层
    │
    ▼
  资产模块（A1：视觉资产管理）
    │
    ▼
  市场模块（Phase 2：Web3 资产交易）
```

---

## 六、各模块独立验收标准

每个模块完成后，不依赖 UI，通过 API 即可验收：

| 模块 | 独立验收方式 |
|------|------------|
| 人员模块 E1 | `curl` 创建 AI 类型 Person + 发消息，收到有人格的回复 |
| 人员模块 E2 | 新会话中 Person 能引用旧对话内容 |
| 工具模块 T1 | `POST /tools/:id/execute` 直接触发工具 |
| 公司模块 C1 | API 创建公司，关联 Person，查询公司成员 |
| 公司模块 C2 | API 下达任务，任务自动分发给对应 Person 并执行 |
| UI 模块 U1 | 浏览器打开，能完成 Person 创建和对话 |
