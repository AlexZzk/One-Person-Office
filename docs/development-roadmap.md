# 开发路线图

> 版本：v1.0（重写）
> 日期：2026-04-29

本路线图是 ClawOffice 平台围绕**"AI 协作交付平台 —— CEO 一句话指令，AI 团队自主沟通、协作、交付"**愿景的重新规划。

旧版本（v0.2，E1–E5 + 工具 + 公司 + UI + 市场）已作废。原愿景中的 2D/3D 场景、Web3 市场、ROBOT 类型移至文末"长期/搁置"章节。

---

## 一、平台定位

**目标场景**：一个真实人（CEO）+ 多个 AI Person 组成的"一人公司"，CEO 通过自然语言下达需求，AI 自主拆解、委派、协作，最终以 PR / 项目档案的形式交付。

**业务隔离单位**：Company（用户可同时拥有多家公司，如开发公司 + 移民服务公司）。

**当前阶段聚焦**：软件开发场景。其他业务（如咨询服务）可在同一框架下扩展。

---

## 二、当前已完成（不再变动，仅修复 bug）

| 模块 | 内容 |
|------|------|
| Monorepo 骨架 | pnpm workspace + 4 服务（gateway/person/company/worker-engine）+ Vue3 web |
| Person | CRUD、SOUL Profile、Cognition（LLM 配置）、SOUL 自动生成 |
| 记忆系统（旧 E2） | EpisodicMemory + pgvector + 多级 Embedding 配置 |
| 反思系统（旧 E3） | ReflectionService（Session 关闭触发） |
| Chat 基础 | Chat / Session / Message / Group Chat / unread badge |
| Worker Engine | IdleLoop + ExecutionCognition + 多步执行 + ask_colleague 挂起 |
| 公司模块 | Company + Member + group chat 创建 |
| 工具系统（旧 T1–T3） | 8 个内置工具 + Person 级授权 + 执行历史 |
| Workspace 雏形 | bare repo + worker 副本 + PR 创建/审核/合并 |

---

## 三、新路线图：M0 → M5+

### M0：协作底层修复 ✅ 已完成（2026-04-29）

**目标**：修复 AI 在共享空间协作开发的底层缺陷，让后续委派、看板、自审等功能有可靠地基。

**子步骤**（每步独立 commit）：

| 步骤 | 内容 | commit |
|------|------|--------|
| M0.1 | TodoItem / Chat / Session 接入 projectId；Worker Engine 工作上下文重构 | `b7229ab` |
| M0.2 | file-write 路径沙箱；强制限制在 `{root}/worker/{personId}/{projectName}/` | `f7d1c1a` |
| M0.3 | 单一 clone 入口；执行前自动 ensure clone | `7c022d6` |
| M0.4 | merge 冲突检测；workspace-pr 幂等 | `b899331` |
| M0.5 | 删除 DB 文档双轨（ProjectDocument/PersonalDocument 等），统一为 git 单轨 | `efbe804` |
| M0.6 | tool handler 去重，抽到 `packages/tools-runtime/` | `8d7e5da` |

**M0 总变化**：14 commits 之前的代码 → +1356/−2904 行（净减 1548 行）

**详细设计 + 实施完成情况**：[m0-design.md](./architecture/m0-design.md)

**协作模型**：[collaboration-model.md](./architecture/collaboration-model.md)

**验收**（全部达成）：
- ✅ AI 接到 todo 时自动准备好工作目录（M0.3 自动 clone）
- ✅ file-write 越界写入被拒绝（M0.2 双层沙箱）
- ✅ 两 AI 改同一文件冲突被检测，不会丢代码（M0.4 merge-base 校验）
- ✅ 数据库无 PersonalDocument 表，所有项目内容存 git（M0.5）
- ✅ handler 不再有重复拷贝（M0.6 抽到 `@claw/tools-runtime`）

---

### M1：DELEGATION 强语义 + 委派树 ✅ 已完成（2026-04-29）

**目标**：让"负责人 AI 把任务派给同事 AI"形成强语义任务关系，而不是单纯发消息。

**已实现**（commit `585eec1`，16 文件 +493/−29）：

