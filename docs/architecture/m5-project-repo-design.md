# M5.3：Project ↔ CodeRepo ↔ Requirement 模型重构（设计文档）

> 状态：设计已对齐（2026-05-12），分阶段实施。
> 起源：CEO 指出现状的 `Project ≈ 1 个 git 仓` 隐含约定与真实软件公司流程冲突 ——
> 一个 SaaS 平台开发，会同时涉及前端仓、后端仓、UI 设计仓、小程序仓等。
> 项目经理在项目级管理多个需求，每个需求对应一个或多个具体代码仓的开发动作。

## 一、目标模型

### 1.1 角色对照

模型完整对照"软件公司"现实流程：

| 概念 | 现实角色 | 当前实体 | 新模型实体 |
|---|---|---|---|
| 立项 | PM 接需求 → 决定要做 | （无） | `Project` |
| 资产仓 | 标准 SaaS 前端 / 现有后端 | `Project.name → bare repo` | `CodeRepo`（公司级资产池） |
| 项目 ↔ 仓关联 | "这个项目用到 frontend + backend 两个仓" | （隐含一对一） | `ProjectRepo` 中间表 |
| 需求 | "登录页 / 用户注册 / API 鉴权改造" | 散落在 chat / todo | `Requirement` |
| 任务执行原子单元 | 开发 / 测试 / 评审动作 | `TodoItem` | `TodoItem`（保留，可绑 `requirementId`） |

### 1.2 实体定义

```prisma
// 公司级代码仓池
model CodeRepo {
  id            String   @id @default(cuid())
  companyId     String
  name          String   // slug-friendly, 唯一 within company (e.g. "saas-frontend-template", "myapp-backend")
  description   String?
  /** "standard" = 公司标准库（可被多项目复用）; "project" = 项目专属一次性仓 */
  kind          String   @default("project")
  bareRepoPath  String   // 绝对路径: {workspaceRoot}/share/repos/{name}/
  /** 主分支名,默认 "main" */
  defaultBranch String   @default("main")
  status        String   @default("active")    // "active" | "archived"
  createdByPersonId String
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  @@unique([companyId, name])
  @@index([companyId, status])
  @@index([kind])
  @@map("code_repos")
}

// 项目 ↔ 仓多对多关联
model ProjectRepo {
  id        String   @id @default(cuid())
  projectId String
  codeRepoId String
  /** 项目里这个仓的角色,自由文本: "frontend" | "backend" | "ui-design" | "miniapp" */
  role      String?
  addedAt   DateTime @default(now())

  @@unique([projectId, codeRepoId])
  @@index([projectId])
  @@index([codeRepoId])
  @@map("project_repos")
}

// 需求 - 项目内 (projectId 非空) 或 独立 (projectId 为空)
model Requirement {
  id          String   @id @default(cuid())
  companyId   String                          // 冗余,方便不连 Project 时也能限定公司维度
  projectId   String?                         // null = standalone requirement
  codeRepoId  String?                         // 大多数情况非空 (开发需求总在某个仓里)
  title       String
  description String?
  /** "planning"|"developing"|"reviewing"|"testing"|"done"|"cancelled" */
  status      String   @default("planning")
  assigneePersonId String?
  createdByPersonId String
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  completedAt DateTime?

  @@index([companyId, status])
  @@index([projectId])
  @@index([codeRepoId])
  @@index([assigneePersonId])
  @@map("requirements")
}
```

### 1.3 Project 扩展

现有 `Project` 表保留，扩展两个字段：

```prisma
model Project {
  // ... 现有字段保留 ...
  /** M5.3: 项目经理 (PM),可空兼容老数据;新建项目时 UI 强制选 */
  pmPersonId String?
  /** M5.3: 项目归档时打的 tag 名 (e.g. "project/myapp/2026-05-12"),
   * 实际 tag 落在每个关联 CodeRepo 上;此字段记主索引 */
  archiveTagName String?
}
```

### 1.4 TodoItem 扩展

```prisma
model TodoItem {
  // ... 现有字段保留 ...
  /** M5.3: 可绑定到具体需求 (粒度更细);projectId 仍保留作为冗余索引 */
  requirementId String?
  /** M5.3: 任务在哪个代码仓工作 (file-write / shell 沙箱用) */
  codeRepoId    String?
}
```

