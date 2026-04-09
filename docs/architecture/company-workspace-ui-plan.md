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

- **单页承载，多视图分治**：Company 仍是一个详情页，但内部用二级导航拆分功能域。
- **角色导向**：
  - 管理者：看公司与成员；
  - 开发者：看 Workspace 与自己的分支/PR；
  - 审核者：集中处理待审 PR。
- **状态可见性**：在页面顶层持续显示“待审核 PR 数”“最近合并时间”“冲突风险”等关键指标。

## 3. 页面信息架构（IA）

## 3.1 一级导航（保持不变）

侧边栏仍保留：
- Dashboard
- Persons
- Companies
- Conversations
- Settings

> 不建议把 Workspace 做成一级菜单，Workspace 是 Company 上下文内的子域。

## 3.2 Company 详情页二级导航（核心变更）

在 `CompanyDetailView` 内新增 Tab 导航：

1. **概览（Overview）**
   - 公司基本信息、成员构成、关键指标卡片。
2. **成员（Members）**
   - 现有成员列表 + 添加/移除 + 角色/职位管理。
3. **Workspace / MR（重点）**
   - PR 列表、筛选、审核、合并、审查历史。
4. **交付记录（Deliveries）**（可在第二阶段上）
   - merged snapshot、变更文件清单、责任人、时间线。

## 4. Workspace / MR 页面规划

## 4.1 顶部统计区（KPI）

- Open PR 数
- 待我审核
- 今日合并数
- 最近一次合并时间

## 4.2 主体双栏布局

### 左栏：PR 列表区

- 筛选：状态（open/approved/merged/rejected）
- 过滤：任务号、提交人、分支名
- 排序：创建时间 / 更新时间
- 每行卡片信息：
  - 标题（taskId + summary）
  - sourceBranch -> targetRef
  - 提交人
  - 状态徽章
  - 创建时间

### 右栏：PR 详情区（选中项）

分块展示：
1. **基础信息**（task、分支、摘要）
2. **Commit 列表**（message、changedFiles、时间）
3. **审查记录**（reviewer、decision、comment、时间）
4. **操作区**：
   - Approve
   - Changes Requested
   - Reject
   - Merge（仅 approved 可点击）

## 4.3 新建 PR 流程（Drawer）

点击「发起 MR/PR」打开侧滑：
- personId（默认当前用户）
- sourceBranch
- targetRef（默认 `shared/main`）
- taskId
- summary

提交前联动后端校验：若分支无 commit，直接提示并阻止提交。

## 5. 组件拆分建议

在 `apps/web/src/components/company/` 下新增：

- `CompanyDetailTabs.vue`（二级导航）
- `WorkspaceBoard.vue`（Workspace 总容器）
- `WorkspacePrList.vue`（左栏列表）
- `WorkspacePrDetail.vue`（右栏详情）
- `WorkspaceCreatePrDrawer.vue`（发起 PR）
- `WorkspaceReviewTimeline.vue`（审查历史）

> 复用现有 Element Plus：`el-tabs`, `el-table`, `el-drawer`, `el-descriptions`, `el-timeline`。

## 6. 路由与状态管理规划

## 6.1 路由

保持详情路由不变：
- `/companies/:id`

通过 query 控制子视图：
- `/companies/:id?tab=overview`
- `/companies/:id?tab=members`
- `/companies/:id?tab=workspace`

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

Company 页面建议从“单视图信息页”升级为“多视图协作工作台”。

即：
- 概览和成员保留；
- Workspace/MR 成为主功能域之一；
- 用 Tab + 双栏的结构承载高频审核操作。

这样既不破坏你当前页面的认知，又能平滑承接完整的协作流程。
