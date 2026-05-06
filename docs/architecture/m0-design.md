# M0：协作底层修复（详细设计）

> 版本：v1.0
> 日期：2026-04-28
> 前置阅读：[collaboration-model.md](./collaboration-model.md)

---

## 一、M0 目标

修复"AI 在共享空间协作开发"的底层问题，让后续 M1+ 的委派、PR 自审、看板等功能有可靠地基。

**M0 完成后达到的状态**：

- AI 接到任务时知道自己在哪个项目工作，工作目录自动准备好
- AI 写文件被强制限制在自己的项目副本目录内
- 同一份文件不会因双轨制（DB 文档 vs git 文件）而分裂
- 多个 AI 改同一文件时 merge 能检测冲突，不会盲目覆盖
- 工具 handler 不再有重复拷贝

---

## 二、根因诊断（已核验）

### 双轨制是最大架构问题

代码层目前同时存在两套独立的协作机制：

**路径 A（数据库文档协作）**：`Project` → `ProjectDocument`（共享） + `PersonalProjectCopy` → `PersonalDocument`（个人副本）

**路径 B（文件系统 git 协作）**：`{root}/share/{projectName}/` 下 bare repo + `{root}/worker/{personId}/{projectName}/` 工作副本

两套数据从不互相同步：

| 操作 | A 路径影响 | B 路径影响 | 同步？ |
|------|-----------|-----------|--------|
| `cloneProject` API | ✅ 创建 PersonalDocument | ✅ 写文件磁盘 | 一次性单向 |
| `file-write` 工具 | ❌ 不更新 DB | ✅ 写文件 | **永不** |
| `updatePersonalDocument` API | ✅ 改 DB | ❌ 不更新文件 | **永不** |
| `workspace-pr` 工具 | ❌ 不动 DB | ✅ git push | **永不** |
| merge（git PR） | ❌ 不更新 DB | ✅ 改 bare repo | **永不** |

**M0 决定**：采用 **git 单轨制**——删除路径 A 的所有表，所有项目内容存 git。

---

## 三、Bug 清单（已核验，按严重度排序）

### 阻断级

#### Bug-A1：TodoItem 没有 chatId / projectId / sessionId
- **位置**：`packages/data-access/prisma/schema.prisma:414-441`
- **现状**：TodoItem 只关联 personId
- **影响**：AI 接任务时不知道在哪个项目工作；完成后不知道回哪个 chat 通知
- **修复**：增加 `chatId`（必填）+ `sessionId`（可空）+ `projectId`（可空）

#### Bug-A2：Chat / ChatSession 没有 projectId
- **位置**：`packages/data-access/prisma/schema.prisma:122-170`
- **现状**：Chat 只有 companyId，Session 只关联 chatId
- **影响**：协作模型里"群聊 = 一个需求"无法落地；session 不能关联项目
- **修复**：Chat 增加 `projectId`（可空）；ChatSession 增加 `projectId`（可空）

#### Bug-A3：Workspace 上下文没有 projectId
- **位置**：`services/worker-engine/src/executor/executor.service.ts:675-720`
- **现状**：注入给 AI 的 WorkspaceContext 只有 `workersBasePath`，把全公司项目列表丢给 AI 自选
- **影响**：AI 拼路径靠猜，必然出错
- **修复**：根据 `todo.projectId` 解析 `projectWorkspacePath`，注入给 AI；执行前自动 `ensurePersonWorkspaceClone`

#### Bug-A4：file-write 无路径越界校验
- **位置**：`services/worker-engine/src/tool/handlers/file-write.handler.ts:28-43`
- **现状**：直接 `writeFile(filePath, ...)`，对 `../../etc/passwd`、其他 Person 目录全放行
- **修复**：handler 接收 `personId` + `projectId`（从 ExecutionContext 注入），`path.resolve` 后强制校验在 `{root}/worker/{personId}/{projectName}/` 范围内

### 高级