- ✅ TodoItem schema 扩展：`parentTodoId` / `delegatedByPersonId` / `waitingForTodoIds[]` / `blockedReason` / `blockedDetail`
- ✅ 新状态 `waiting_for_subtasks` / `blocked`
- ✅ Worker Engine 新增 `delegate` action：原子操作（创建子 todo + 父 todo 进 waiting + 同步 chat 通知）
- ✅ 子 todo 完成后从父 `waitingForTodoIds` 自动移除；清空时父 → pending + 主动 `tryDispatchNext`（不等 30s tick）
- ✅ "缺人"通用反馈机制：新增 `block` action（`NEED_PERSON / NEED_TOOL / NEED_INFO / OTHER`），通知 `delegatedByPersonId`，由委派方决定是否继续向上 block
- ✅ AI prompt 新增"可委派同事清单"区块 + 8 个动作完整菜单
- ✅ 新增 `IStore.findTodoById` 用于子 → 父反查

**未实现**（推迟）：
- ❌ 超时检测：派出去的任务 N 小时无响应自动告警委派方 — 推到 M3 一并做（与 ask_colleague 超时合并）

**详细设计 + 实施情况**：[m1-design.md](./architecture/m1-design.md)

**验收**（全部达成）：
- ✅ CEO 给 PM 派任务，PM 拆 3 个子任务给 3 个 Dev
- ✅ 3 个 Dev 各自完成后，PM 自动恢复执行
- ✅ 如果某 Dev 缺技能/缺人，blocked 状态会冒泡到 CEO（每层手动决定，模型清晰）

---

### M2：委派树可视化 + 公司全局看板 ✅ 已完成（2026-05-08）

**目标**：CEO 视角能一眼看到"我的公司现在在干什么"。

**已实现**（详见 [m2-design.md](./architecture/m2-design.md)）：

- ✅ 后端单一聚合端点 `GET /companies/:id/dashboard`（含 `findTodosByPersonIds`）
- ✅ 委派树（图形化，`@vue-flow/core`）：递归 BFS 布局 + 点击节点弹详情 dialog
- ✅ 公司看板：5 个 summary card + 活跃项目 / PR 队列 / AI 活动流三栏 grid
- ✅ AI 活动流：复用 `person.activityStatus + currentActivity`（worker-engine `PersonStateService` 维护）
- ✅ 30s 轮询 + 手动刷新按钮 + 刷新状态指示

**未实现（推迟）**：
- ❌ BehaviorLog 详细行为日志写入路径 — 推到 M3（与 AI Reviewer 一起做）
- ❌ SSE 实时推送 — 30s 轮询够用，未来如需要再上
- ❌ 委派树拖拽布局 — 自动布局够用

---

### M2.5：Tool / Skill 系统重构 ✅ 已完成（2026-05-12）

**目标**：建立可扩展、低 token 消耗的"AI 能力配置中心"。

**实施记录**：

1. ✅ **删除旧 Capability**（2026-05-08，commit `0a8cd2b`，net −1134 行）：旧 `Skill` 表 + 25 文件涉及代码全部清理
2. ✅ **引入新 Skill（Claude Code 风格）**：
   - 每个 Skill = `<skillName>/SKILL.md` + `manifest.json`
   - 内置在 `tools/skills/<name>/`；公司专属在 `{root}/companies/{id}/skills/<name>/`（公司同名覆盖内置）
   - AI 主动 `load_skill` 加载（看到 Skill Index → 按需读全文，写 BehaviorLog）
   - 支持 `git submodule` 引入社区 skill（手动添加即被发现）
3. ✅ **Tool 公司级共享授权**：`CompanyToolAuthorization` 表；resolveAuthConfig 规则——Person 个人 config 非空时覆盖公司；公司级 grant 自动出现在所有成员的 Tool Index
4. ✅ **Tool / Skill 按需注入**：
   - Tool 索引常驻 prompt（name + 1-line），完整 schema 仅在 `use_tool` 加载
   - Skill 完全按需（AI `load_skill` 才注入 SKILL.md 内容）
   - BehaviorLog 写入路径：`skill_loaded` / `tool_invoking` / `tool_succeeded` / `tool_failed`
   - 看板"AI 活动"侧栏显示近期事件流（最近 8 条 BehaviorLog，颜色编码）
5. ✅ **Marketplace 雏形**：manifest 标准化 + 内置 2 个示例 Skill（code-review-checklist / git-commit-best-practices）

**详细设计 + 实施情况**：[m2.5-design.md](./architecture/m2.5-design.md) · [tools-and-skills.md](./architecture/tools-and-skills.md)

