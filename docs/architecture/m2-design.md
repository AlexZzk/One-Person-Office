# M2 设计 + 实施情况

> 状态：✅ 已完成（2026-05-08）
> 路线图条目：[development-roadmap.md → M2](../development-roadmap.md)
> 关联：[m1-design.md](./m1-design.md)（数据模型来源）

## 一、目标

让 CEO 在一个页面上一眼看到"我的公司现在在干什么"：

- 委派树（CEO → PM → Dev 的任务结构，含子任务等待关系）
- 活跃项目 / open PR 队列
- AI 成员当前活动（busy / idle / reflecting / wandering / offline 实时状态）
- 阻塞点高亮（M1 的 `blockedReason` 上来了直接看到）

## 二、CEO 拍板的设计选择

| 选项 | 选择 | 说明 |
|------|------|------|
| 委派树展示形态 | **图形化树状图** | 用 `@vue-flow/core`；节点卡片自定义 |
| 实时刷新机制 | **30s 轮询** | 不引入 SSE / WebSocket；简单可靠 |
| 前端组件库 | **继续 Element Plus** | 零迁移成本 |
| 顺序 | **先 M2.5 子集（删 Capability）→ 再 M2** | M2.5 删了 ~1134 行（commit `0a8cd2b`） |

## 三、实现总览

### 3.1 后端：单一聚合端点

**路由**：`GET /companies/:id/dashboard`（mount 在 company-service）

**返回结构**：
```ts
interface CompanyDashboardDTO {
  companyId: string
  companyName: string
  generatedAt: Date

  // 成员 + 实时活动状态（来自 person.activityStatus + currentActivity）
  members: Array<{
    personId, name, role, title,
    activityStatus,        // 'idle' | 'busy' | 'reflecting' | 'wandering' | 'offline'
    currentActivity,       // 自由文本，如 "正在编写 LoginButton.tsx"
    isOnline, lastSeenAt,
    cognitiveType,
  }>

  projects:     ProjectDTO[]                  // 仅 status=active
  pushRequests: WorkspacePushRequestDTO[]     // 仅 status=open

  // 非终态 todos（带完整 M1 委派树字段）
  todos: Array<{
    id, personId, title, description, priority, status,
    sourceType, sourcePersonId,
    chatId, sessionId, projectId,
    parentTodoId,                   // M1: 父任务
    delegatedByPersonId,            // M1: 派给我的人
    waitingForTodoIds: string[],    // M1: 等待中的子任务
    blockedReason, blockedDetail,
    createdAt, startedAt, completedAt,
  }>
}
```

**实现要点**：

1. 新增 `IStore.findTodosByPersonIds(personIds, { excludeTerminal })` —— 一次拉到全公司的活跃 todo
2. `getDashboard()` 三个查询并行（`Promise.all`）：projects / pushRequests / todos
3. 委派树由前端从扁平 `todos` 数组用 `parentTodoId` 自行组装，后端不递归

**为什么聚合在后端而不让前端 N 次调用**：
- 公司 5 个成员就要 5 次 `/persons/:id/todos` + 1 次 PR + 1 次 projects = 7 个 RTT
- 单一聚合：1 个 RTT，GZIP 后 < 5KB
- 30s 轮询下后端压力可忽略

**BehaviorLog 暂未启用**：M2 直接读 `person.activityStatus + currentActivity`（worker-engine 的 `PersonStateService` 已实时维护）。BehaviorLog 表保留 schema，详细行为日志写入推到 M3 + AI Reviewer 一起做。

### 3.2 前端：CompanyDetailView 新增"看板"tab

**默认 tab 改为 dashboard**（旧默认是 members）。tab 顺序：看板 / 成员 / 工作空间。

**组件树**：