#### Bug-A5：双轨制（Schema + 代码大量重叠）
- **位置**：`services/company/src/company/company.service.ts:448-538, 694-705`
- **修复**：删除 `ProjectDocument` / `PersonalProjectCopy` / `PersonalDocument` 表与相关 service/controller；UI 改造为读 git 文件

#### Bug-A6：merge 不检测冲突
- **位置**：`services/company/src/company/company.service.ts:670-677`
- **现状**：`git update-ref` 直接快进到 sourceBranch SHA
- **影响**：两 PR 改同一文件，后 merge 的覆盖前一个，丢代码
- **修复**：merge 前用 `git merge-tree` 检测冲突；冲突拒绝合并并标记 `changes_requested`

#### Bug-A7：ensureLocalWorkspace 用 cp -r 而非 git clone
- **位置**：`services/company/src/company/company.service.ts:782`
- **现状**：cp 出来的副本无 `.git/`，workspace-pr 必报"not a git repository"
- **修复**：删除该函数；统一走 `ensurePersonWorkspaceClone`

#### Bug-A8：workspace-pr 无幂等保护
- **位置**：`services/worker-engine/src/tool/handlers/workspace-pr.handler.ts:65-95`
- **现状**：AI 多步循环可能多次调用，每次造一个 PR
- **修复**：调用 company API 前先查 `?personId=&projectId=&sourceBranch=&status=open`，命中则返回已有 PR

#### Bug-A9：loadWorkspaceContext 取 memberships[0]
- **位置**：`services/worker-engine/src/executor/executor.service.ts:680`
- **现状**：Person 多公司时随便取第一个；不验证项目归属公司
- **修复**：根据 `todo.projectId` 反查公司，验证 Person 是该公司成员

#### Bug-A10：tool handler 在两个服务里有重复拷贝
- **位置**：`services/person/src/tool/handlers/` 与 `services/worker-engine/src/tool/handlers/`
- **影响**：browser-automation、email、http-request、office、pdf、shell-runner 字节级相同；维护必 drift
- **修复**：抽到 `packages/tools-runtime/`，两服务共用

### 中级（M0 范围内顺手处理）

#### Bug-A11：bare repo init 失败仅记 warning
- **位置**：`services/company/src/company/company.service.ts:358-360`
- **修复**：失败抛异常，阻断项目创建

#### Bug-A12：跨公司边界缺校验
- **位置**：`services/company/src/company/company.service.ts:520-538`
- **修复**：`updatePersonalDocument`（删除前过渡期）添加公司边界检查

#### Bug-A13：执行前不自动 sync 最新 main
- **位置**：`services/worker-engine/src/executor/executor.service.ts`
- **修复**：执行前 `git pull origin main`（fast-forward only）

### 中级（推迟到 M3）

- Bug-A14：ask_colleague 无超时
- Bug-A15：PersonalProjectCopy 状态联动（删除该表后失效）
- Bug-A16：merge 后未清 PersonalDocument.hasChanges（删除该表后失效）

---

## 四、M0 实施步骤

每步独立可验收、可回滚。建议每步一个 PR。

### M0.1：Schema + 上下文接入项目维度

**改动**：

1. `schema.prisma`：
   - `Chat`：加 `projectId String?`
   - `ChatSession`：加 `projectId String?`
   - `TodoItem`：加 `chatId String?`（暂时可空，下一步迁移后改必填）+ `sessionId String?` + `projectId String?`
2. `packages/shared`：DTO 同步（PersonDTO、TodoItem、ChatDTO、ChatSessionDTO）
3. `services/person/src/chat`：消息发送/创建 chat 时支持传 projectId；session 创建支持 projectId
4. `services/worker-engine/src/executor/executor.service.ts`：
   - `loadWorkspaceContext` 改为基于 `todo.projectId` 而非 `memberships[0]`
   - 注入新字段：`projectId`、`projectName`、`projectWorkspacePath = {root}/worker/{personId}/{projectName}`
   - 移除"全部项目列表"
5. ExecutionCognition 系统提示：明确告诉 AI 当前在哪个项目、工作目录是什么

