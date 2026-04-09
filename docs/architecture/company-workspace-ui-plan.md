# Company 页面重构规划（含 Workspace / MR）

> 目标：在不牺牲“公司信息 + 成员管理”可用性的前提下，把 Workspace 协作（PR/MR）纳入同一信息架构。

## 1. 现状与问题

当前 Company 详情页主要是：
1. 左侧公司简介信息；
2. 右侧成员列表。

当引入 Workspace/MR 后，如果继续堆在同一页面会出现：
- 信息层级冲突（成员信息和 MR 信息都很重）；
- 页面过长、操作路径混乱；
- 审核动作（approve/merge）不易被聚焦。

## 2. 重构目标

- **单操作者视角**：系统只有你一个真人操作者（Owner），其他基本是 AI Person，不做“多角色导向 UI”。  
- **PR 独立入口**：把 PR 从 Company 详情中解耦，单独做一级菜单，像 GitHub 仓库 PR 列表一样集中审核。  
- **公司页面回归管理职责**：Company 页面继续负责组织信息与设置，不被高频审核流打乱。

## 3. 页面信息架构（IA）

## 3.1 一级导航（保持不变）

侧边栏仍保留：
- Dashboard
- Persons
- Companies
- Conversations
- Settings

> 不建议把 Workspace 做成一级菜单，Workspace 是 Company 上下文内的子域。

## 3.2 Company 详情页二级导航（调整后）

在 `CompanyDetailView` 内新增 Tab 导航：

1. **概览（Overview）**
   - 公司基本信息、成员构成、关键指标卡片。
2. **成员（Members）**
   - 现有成员列表 + 添加/移除 + 角色/职位管理。
3. **Workspace**
   - 工作空间配置（共享目录、成员工作目录、项目目录映射）。
4. **交付记录（Deliveries）**（可在第二阶段上）
   - merged snapshot、变更文件清单、责任人、时间线。

## 4. 独立 PR 菜单页面规划（一级菜单）

新增一级菜单：`PR`

路由：`/pull-requests`

页面目标：全局汇总所有公司、所有项目的 PR，支持快速筛选和审核。

## 4.1 顶部统计区（KPI）

- Open PR 数
- 待我审核
- 今日合并数
- 最近一次合并时间

## 4.2 主体列表（GitHub 风格）

- 必须可区分维度：
  - 公司（company）
  - 项目文件夹（projectPath）
  - 分支（sourceBranch -> targetRef）
- 筛选：状态（open/approved/merged/rejected）
- 过滤：公司、项目、任务号、提交人、分支名
- 排序：创建时间 / 更新时间
- 列表列建议：
  - 公司
  - 项目
  - 任务
  - 分支
  - 状态
  - 创建时间
  - 操作（进入公司 / 打开详情）

详情面板（可右侧抽屉）：
1. 基础信息（task、分支、摘要、公司、项目）
2. Commit 列表
3. 审查记录
4. 审核与合并按钮

## 4.3 新建 PR 流程（Drawer）

点击「发起 MR/PR」打开侧滑：
- personId（默认当前用户）
- sourceBranch
- targetRef（默认 `shared/main`）
- taskId
- summary

提交前联动后端校验：若分支无 commit，直接提示并阻止提交。

## 5. 组件拆分建议（按独立 PR 页面）

在 `apps/web/src/components/company/` 下新增：

- `PullRequestsToolbar.vue`（全局筛选工具条）
- `PullRequestsTable.vue`（PR 列表主表）
- `PullRequestDetailDrawer.vue`（详情/审核抽屉）
- `WorkspacePrList.vue`（左栏列表）
- `WorkspacePrDetail.vue`（右栏详情）
- `WorkspaceCreatePrDrawer.vue`（发起 PR）
- `WorkspaceReviewTimeline.vue`（审查历史）

> 复用现有 Element Plus：`el-tabs`, `el-table`, `el-drawer`, `el-descriptions`, `el-timeline`。

## 6. 路由与状态管理规划

## 6.1 路由

新增独立路由：
- `/pull-requests`（全局 PR 列表）

保留公司详情：
- `/companies/:id`（组织信息与设置）

## 6.2 Pinia store 扩展

在 `companies` store 内增加 workspace 相关状态：
- `workspacePrs`
- `workspacePrDetail`
- `workspaceReviews`
- `workspaceStats`
- `workspaceFilters`

并封装 actions：
- `fetchWorkspacePrs`
- `createWorkspacePr`
- `reviewWorkspacePr`
- `mergeWorkspacePr`
- `fetchWorkspaceReviews`

## 7. 交互细节（避免后续返工）

- 状态颜色统一：
  - open=info
  - approved=success
  - merged=primary
  - rejected=danger
- 所有危险动作（reject/merge）都需二次确认。
- merge 成功后：
  - toast 提示 + 刷新列表 + 自动切换到 merged 详情；
  - 显示返回 `sharedSnapshotId` 便于复制。
- review/comment 支持 Markdown（第二阶段可做）。

## 8. 分阶段交付建议

### Phase A（本周）
- 完成二级导航重构 + Workspace PR 列表/详情/操作闭环。

### Phase B（下周）
- 增加 Deliveries 交付记录页，接入 merged snapshot 时间线。

### Phase C（后续）
- 对接 diff 可视化、冲突提示、代码所有者审批规则（类似 CODEOWNERS）。

## 9. 本次规划结论

最终采用：**PR 独立一级菜单 + Company 页面聚焦管理配置**。

这样可以：
- 在一个页面集中审核所有公司的 PR；
- 清晰区分“公司”和“项目文件夹”；
- 给 Company 页面留出后续设置扩展空间，不影响整体交互节奏。