**M2.5+ 收尾（2026-05-12，进入 M3 前）**：
- 内置工具精简到 6 个核心（shell-runner / file-write / browser-automation / screen-capture / http-request / workspace-pr），删除 email/office/pdf
- 新增 `screen-capture` 工具（截屏 + 录屏，OS 原生工具优先，ffmpeg 录屏选装）
- `shell-runner` 加入危险命令黑名单（rm -rf /、dd、sudo 等命中拒绝），失败标记为 `dangerous_blocked` 写入 BehaviorLog
- 清掉初版 2 个示例 Skill（架构变了，重新写）
- TodoList 明确为 Person 固有能力（通过 create_subtodo / delegate Action），不是 Skill 也不是 Tool

**验收**（全部达成）：
- ✅ 删除旧 Skill 相关代码净减 1134 行
- ✅ AI 加载 SKILL.md 后能按里面的指南执行下一步
- ✅ AI 调用工具时聊天无干扰，看板"AI 活动"侧栏实时可见
- ✅ CEO 配置公司级 Tool 授权后，未单独 grant 的 Person 自动继承

---

### M3：AI Reviewer + 反思扩展 + 缺技能反馈 ✅ 已完成（2026-05-12）

**目标**：让交付质量在没有第二真人的情况下仍可控。

**进展**：

- ✅ **M3.1 AI Reviewer**：PR 创建后按 `reviewPolicy.reviewerPersonIds[]` 自动给 AI reviewer 派 sourceType=PR_REVIEW Todo；Executor 在该 todo 上注入 PR REVIEW MODE prompt（含 diff URL）；新 action `submit_review { decision, reviewComment }` 直接调用 review API；`reviewWorkspacePushRequest` 按 `minReviewers` 多人聚合判定，不再首条 approved 直接通过；BehaviorLog 记录 `review_submitted` / `review_failed`。
- ✅ **M3.2 缺 Skill / Tool 反馈**：`TodoBlockedReason` 增加 `NEED_SKILL`；prompt 加 NEED_SKILL 例子；阻塞 todo 详情提供"我已解决，重新尝试"按钮（PATCH 把 todo 拉回 pending，清 blockedReason/Detail/startedAt）；针对 NEED_SKILL / NEED_TOOL 显示对应安装提示。
- ✅ **M3.3 归档反思**：`reflectionService.reflect()` 扩到 'chat' / 'project' 两种 sourceType（loadTranscript 跨 session / 跨 chat 汇总）；`POST /chats/:id/archive` 关闭所有 session + 触发需求级反思；project 由 active→archived 时触发跨需求反思（company 经 HTTP 调 person-service 内部 API `POST /persons/:id/reflect`）。
- ✅ **M3.4 未完成 todo 询问 + 交付物清单**：`archiveChat` 之前盘点 chat 关联的未完成 todo（任意非 done/cancelled/deferred/rejected），自动在 chat 里发一条 RESULT_REPORT 系统消息汇总并提示负责人确认；PR merge 成功后自动生成 delivery manifest（path + sha256 + lastCommit + author + time），写到 `{workspaceRoot}/deliveries/{companyId}/pr-{id}.json`，merge 响应里返回 `deliveryManifestPath`。

**验收**（全部达成）：
- ✅ 一个完整需求从 CEO 一句话开始，AI 可自主拆解 / 开发 / 自审 / 归档
- ✅ 归档时正确处理未完成 todo
- ✅ AI 缺 Skill 时能向上请求

---

### M4：关系层 + 历史项目查看页 ✅ 已完成（2026-05-12）

**目标**：AI 间的协作有"信任记忆"；项目交付物可追溯。

**进展**：

- ✅ **M4.1 Relationship 层**：新 `PersonRelationship` 表（trustScore / collaborationCount / lastInteractionAt / notes）+ 事件驱动加减分（complete +2 / defer -3 / block -1 / approved +1 / rejected -2，clamp [-100,+100]）+ `loadColleagues` 注入 trustScore 到 prompt + `GET /persons/:id/relationships`。
- ✅ **M4.3 历史项目查看页**：项目列表加 `进行中 / 已归档` 切换；每行新增"档案"按钮 → `/companies/:id/projects/:pid/archive-detail` 聚合 `chats + pushRequests + deliveryManifests`，dialog 内分段展示。
- ✅ **M4.4 项目档案搜索**：`GET /companies/:id/archive-search?q=` 跨 project / chat / 最近 100 条消息 LIKE 命中 + snippet；UI 顶部搜索框 + 命中列表（kind tag + title + snippet）。
- ✅ **M1 推迟项**：worker-engine `IdleLoopService.scanTimeouts()` 每轮扫超时（in_progress > 30min → defer / waiting_reply > 24h → defer / waiting_for_subtasks > 48h → 仅警告）；新 `cancel_delegate` action 让委派方主动取消子任务，校验 `parentTodoId` + `delegatedByPersonId`，自动 unblock 父 todo + 通知子 person。