```
CompanyDetailView.vue
└── CompanyDashboardTab.vue          # 看板主容器
    ├── Summary cards                 # 项目数 / 任务数 / 阻塞数 / PR 数 / 在线 AI
    ├── DelegationTree.vue            # Vue Flow 图形化委派树
    ├── 三栏 grid
    │   ├── 活跃项目 list
    │   ├── PR 队列 list
    │   └── AI 活动流 list
    └── el-dialog (todo 详情)         # 点节点弹出，含父子链接、阻塞详情
```

### 3.3 委派树布局算法

**布局**：递归 BFS，按 `parentTodoId` 分层 → 每层水平铺开，子树宽度由其叶子节点数决定。

**简化版伪代码**：
```
placeSubtree(parentId, depth, xCursor):
  for child in childrenOf(parentId):
    subStart = cursor
    subEnd = placeSubtree(child.id, depth + 1, cursor)
    width = max(colWidth, subEnd - subStart)
    placed[child.id] = { x: subStart + width/2 - colWidth/2, y: depth * rowHeight }
    cursor = subStart + width
```

**节点视觉**：
- 状态色边框（`pending / in_progress / waiting_reply / waiting_for_subtasks / blocked / done`）
- 阻塞节点红色背景 + ⚠ 阻塞原因徽标
- 进行中边动画（`animated: true`）

### 3.4 30s 轮询

```ts
onMounted(() => {
  loadDashboard(false)
  dashboardTimer = setInterval(() => {
    if (activeMainTab.value === 'dashboard') loadDashboard(false)
  }, 30_000)
})
onUnmounted(() => clearInterval(dashboardTimer))
```

切到其他 tab 时不刷新。手动刷新按钮 `loadDashboard(true)` 显示错误 toast。
轮询时显示橙色"刷新中…"指示，不阻塞 UI。

## 四、文件清单

### 后端
- `services/company/src/storage/store.interface.ts` — 加 `findTodosByPersonIds`
- `services/company/src/storage/file.store.ts` — file 实现
- `services/company/src/storage/prisma.store.ts` — prisma 实现
- `services/company/src/company/company.service.ts` — `getDashboard()` 方法
- `services/company/src/company/company.controller.ts` — `GET /companies/:id/dashboard`

### 前端
- `apps/web/src/api/companies.ts` — `getCompanyDashboard()` + `CompanyDashboardDTO` / `DashboardTodo` / `DashboardMember` 类型
- `apps/web/src/components/dashboard/DelegationTree.vue` — Vue Flow 图形树（约 220 行）
- `apps/web/src/components/dashboard/CompanyDashboardTab.vue` — 看板主组件（约 380 行）
- `apps/web/src/views/CompanyDetailView.vue` — 加 tab + 30s 轮询
- `apps/web/package.json` — 加 `@vue-flow/core` 依赖

## 五、未实现 / 推迟

| 项 | 推迟到 | 原因 |
|----|--------|------|
| BehaviorLog 写入路径 | M3 | 需要配合 AI Reviewer + 工具调用日志一起改 |
| 真正的 Skill 按需注入 + UI | M2.5 完整版 | 当前只删了旧 Capability；新 Skill 包注入是另一个完整模块 |
| 委派树拖拽布局 | 长期 | 当前自动布局够用 |
| SSE 实时推送 | M3+ | 30s 轮询 CEO 验证够用，引入 SSE 要改 gateway 架构 |
| 历史快照 / 回放 | M4 | 当前看板是 live-only，归档项目去 M4 历史页 |

## 六、验收

- ✅ 委派树视图：从 CEO 顶层任务展开整棵树，点击节点看详情
- ✅ 公司看板：active 项目 / open PR / 活跃 todo / 阻塞点 / AI 活动 一屏内
- ✅ 数据来源：M1 提供的 `parentTodoId / waitingForTodoIds / blockedReason` 直接可用
- ✅ 性能：单一聚合端点，30s 轮询无肉眼可见负载
- ✅ 编译：4 服务 typecheck 通过；web 仅留 3 个 pre-existing TS 错误
