# 系统架构设计

> 版本：v0.3
> 日期：2026-03-28

---

## 一、整体架构风格

ClawOffice 采用**微服务架构**，并遵循**实体独立原则**：

- **实体独立**：Person、Company、Tool 均为独立中心，可单独部署、单独使用，无强制依赖关系
- **可选关联**：实体间关系通过关联表动态绑定，不通过层级包含表达
- **API First**：所有功能通过 API 直接可用，UI 是可选的组合展示层
- **故障隔离**：任意单一服务的故障不影响其他服务的正常运行

服务间通信方式：
- **同步调用**：HTTP REST（查询类、低延迟操作）
- **异步消息**：BullMQ + Redis（任务执行、Worker 调度、Person 间通信）

---

## 二、实体模型

### 2.1 Person 是基础实体

**组合（非继承）方式**区分三种认知类型：

```
┌─────────────────────────────────────────────────────────────────┐
│                        Person（基础实体）                          │
│                                                                 │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐ │
│  │ 身份层      │  │ 能力层      │  │ 状态层                   │ │
│  │ Identity   │  │ Capability  │  │ State                   │ │
│  │ name/role  │  │ skills[]    │  │ activityStatus/location │ │
│  │ personality│  │ proficiency │  │ isOnline                │ │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘ │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │ 认知层 Cognition（可选，组合挂载）                          │   │
│  │                                                         │   │
│  │  HUMAN → 无 Cognition  （真实人类，本人自行思考）           │   │
│  │  AI    → mode = LLM   （大语言模型驱动，需 BrainConfig）  │   │
│  │  ROBOT → mode = RULE  （规则引擎驱动，Phase E4+）        │   │
│  └─────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

**Employee（员工）不是 Person 的子类型**，而是 Person 加入公司后被赋予的角色身份，存储在公司模块的 `company_member` 关联表中。

**Worker 不是一个实体类型**，而是描述「Person 处于任务执行状态」的运行时概念。

### 2.2 实体间可选关联

三个核心实体均为**独立的一等公民**，关联关系完全可选：

```
┌──────────────────────────────────────────────────────────────┐
│                        关联关系（均为可选）                      │
│                                                              │
│   ┌──────────┐   0..N   ┌──────────┐   0..N   ┌──────────┐  │
│   │  Person  │◄────────►│ Company  │          │   Tool   │  │
│   │(独立实体) │          │(独立实体) │◄────────►│(独立实体) │  │
│   └──────────┘          └──────────┘          └──────────┘  │
│         │                                           ▲        │
│         └───────────────────0..N───────────────────┘        │
│                                                              │
│  Person 可直接使用 Tool（无需 Company）                         │
│  Company 可管理 Tool（无需 Person）                            │
│  Tool 可直接调用（无需 Person 或 Company）                      │
└──────────────────────────────────────────────────────────────┘
```

### 2.3 关联表（数据库层）

关系通过独立的关联表维护，不通过外键硬依赖：

| 关联表 | 字段 | 说明 |
|--------|------|------|
| `company_member` | company_id, person_id, role, joined_at | 公司与 Person 的关联（Person 在此成为"员工"） |
| `company_tool` | company_id, tool_id, permissions, granted_at | 公司对工具的授权 |
| `person_tool` | person_id, tool_id, permissions, granted_at | Person 对工具的授权 |

### 2.4 工具归属与转移规则

工具有且只有**一个拥有者**（`owner_id` + `owner_type`），拥有者决定资产归属：

| 场景 | 规则 |
|------|------|
| 工具归属公司 | Person 只有使用权；Person 出售时，工具留在公司 |
| 工具归属 Person | Person 出售时，工具随 Person 一起转移给新拥有者 |
| 公司出售工具 | 创建一份副本（新独立资产），副本归属买方；原工具不变 |
| 副本溯源 | 副本记录 `source_tool_id`，可追踪来源（市场模块使用） |

### 2.5 运行时上下文合并

Person（AI 或 ROBOT 类型）执行任务时，根据当前关联状态动态合并可用能力：

```
Person 独立运行：
  可用工具    = Person 自身关联的工具
  Cognition  = Person 私有配置

Person 在 Company 内运行：
  可用工具    = Person 自身工具 ∪ Company 授权给该 Person 的工具
  Cognition  = Person 私有配置 > Company 配置 > 系统默认

Person 同时关联多个 Company（兼职）：
  按本次任务所属 Company 上下文执行
```

---

## 三、服务清单

| 服务名 | 对应模块 | 端口 | 职责 |
|--------|---------|------|------|
| `ui-service` | UI 模块 | 3000 | Vue3 前端，可视化场景 + 交互 |
| `gateway-service` | 接口模块 | 8080 | API Gateway，对外唯一入口，鉴权/路由/限流 |
| `person-service` | 人员模块 | 8081 | Person 实体 CRUD，SOUL 管理，Cognition 配置 |
| `worker-engine` | Worker 执行引擎 | 8082 | AI/ROBOT 类型 Person 的运行时，任务执行，工具调用 |
| `company-service` | 公司模块 | 8083 | 公司组织管理、任务分发协调（Phase C1+） |
| `tool-service` | 工具模块 | 8084 | 工具定义、归属、权限管理（Phase T1+） |
| `asset-service` | 模型模块 | 8085 | 视觉资产（贴图/模型/动画）存储与分发 |
| `data-service` | 数据模块 | 内部库 | 统一数据存取层（共享库，不独立部署） |

---

## 四、服务间通信详细设计

### 4.1 同步通信（REST）

```
UI ──HTTP──► Gateway ──HTTP──► person-service
                          └──HTTP──► company-service
                          └──HTTP──► tool-service
                          └──HTTP──► asset-service