**验收**（已达成）：
- ✅ CEO 通过 `档案` 弹窗能看到任意 archived 项目的聊天 / PR / 交付物清单
- ✅ AI 接同事委派时，prompt 显示 trustScore + 等级提示，影响选人

---

### M5.x 优化项 ✅ 部分完成（2026-05-12）

- ✅ **M5.1 SOUL 工作台重构**：marked 渲染 + TOC + 渲染/原始切换 + 导入实时预览（commit `9fbf833`）。
- ✅ **M5.2 AI 自主创建项目**：`Person.canCreateProject` 权限位 + company-service 校验 + worker-engine prompt 模板（commit `9fbf833`）。
- 🔄 **M5.3 Project↔CodeRepo↔Requirement 重构（Phase 1+2 已完成）**：
  - Phase 1 ✅ — 设计文档 [`m5-project-repo-design.md`](./architecture/m5-project-repo-design.md) + Prisma schema (CodeRepo / ProjectRepo / Requirement + Project / TodoItem 扩展) + company-service IStore CRUD 骨架。
  - Phase 2 后端 ✅ — CodeRepo CRUD API (`empty` / `git-url` 两种基线源)；ProjectRepo M:N 关联 API；createProject 自动配套 `kind='archive'` 仓 (存非代码归档物：需求文档 / 合同 / 验收报告)；archive 仓不可手动 attach/detach (系统专属)。
  - Phase 2 前端 ✅ — Web UI: 公司"代码 / 资源仓"tab + 创建仓向导 + 项目详情"关联仓"卡片（添加 / 解除 / archive 系统标识）。
  - Phase 3 ✅ — Requirement CRUD（`RequirementService` + `RequirementController`，状态流转 done 自动盖 completedAt；DTO 校验 projectId / codeRepoId 与公司绑定，codeRepo 必须 linked to project）；Web UI 公司"需求"tab + 项目详情内需求列表 + 创建/编辑/删除 dialog（含状态、归属项目、关联仓、负责人）。Todo passthrough 留到 Phase 4 接 worker-engine 时一起做。
  - Phase 4 ✅ — worker-engine `WorkspaceContext` 加 codeRepoId / codeRepoName / codeRepoWorkspacePath / codeRepoBareRepoPath + requirementId / Title / Description / Status；`loadWorkspaceContext` 解析优先级 codeRepoId → requirementId → projectId；`file-write` 沙箱根、`workspace-pr` 工作目录、`ensureProjectClone` 全部优先走 codeRepoWorkspacePath / share/repos/。company-service `POST /workspace/clone` 接受 `codeRepoId` 替代 `projectId`。prompts 改说"代码仓 / 需求"，standalone Requirement（无 projectId）跳过 PR 步骤。老 projectId 路径作 fallback 保留。
  - Phase 4 集成补 ✅ — Todo 创建路径 (3 服务 storage createTodo / delegate / create_subtodo) 透传 requirementId/codeRepoId；新 `POST /companies/:cid/requirements/:rid/dispatch` 端点把需求派给 assignee 生成 todo（继承 requirementId/codeRepoId/projectId，幂等去重）；Web UI 在需求编辑 dialog 加"派工到负责人"按钮（assignee 必填，状态非 done/cancelled）。
  - Phase 5 ✅ — 项目归档自动 git tag (`project/<slug>/<YYYY-MM-DD>`) + 跨仓 manifest (`deliveries/<cid>/project-<pid>-archive.json`); archive 详情页显示 tag.
  - Phase 6 ✅ — 清理 projectId 双轨：worker-engine WorkspaceContext 删 `projectWorkspacePath` / `projectBareRepoPath` 字段；file-write 沙箱 / autoCommit / ensureProjectClone / prompt 全部只走 codeRepoWorkspacePath；company-service 的 clone endpoint 仍兼容 projectId 但 worker 不再调用。