**验收**：
- 新建 chat 可关联 project；session 可关联 project
- 创建 TodoItem 时如果来自有 project 的 chat/session，自动继承 projectId
- AI 系统提示词里能看到"你的工作目录是 /xxx/worker/yyy/projectZ"
- 单测覆盖：跨公司 person 拿到的 workspace context 与 project 的 company 一致

### M0.2：file-write 路径沙箱

**改动**：

1. `tools/file-write/manifest.json`：input schema 增加 `personId`、`projectId`（worker engine 自动注入，不让 LLM 填）
2. `services/worker-engine/src/tool/handlers/file-write.handler.ts`：
   - 接收 personId + projectId
   - 通过 company-service API 反查 projectName + workspaceRoot
   - 计算 allowedRoot = `{workspaceRoot}/worker/{personId}/{projectName}`
   - `path.resolve(filePath)` 后必须 `startsWith(allowedRoot)`，否则返回 error
3. ExecutorService 在调用 file-write 时自动注入 personId/projectId（LLM 不能伪造）

**验收**：
- 单测：filePath = `../../../../etc/passwd` 返回 error
- 单测：filePath = 其他 Person 的目录 返回 error
- 单测：filePath = 自己 project 内的相对/绝对路径 成功

### M0.3：单一 clone 入口 + 执行前自动 ensure clone

**改动**：

1. `services/company/src/company/company.service.ts`：
   - 删除 `ensureLocalWorkspace`（cp -r 路径）
   - `ensurePersonWorkspaceClone` 保持（但增加幂等性测试）
   - 新增 `getProjectWorkspacePath(companyId, projectId, personId)` 内部 helper
2. `services/worker-engine/src/executor/executor.service.ts`：
   - 执行前若 `todo.projectId` 有值，先调用 company-service `POST /companies/:id/workspace/clone` 确保副本就绪
   - 失败则将 todo defer 并向委派方反馈

**验收**：
- AI 第一次执行某 project todo → 副本自动 clone
- 第二次执行 → 幂等
- 副本目录是有效 git working tree（含 `.git/`）

### M0.4：merge 冲突检测 + workspace-pr 幂等

**改动**：

1. `services/company/src/company/company.service.ts:mergeWorkspacePushRequest`：
   - update-ref 前执行 `git merge-tree --write-tree --merge-base=<base> <target> <source>`
   - 输出含 `<<<<<<< ` 标记则有冲突
   - 冲突 → 抛 ConflictException + 自动把 PR 状态改回 `changes_requested` + 写 review 注释
2. `tools/workspace-pr/manifest.json` + handler：
   - 创建 PR 前先 `GET /companies/:id/workspace/push-requests?personId=&projectId=&sourceBranch=&status=open`
   - 命中已有 open PR 则返回该 PR（幂等成功）

**验收**：
- 两个 AI 改同一文件同一行各自提 PR：第一个 merge 成功，第二个 merge 被拒绝并标记 changes_requested
- 同一 AI 重复调 workspace-pr：返回同一个 PR id，不创建重复记录

### M0.5：删除 DB 文档双轨

**这一步影响面最大**，需要谨慎：

1. **数据迁移**（如果生产环境有数据）：
   - 写一次性脚本：把 `ProjectDocument.content` 写到 `{root}/share/{projectName}/{title}.{ext}` + commit 进 bare repo
   - 把 `PersonalDocument.content` 同步到对应 worker 副本
2. **后端删除**：
   - schema：删 `ProjectDocument` / `PersonalProjectCopy` / `PersonalDocument` 模型
   - service：删 `createProjectDocument` / `updateProjectDocument` / `cloneProject` / `updatePersonalDocument` / `getWorkspacePRDiff` 的 legacy document 分支
   - controller：删对应路由
3. **前端改造**：
   - `apps/web` 项目文档编辑改为：通过新 API 读写 git 工作目录里的文件
   - 新接口（company-service）：
     - `GET /companies/:id/projects/:pid/files?personId=` 列文件
     - `GET /companies/:id/projects/:pid/files/*?personId=` 读文件
     - `PUT /companies/:id/projects/:pid/files/*?personId=` 写文件（落到该 person 的 worker 副本）
