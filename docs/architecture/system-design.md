# 系统架构设计

> 版本：v0.2
> 日期：2026-03-28

---

## 一、整体架构风格

ClawOffice 采用**微服务架构**，并遵循**实体独立原则**：

- **实体独立**：Worker、Company、Tool 均为独立中心，可单独部署、单独使用，无强制依赖关系
- **可选关联**：实体间关系通过关联表动态绑定，不通过层级包含表达
- **API First**：所有功能通过 API 直接可用，UI 是可选的组合展示层
- **故障隔离**：任意单一服务的故障不影响其他服务的正常运行

服务间通信方式：
- **同步调用**：HTTP REST（查询类、低延迟操作）
- **异步消息**：BullMQ + Redis（任务执行、Worker 调度、员工间通信）

---

## 二、实体关系模型

### 2.1 实体与关联

三个核心实体均为**独立的一等公民**，关联关系完全可选：

```
┌──────────────────────────────────────────────────────────────┐
│                        关联关系（均为可选）                      │
│                                                              │
│   ┌──────────┐   0..N   ┌──────────┐   0..N   ┌──────────┐  │
│   │  Worker  │◄────────►│ Company  │          │   Tool   │  │
│   │(独立实体) │          │(独立实体) │◄────────►│(独立实体) │  │
│   └──────────┘          └──────────┘          └──────────┘  │
│         │                                           ▲        │
│         └───────────────────0..N───────────────────┘        │
│                                                              │
│  Worker 可直接使用 Tool（无需 Company）                         │
│  Company 可管理 Tool（无需 Worker）                            │
│  Tool 可直接调用（无需 Worker 或 Company）                      │
└──────────────────────────────────────────────────────────────┘
```

### 2.2 关联表（数据库层）

关系通过独立的关联表维护，不通过外键硬依赖：

| 关联表 | 字段 | 说明 |
|--------|------|------|
| `company_worker` | company_id, worker_id, role, joined_at | 公司与 Worker 的关联 |
| `company_tool` | company_id, tool_id, permissions, granted_at | 公司对工具的授权 |
| `worker_tool` | worker_id, tool_id, permissions, granted_at | Worker 对工具的授权 |

### 2.3 工具归属与转移规则

工具有且只有**一个拥有者**（`owner_id` + `owner_type`），拥有者决定资产归属：

| 场景 | 规则 |
|------|------|
| 工具归属公司 | Worker 只有使用权；Worker 出售时，工具留在公司 |
| 工具归属 Worker | Worker 出售时，工具随 Worker 一起转移给新拥有者 |
| 公司出售工具 | 创建一份副本（新独立资产），副本归属买方；原工具不变 |
| 副本溯源 | 副本记录 `source_tool_id`，可追踪来源（市场模块使用） |

### 2.4 运行时上下文合并

Worker 执行任务时，根据当前关联状态动态合并可用能力：

```
Worker 独立运行：
  可用工具  = Worker 自身关联的工具
  brain_config = Worker 私有配置

Worker 在 Company 内运行：
  可用工具  = Worker 自身工具 ∪ Company 授权给该 Worker 的工具
  brain_config = Worker 私有配置 > Company 配置 > 系统默认

Worker 同时关联多个 Company（兼职）：
  按本次任务所属 Company 上下文执行
```

---

## 三、服务清单

| 服务名 | 对应模块 | 职责 |
|--------|---------|------|
| `ui-service` | UI 模块 | Vue3 前端，可视化场景 + 交互 |
| `gateway-service` | 接口模块 | API Gateway，对外唯一入口，鉴权/路由/限流 |
| `company-service` | 公司模块 | 公司组织管理、任务分发协调 |
| `worker-engine` | Worker 执行引擎 | AI Worker 运行时，多 Worker 协作，工具调用 |
| `employee-service` | 员工模块 | 员工实体 CRUD，SOUL 管理，brain_config |
| `tool-service` | 工具模块 | 工具定义、归属、权限管理 |
| `asset-service` | 模型模块 | 视觉资产（贴图/模型/动画）存储与分发 |
| `data-service` | 数据模块 | 统一数据存取层（可选：作为内部库而非独立服务） |

> **关于 data-service**：数据模块优先以**共享库（npm package）**的形式在各服务内引用，而非独立部署为服务，以减少网络开销。若后续出现跨服务数据聚合需求，再提升为独立服务。

---

## 三、服务间通信详细设计

### 3.1 同步通信（REST）

```
UI ──HTTP──► Gateway ──HTTP──► company-service
                          └──HTTP──► employee-service
                          └──HTTP──► tool-service
                          └──HTTP──► asset-service
```

Gateway 负责鉴权，通过后将请求转发给对应服务，服务间不直接暴露端口给外部。

### 3.2 异步通信（BullMQ）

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
      │  执行中：调用 tool-service / employee-service
      │
      │  push result: task_completed
      ▼
   Redis Queue
      │
      │  consume result
      ▼