`projectId` 字段不删，保留为冗余索引（便于"项目维度看板"快速过滤），但语义降级为"该任务关联的项目"——它不再决定文件落盘路径，落盘由 `codeRepoId` 主导。

## 二、目录结构变化

### 2.1 共享 bare repo 池

**当前**：`{root}/share/{projectName}/`（一项目一仓）

**M5.3**：`{root}/share/repos/{repoName}/`（公司级仓池，可被多项目复用）

老路径 `share/<projectName>/` 在迁移脚本中按"项目名 = 仓名"语义自动重命名到 `share/repos/<projectName>/`，并为这些仓在 `CodeRepo` 表里创建对应记录（`kind='project'`）。

### 2.2 worker 工作副本

**当前**：`{root}/worker/{personId}/{projectName}/`

**M5.3**：`{root}/worker/{personId}/{repoName}/`

不再嵌套 projectName。理由：CodeRepo 是公司级资产，可被多项目复用，没必要按项目维度复制 N 份工作副本——`saas-frontend-template` 这一个仓在每个 worker 下只有一份 clone，分支区分项目（例如 `project/myapp-saas/login-page` 分支）。

### 2.3 项目专属 vs 公司标准库

- `CodeRepo.kind = 'standard'`：公司标准库，UI 上特殊标记，新项目"添加仓"时优先列出
- `CodeRepo.kind = 'project'`：项目专属，第一次为某 Project 创建时自动归在该项目下，但后续可加入其他项目

## 三、流程对照

### 3.1 完整项目流（PM 主导）

1. **立项**：CEO/PM 在 Web UI 点"新建项目"→ 选 PM → 填 name/description → 创建 Project（无任何 Repo 关联）
2. **架构**：PM 把项目"交给"架构师 → 架构师在 Chat / Requirement 里给出"需要前端 + 后端两个仓"的结论
3. **仓准备**：PM 在 Project 详情页 → "添加仓"按钮：
   - 选已有 CodeRepo（标准库或公司其他项目用过的）→ 创建 ProjectRepo 关联
   - 或者创建新 CodeRepo（自动 git init --bare 在 `share/repos/<name>/`），并关联
4. **需求分配**：PM 在 Project 详情 → "新建需求"，每个需求选目标 CodeRepo + assignee + description → 写到 `Requirement` 表 → 同时为 assignee 创建一条 `Todo`（`requirementId` + `codeRepoId` 都填上）
5. **开发**：assignee（AI 或人）拿到 Todo → executor 用 `codeRepoId` 解析工作目录 → file-write / workspace-pr 都基于 CodeRepo
6. **测试 / Review**：现有 PR 流不变，PR 绑 `codeRepoId`（替换原 `projectId`）
7. **归档**：PM 点"归档项目"：
   - 校验所有 Requirement 都是 `done` / `cancelled`（不是则发 chat 系统消息提醒，与 M3.4 同款）
   - 对每个关联的 `CodeRepo` 在该 repo 的 `defaultBranch` HEAD 上打 tag `project/<projectSlug>/<YYYY-MM-DD>`
   - 写一份 `archive_manifest`（重用 M3.4 的 delivery manifest 思路，但维度是项目+多仓而非单 PR）
   - Project.status='archived' + Project.archiveTagName 落库

### 3.2 独立需求流（standalone）

1. **入口**：Web UI 顶部"新建需求"按钮 → 选目标 CodeRepo（必填）+ assignee + description → projectId 留空
2. AI dev clone 仓 → 改完 → PR → merge
3. 不打项目级 tag，也不要求归档项目（因为本就没 Project 壳子）

AI 也可调用 `POST /companies/:id/requirements`（如果 person 有 `canCreateRequirement` 权限，待定 M5.4）

## 四、API 改动清单

### 4.1 新增 endpoint

- `POST /companies/:id/code-repos` — 创建仓
- `GET  /companies/:id/code-repos?kind=standard&status=active` — 列仓
- `GET  /companies/:id/code-repos/:repoId` — 仓详情
- `PATCH /companies/:id/code-repos/:repoId` — 改名 / kind / 描述
- `DELETE /companies/:id/code-repos/:repoId` — 删除（必须无 active 关联）
- `POST /companies/:id/projects/:pid/repos` — 关联现有 repo
- `DELETE /companies/:id/projects/:pid/repos/:repoId` — 解除关联
- `POST /companies/:id/projects/:pid/archive` — 归档（触发 tag + manifest）