4. **PR diff** 改为统一走 git diff（删除 legacy document diff 分支）

**验收**：
- schema 中无 PersonalDocument 等表
- 前端文档编辑流程仍可用（写到工作副本，需 commit 才生效到 shared）
- PR 列表/详情/diff/merge 均走 git 流程

### M0.6：tool handler 去重

**改动**：

1. 新建 `packages/tools-runtime/`：
   - `src/handlers/`：把 6 个重复 handler 移过来
   - `src/interfaces/tool-handler.interface.ts`
   - `package.json` + `tsconfig.json`
2. `services/person/src/tool/`：删除本地 handler 文件，从 `@claw/tools-runtime` 引入
3. `services/worker-engine/src/tool/`：同上
4. `pnpm-workspace.yaml`：包含新 package
5. `services/*/package.json`：依赖 `@claw/tools-runtime`

**验收**：
- 两个服务的 tool 调用功能完全保持
- 修改 handler 只需改一处
- 构建无误，所有现有 tool 测试通过

---

## 五、M0 完成后的状态对比

| 维度 | M0 之前 | M0 之后 |
|------|---------|---------|
| AI 知道在哪个项目工作 | ❌ 全公司项目列表丢给 LLM 自选 | ✅ todo.projectId → 明确工作目录 |
| 文件写入安全 | ❌ 任意路径都能写 | ✅ 沙箱限制在自己副本内 |
| 数据事实源 | ❌ DB 文档 + 文件系统 双轨分裂 | ✅ git 单轨 |
| merge 冲突 | ❌ 盲目快进，可能丢代码 | ✅ 检测冲突，拒绝并标记 |
| workspace-pr 幂等 | ❌ 多次调用造多个 PR | ✅ 命中已有 open PR 直接返回 |
| handler 去重 | ❌ 两份完全相同的拷贝 | ✅ 共享包 |
| 完成回报定位 | ❌ 没有 chatId 关联 | ✅ todo.chatId → 准确回到原对话 |

---

## 六、风险与缓解

| 风险 | 缓解 |
|------|------|
| M0.5 数据迁移可能影响现有用户数据 | 部署前先备份；migration 脚本 dry-run 模式 |
| `tools-runtime` 包抽离可能导致循环依赖 | handler 不引用 services 内部模块；只依赖纯接口 |
| Worker Engine ↔ Company Service 的 HTTP 调用增加延迟 | 内网本地通信延迟可忽略；后续可考虑共享 Store |
| 现有前端代码量大，M0.5 改造工作量集中 | 可拆为两个 PR：后端先删表，前端后改造（中间临时返回 mock） |

---

## 七、与 M1+ 的衔接

M0 完成后立刻可启动 M1（DELEGATION 强语义委派）：

- TodoItem 已有 chatId/projectId/sessionId 基础（M0.1）
- 委派树字段（parentTodoId, waitingForTodoIds 等）作为 M1 schema 增量
- 委派 action 在 ExecutionCognition 提示词中加入

后续 M2 看板、M2.5 Skill/Tool 重构、M3 AI Reviewer 都基于 M0 打下的协作底层。

---

## 八、实施完成情况（2026-04-29 归档）

M0 全部 6 个子步骤已完成并推送到 `claude/review-codebase-planning-NhgyY` 分支。

### Commit 一览

| 步骤 | commit | 文件数 | 净变更 |
|------|--------|-------|--------|
| M0.1 — TodoItem/Chat/Session 接入 projectId | `b7229ab` | 20 | +408 / −130 |
| M0.2 — file-write 路径沙箱 | `f7d1c1a` | 3 | +89 / −23 |
| M0.3 — 单一 clone 入口 + 自动 ensure | `7c022d6` | 4 | +93 / −66 |
| M0.4 — merge 冲突检测 + workspace-pr 幂等 | `b899331` | 12 | +166 / −7 |
| M0.5 — 删除 DB 文档双轨,git 单轨制 | `efbe804` | 21 | +437 / −1586 |
| M0.6 — tool handler 去重到 @claw/tools-runtime | `8d7e5da` | 31 | +163 / −1092 |
| **总计** | — | — | **+1356 / −2904（净减 1548）** |