```

Gateway 负责鉴权，通过后将请求转发给对应服务，服务间不直接暴露端口给外部。

### 4.2 异步通信（BullMQ）

```
company-service
      │
      │  push job: execute_task
      ▼
   Redis Queue
      │
      │  pull job
      ▼
 worker-engine
      │
      │  执行中：调用 tool-service / person-service
      │
      │  push result: task_completed
      ▼
   Redis Queue
      │
      │  consume result
      ▼
company-service（更新任务状态，通知相关 Person）
```

### 4.3 消息队列分区

| Queue 名称 | 生产者 | 消费者 | 用途 |
|-----------|--------|--------|------|
| `task.execute` | company-service | worker-engine | 任务下发执行 |
| `task.result` | worker-engine | company-service | 任务结果回传 |
| `person.message` | company-service / worker-engine | worker-engine | Person 间异步通信 |
| `schedule.trigger` | 定时调度器 | company-service | 定时任务触发 |

---

## 五、各服务详细职责

### 5.1 gateway-service（接口模块）

- 所有外部请求的唯一入口
- JWT 鉴权：验证用户身份，注入用户上下文
- 路由转发：根据路径前缀转发到对应服务
- 限流：防止滥用
- WebSocket 代理：UI 的实时事件推送（Person 状态变更、任务进度）

---

### 5.2 person-service（人员模块）

- Person 实体 CRUD（支持 AI / HUMAN / ROBOT 三种认知类型）
- SOUL 的读取与写入（身份/能力/记忆/反思/关系五层）
- Cognition 管理：
  - LLM 模式：model_preference + credential 分离存储，credential 转移时强制清空
  - RULE 模式：规则配置（Phase E4+）
- Person 转移逻辑：credential 强制清空，其余完整保留
- 1 对 1 对话接口（Phase E1）

---

### 5.3 worker-engine（Worker 执行引擎）

这是从 backer-cloud-claw 中汲取经验后**全新搭建**的核心组件。

**设计原则**（针对 backer-cloud-claw 的已知问题）：

| 问题 | 对策 |
|------|------|
| 服务强耦合 | Worker（执行态 Person）无状态，所有状态写数据模块 |
| 失败级联 | 每个 Worker 任务独立，失败不影响其他 |
| 错误处理缺失 | 任务失败进入死信队列（DLQ），可重试/人工介入 |
| 代码混乱 | 严格分层：调度层/执行层/工具调用层/反思层 |

**内部流程**：

```
消费 task.execute
      │
      ▼
1. 加载 Person 的 SOUL（从 person-service）
2. 加载 Person 可用工具列表（从 tool-service）
3. 构建 Prompt（SOUL + 任务 + 历史记忆）
4. 调用 AI 模型（根据 Cognition.llm 配置）
5. 解析输出：
   ├── 工具调用 → 执行 tool-service 对应工具
   ├── 子任务委派 → push 到 person.message 队列
   └── 任务完成 → 触发反思流程
6. 反思：评估执行结果，更新 SOUL 记忆层和能力层
7. 推送结果到 task.result
```

---

### 5.4 company-service（公司模块，Phase C1+）

**组织层**：
- 公司 CRUD（创建/读取/更新/解散）
- Person 加入/离开公司（维护 company_member 关联）
- 部门管理、角色权限

**协调层**：
- 接收用户/外部指令，拆解为任务
- 将 AI/ROBOT 类型 Person 的任务推入 `task.execute` 队列
- 将 HUMAN 类型 Person 的任务转为「待办通知」推送到 UI

---

### 5.5 tool-service（工具模块，Phase T1+）

- 工具定义注册（工具元信息、接入方式、输入输出 Schema）
- 工具归属管理（属于公司或 Person）
- 工具使用授权（拥有 ≠ 可使用，需显式授权）
- 工具调用代理：worker-engine 通过 tool-service 统一调用工具
- 工具使用记录

---

### 5.6 asset-service（模型模块）

- 视觉资产元信息管理（名称、类型、标签、版本）
- 资产文件存储（对接 MinIO）
- 资产分类：角色贴图、场景地图、动画、表情

---

## 六、数据流示例

### 示例：用户向 AI 类型 Person「Alice」下达任务

```
用户（UI）
  │  POST /api/tasks  { personId: alice, content: "分析本周销售数据" }
  ▼
gateway-service（鉴权 → 转发）
  ▼
company-service
  │  1. 创建任务记录
  │  2. 查询 Alice 的 cognitiveType → AI
  │  3. 推送 job 到 task.execute 队列
  ▼
worker-engine（消费 job）
  │  1. 拉取 Alice 的 SOUL
  │  2. 拉取 Alice 的可用工具列表
  │  3. 构建 Prompt，调用 AI 模型（Cognition.llm）
  │  4. AI 决定调用「数据分析工具」
  │  5. 调用 tool-service 执行工具
  │  6. 获得结果，生成分析报告
  │  7. 触发反思，更新 Alice 的记忆
  │  8. 推送结果到 task.result 队列
  ▼
company-service（消费结果）
  │  更新任务状态 → 推送 WebSocket 事件
  ▼
gateway-service（WebSocket 推送）
  ▼
用户（UI）收到任务完成通知
```

---

## 七、Phase E1 服务启动顺序

```
（SQLite 模式，无需数据库服务）
person-service ──► worker-engine ──► gateway-service ──► web

（PostgreSQL 模式）
PostgreSQL → Redis
  └──────────────────► person-service
  └──────────────────► worker-engine（依赖 person-service）
  └──────────────────► gateway-service（依赖所有业务服务就绪）
  └──────────────────► web（最后启动）
```

所有服务均实现 `/health` 端点，部署脚本通过 healthcheck 确认就绪后再启动下一层。