- ✅ **M5.4 SOUL 页结构化重设计**（commit `3644ebd`）— SoulMarkdownView 按 SOUL Markdown 实际段落 (身份卡 / 核心心智模型 / 决策启发式 / 表达DNA / 使用说明) 切结构卡片可视化编辑；删 PersonsView info tab 与 SOUL tab 的 4 字段重复；导入 dialog 去 JSON 选项。

---

### M5+：长期愿景（AI 自我成长）

**目标**：AI 通过一次次开发不断优化自己。

**内容（不强制时间表）**：

- AI 反思后自动更新自身 Skill 文档（"这次我学到了 X，要更新到 frontend-development/SKILL.md"）
- 跨项目元反思（"我做过 5 个登录系统，模式 A 比模式 B 效果好"）
- 沟通风格周期性反思（"我跟 CEO 说话太啰嗦，要更简洁"）
- 项目档案跨公司召回——AI 在新公司接到类似任务时主动调用过往经验
- AI 创建 AI（替 CEO 自动补人）

每个阶段（M0–M4）的 schema 设计都为这部分预留扩展位。

---

## 四、长期/搁置（暂不实施）

以下方向曾出现在旧规划中，目前不在路线图内。如未来需求变化可再讨论：

- **2D / 3D / VR 办公室场景**：管理 SPA 已经满足当前需求，沉浸式场景投入产出比低
- **Web3 / NFT / 资产市场**：脱离平台核心价值，先把协作做扎实
- **ROBOT（规则引擎）类型 Person**：AI 已能覆盖大部分场景，规则引擎暂不引入
- **Redis / BullMQ 异步队列**：当前 IdleLoop + 直接 HTTP 调用足够；引入会增加运维复杂度
- **多真实员工 + 账号系统**：当前一人公司不需要

---

## 五、模块独立验收标准

| 阶段 | 验收方式 |
|------|---------|
| M0 | 写一个完整开发 todo，AI 自动准备工作目录、file-write 沙箱生效、merge 检测冲突 |
| M1 | CEO → PM → Dev 链路 端到端跑通；阻塞冒泡到 CEO 可见 |
| M2 | 看板上能实时看到所有 AI 状态、委派树、PR 队列 |
| M2.5 | 加载社区 skill 后 AI 行为按 skill 指南；handler 不再重复 |
| M3 | 一个需求从一句话到 PR 自审到归档全自动；缺 skill 能反馈 |
| M4 | 历史项目可查；AI 接派活时考虑 trustScore |
| M5+ | 同一 AI 在不同时间段同类任务表现进步可观察 |

---

## 六、文档地图

| 文档 | 状态 |
|------|------|
| [project-overview.md](./project-overview.md) | 待 M2.5 之前同步重写（去掉 2D/Web3 章节） |
| [development-roadmap.md](./development-roadmap.md) | 本文档（v1.0 已重写） |
| [architecture/collaboration-model.md](./architecture/collaboration-model.md) | M0 阶段定稿 |
| [architecture/m0-design.md](./architecture/m0-design.md) | M0 阶段定稿 |
| architecture/m1-design.md | M0 完成后写 |
| [architecture/m2-design.md](./architecture/m2-design.md) | M2 阶段定稿 |
| [architecture/m2.5-design.md](./architecture/m2.5-design.md) | M2.5 阶段定稿（2026-05-12） |
| [architecture/system-design.md](./architecture/system-design.md) | Redis 章节标记搁置 |
| [architecture/communication.md](./architecture/communication.md) | 大部分被 collaboration-model 取代，待清理 |
| [architecture/workspace-flow.md](./architecture/workspace-flow.md) | 目录模型部分作废，PR 状态机保留 |
| [architecture/tools-and-skills.md](./architecture/tools-and-skills.md) | 待 M2.5 重写 |
| [architecture/person-structure.md](./architecture/person-structure.md) | 待 M2.5 删除 Capability 时同步修订 |
| [architecture/memory-system.md](./architecture/memory-system.md) | 不变 |
| [architecture/worker-engine.md](./architecture/worker-engine.md) | 保留绑定/状态机；执行流程在 M0/M1 中扩展 |
| [architecture/company-workspace-ui-plan.md](./architecture/company-workspace-ui-plan.md) | 保留 PR 一级菜单设计 |