### 关键交付物

1. **路径沙箱**（M0.2）— `services/worker-engine/src/tool/handlers/file-write.handler.ts` 双层防御：Executor 注入 `_workspaceRoot`、Handler 用 `path.resolve` + `startsWith` 校验。LLM 即使伪造 `_workspaceRoot` 也会被覆盖。

2. **单一 clone 入口**（M0.3）— 删除 `ensureLocalWorkspace`（cp -r 创建非 git 目录的旧路径）。`POST /companies/:id/workspace/clone` 是唯一 clone 入口。Executor 主循环前自动调用，幂等。

3. **Merge 冲突检测**（M0.4）— `mergeWorkspacePushRequest` 在 `update-ref` 前用 `git merge-base --is-ancestor` 严格 fast-forward 校验。不是 FF → `git merge-tree` 提取冲突文件列表 → 拒绝 + 自动改回 `changes_requested` + 写 review 留痕。

4. **workspace-pr 幂等**（M0.4）— push 前 `GET /companies/workspace/push-requests?personId=&projectId=&sourceBranch=&status=open` 查重，命中已有 PR 直接返回（`idempotentHit: true`）。

5. **git 单轨制**（M0.5）— 删除 `ProjectDocument / PersonalProjectCopy / PersonalDocument` 三张 schema model + 14 个 IStore 方法 + 9 个 shared DTO，新增 5 个文件 API（list/read/write/delete + WorkspacePRDiffDTO 简化为单 git mode）。前端 `CompanyDetailView` 文档面板改为文件面板（owner 视角）。

6. **共享 tools-runtime 包**（M0.6）— 新建 `packages/tools-runtime/`，把 7 个字节级重复的 handler（browser-automation/email/http-request/office/pdf/shell-runner/webhook）+ `IToolHandler` 接口集中到一处。person 与 worker-engine 服务通过 `@claw/tools-runtime` 引入。worker-engine 保留 `file-write` + `workspace-pr` 两个专属 handler。

### 已知遗留问题（非本里程碑引入）

- **rootDir 9 个 TS 错误**：services/person 的 `nest build` 因 `rootDir: ./src` 与 `@claw/shared` 的 `main: src/index.ts` 冲突报错。dev 模式（ts-node-dev）正常，typecheck 也通过。这是 commit `b623d52` 引入的 path 映射策略导致的 pre-existing 状态，不影响运行。
- **web 3 个 TS 错误**：`CreatePersonDialog.vue` 类型转换 / `EditPersonForm.vue` 缺 `department` 字段。与 master 一致，非 M0 引入。
- **person-service 内嵌的 `services/person/src/company/` controller**：是 gateway 不路由到的死代码副本。M0.5 内已经把 legacy 路由删除（保持编译），但整个目录的去除留给 M0.6 之后的 controller dedup（暂未做）。

### 数据迁移说明（生产部署时）

M0.5 删除了 `ProjectDocument` / `PersonalProjectCopy` / `PersonalDocument` 三张表。如果生产环境已经有数据：

1. 部署前**备份数据库**
2. 写一次性脚本迁移：
   - 把每条 `ProjectDocument.content` 写到 `{root}/share/{projectName}/{sanitizeName(title)}.{ext}` + `git -C {bareRepo} commit`
   - `PersonalProjectCopy / PersonalDocument` 历史可选择性丢弃（git 里已是最新）
3. 跑 `pnpm db:push` 让 Prisma 移除旧列

文件模式（`STORAGE_ADAPTER=file`）下，旧 JSON 文件中的 `projectDocuments / personalProjectCopies / personalDocuments` 字段会被忽略（FileStore 不再读它们）。