- `POST /companies/:id/requirements` — 创建 requirement (含 standalone)
- `GET  /companies/:id/requirements?projectId=&codeRepoId=&status=` — 列
- `GET  /companies/:id/requirements/:reqId` — 详情
- `PATCH /companies/:id/requirements/:reqId` — 改 status / assignee / description
- `DELETE /companies/:id/requirements/:reqId` — 取消（status='cancelled'）

### 4.2 改造 endpoint

- `POST /companies/:id/projects`：不再自动 git init bare（仓改由 CodeRepo 创建路径触发）
- `POST /companies/:id/workspace/clone`：参数从 `projectId` → `codeRepoId`
- `POST /companies/:id/workspace/commits` / `push-requests`：都改成绑 `codeRepoId`，沿用 PR 流
- `archive-detail`：增加按项目维度聚合各 repo 的 PR / 需求 / tag

## 五、worker-engine 改动

### 5.1 WorkspaceContext

```ts
// 之前
{ projectId, projectName, projectWorkspacePath, projectBareRepoPath }
// 之后
{
  requirementId?,   // 当前任务关联的需求
  projectId?,       // 仍冗余,用于 prompt 上下文
  codeRepoId,       // 主沙箱字段
  codeRepoName,
  codeRepoWorkspacePath,   // {root}/worker/{personId}/{repoName}/
  codeRepoBareRepoPath,    // {root}/share/repos/{repoName}/
  branch,                  // project/myapp/login-page 或 standalone-feature/xxx
}
```

### 5.2 file-write sandbox

`_workspaceRoot` 改成 `codeRepoWorkspacePath`（语义不变，路径来源变了）

### 5.3 clone

`ensureProjectClone` → `ensureCodeRepoClone(personId, codeRepoId)`，按 repo 而非 project。

### 5.4 prompt

- "Current Task Project (BOUND)" 段加上 codeRepo 信息和 requirement 上下文
- 新指引：AI 在切仓 / 创需求 / 关联标准库时怎么走（视 person 权限）

## 六、迁移路线

### Phase 1 (本次)：表结构 + 设计文档
- Prisma schema 加 CodeRepo / ProjectRepo / Requirement
- IStore 加方法骨架（CRUD + 关联）
- 暂不动业务层；现有代码继续按老 projectId 路径跑
- ✅ 完成此设计文档

### Phase 2：CodeRepo CRUD + 数据迁移
- company-service 出 CodeRepo CRUD API
- 一次性迁移脚本：扫现有 Project → 为每个项目创建同名 CodeRepo + ProjectRepo + 移动 `share/<name>/` → `share/repos/<name>/`
- 旧代码继续读 projectId,新代码读 codeRepoId,双轨过渡
- 看板 / archive-detail 增加 "Repos" 段

### Phase 3：Requirement CRUD + Web UI
- Requirement CRUD API + Web UI 入口（项目内 + standalone 两种）
- Todo 创建路径加可选 `requirementId` / `codeRepoId`

### Phase 4：worker-engine 重定向
- WorkspaceContext 切换主字段为 codeRepoId
- file-write / workspace-pr / clone 全部走 codeRepoId
- prompt 段更新
- 老 projectId 路径标 deprecated，但保留兼容

### Phase 5：项目归档自动打 tag
- POST /projects/:pid/archive 实现 tag + manifest
- Web UI 加"归档项目"按钮 + 防呆校验
- archive-detail 显示 tag 链接

### Phase 6 (清理)：移除 projectId 双轨
- worker / company 删去 projectId 兜底
- 老数据全转完成后再做

## 七、本次 Phase 1 实施清单

- ✅ docs/architecture/m5-project-repo-design.md（本文件）
- Prisma schema: CodeRepo / ProjectRepo / Requirement 新模型 + Project / TodoItem 扩展字段
- 3 服务 storage/types.ts: 新增 DbCodeRepo / DbProjectRepo / DbRequirement 类型
- 3 服务 IStore: 新增 CRUD abstract 方法骨架
- 3 服务 file.store / prisma.store: 最小可编译实现（CRUD 实际 OK，但未接入业务路径）
- roadmap / handoff 更新 M5.3 Phase 1 已完成

业务层切换留给 Phase 2+，本次不动 workspace-pr / file-write / cognition。