company-service（更新任务状态，通知相关员工）
```

### 3.3 消息队列分区

| Queue 名称 | 生产者 | 消费者 | 用途 |
|-----------|--------|--------|------|
| `task.execute` | company-service | worker-engine | 任务下发执行 |
| `task.result` | worker-engine | company-service | 任务结果回传 |
| `employee.message` | company-service / worker-engine | worker-engine | 员工间异步通信 |
| `schedule.trigger` | 定时调度器 | company-service | 定时任务触发 |

---

## 四、各服务详细职责

### 4.1 gateway-service（接口模块）

- 所有外部请求的唯一入口
- JWT 鉴权：验证用户身份，注入用户上下文
- 路由转发：根据路径前缀转发到对应服务
- 限流：防止滥用
- WebSocket 代理：UI 的实时事件推送（员工状态变更、任务进度）

**对外端口**：`8080`（HTTP + WebSocket）

---

### 4.2 company-service（公司模块）

**组织层**：
- 公司 CRUD（创建/读取/更新/解散）
- 员工加入/离开公司
- 部门管理、角色权限

**协调层**：
- 接收用户/外部指令，拆解为任务
- 将 AI Worker 任务推入 `task.execute` 队列
- 将真人员工任务转为「待办通知」推送到 UI
- 消费 `task.result` 队列，更新任务状态

**调度层**：
- 管理定时任务配置
- 触发 `schedule.trigger` 事件

---

### 4.3 worker-engine（Worker 执行引擎）

这是从 backer-cloud-claw 中汲取经验后**全新搭建**的核心组件。

**设计原则**（针对 backer-cloud-claw 的已知问题）：

| 问题 | 对策 |
|------|------|
| 服务强耦合 | Worker 无状态，所有状态写数据模块 |
| 失败级联 | 每个 Worker 任务独立，失败不影响其他 |
| 错误处理缺失 | 任务失败进入死信队列（DLQ），可重试/人工介入 |
| 代码混乱 | 严格分层：调度层/执行层/工具调用层/反思层 |

**内部流程**：

```
消费 task.execute
      │
      ▼
1. 加载员工 SOUL（从 employee-service）
2. 加载员工可用工具列表（从 tool-service）
3. 构建 Prompt（SOUL + 任务 + 历史记忆）
4. 调用 AI 模型（根据 brain_config）
5. 解析输出：
   ├── 工具调用 → 执行 tool-service 对应工具
   ├── 子任务委派 → push 到 employee.message 队列
   └── 任务完成 → 触发反思流程
6. 反思：评估执行结果，更新 SOUL 记忆层和能力层
7. 推送结果到 task.result
```

**多 Worker 协作模式**：

```
主 Worker（Task Orchestrator）
  ├── 分析任务，识别需要协作的子任务
  ├── 向员工 B 发送 task_delegation 消息
  ├── 等待员工 B 完成（异步，不阻塞）
  └── 汇总所有子任务结果，生成最终输出
```

---

### 4.4 employee-service（员工模块）

- 员工实体 CRUD
- SOUL 的读取与写入（身份/能力/记忆/反思/关系五层）
- brain_config 管理（model_preference + credential 分离）
- 员工转移逻辑：credential 强制清空，其余完整保留
- 员工类型管理：AI Worker / 真人员工 / 混合员工

---

### 4.5 tool-service（工具模块）

- 工具定义注册（工具元信息、接入方式、输入输出 Schema）
- 工具归属管理（属于公司或员工）
- 工具使用授权（拥有 ≠ 可使用，需显式授权）
- 工具调用代理：worker-engine 通过 tool-service 统一调用工具
- 工具使用记录

---

### 4.6 asset-service（模型模块）

- 视觉资产元信息管理（名称、类型、标签、版本）
- 资产文件存储（对接 MinIO）
- 资产分类：角色贴图、场景地图、动画、表情
- 资产加载接口：UI 通过 CDN URL 直接加载，不走 gateway

---

## 五、数据流示例

### 示例：用户向 AI 员工 Alice 下达任务

```
用户（UI）
  │  POST /api/tasks  { employeeId: alice, content: "分析本周销售数据" }
  ▼
gateway-service（鉴权 → 转发）
  ▼
company-service
  │  1. 创建任务记录（PostgreSQL）
  │  2. 查询 Alice 是否为 AI Worker → 是
  │  3. 推送 job 到 task.execute 队列
  ▼
worker-engine（消费 job）
  │  1. 拉取 Alice 的 SOUL
  │  2. 拉取 Alice 的可用工具列表
  │  3. 构建 Prompt，调用 AI 模型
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
用户（UI）收到任务完成通知，展示 Alice 的分析结果
```

---

## 六、端口规划（本地开发）

| 服务 | 端口 |
|------|------|
| ui-service | 3000 |
| gateway-service | 8080 |
| company-service | 8081 |
| worker-engine | 8082 |
| employee-service | 8083 |
| tool-service | 8084 |
| asset-service | 8085 |
| PostgreSQL | 5432 |
| Redis | 6379 |
| MinIO | 9000 / 9001（Console） |

---

## 七、Phase 1 服务启动顺序

```
PostgreSQL → Redis → MinIO
      └──────────────────► employee-service
      └──────────────────► tool-service
      └──────────────────► asset-service
      └──────────────────► company-service（依赖 employee + tool）
      └──────────────────► worker-engine（依赖 employee + tool + company）
      └──────────────────► gateway-service（依赖所有业务服务就绪）
      └──────────────────► ui-service（最后启动）
```

所有服务均需实现 `/health` 端点，部署脚本通过 healthcheck 确认就绪后再启动下一层。
