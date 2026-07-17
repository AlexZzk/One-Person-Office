# 会话交接文档（2026-05-12 更新 · M4 完成）

> **给下一个会话**：本文档是 M0 + M1 + M2 + M2.5 全部完成后的状态归档，让新会话能直接接手 M3 工作，无需重新讨论需求。
>
> 当前分支：`claude/review-codebase-status-bINNF`（origin 同步到 commit M2 完成的 head）

---

## 一、产品愿景（已锁定，无需再讨论）

**ClawOffice = AI 协作交付平台**

- **一人公司**：CEO 是唯一真实人，多个 AI Person 为员工
- **业务隔离**：Company 是顶层（CEO 可同时拥有"开发公司"+"移民服务公司"等）
- **核心场景**：CEO 把需求一句话给到"负责人 AI"，由负责人自主拆解、委派给同事 AI、最终以 PR/项目档案形式交付
- **当前阶段聚焦**：软件开发场景

旧愿景里的 **2D/3D 场景、Web3 市场、ROBOT 类型、Redis 队列**已正式从路线图删除，移到 `docs/development-roadmap.md` 的"长期/搁置"章节。

---

## 二、协作模型（已定稿，所有实现遵循这个）

详见 [`docs/architecture/collaboration-model.md`](./architecture/collaboration-model.md)。关键规则速查：

### 实体层级
```
Company
├── 0..N Project (status: active | archived,不可逆)
│   └── 0..N Group Chat (每个 = 一个独立需求)
│
└── 0..N Direct Chat (1v1)
    └── 0..N ChatSession (话题切片,可关联 project)
```

### 铁律
- **群聊 = 一件事 = 一个需求**：群聊不分 session（同一群聊就解决一件事完成即归档）。新需求开新群聊。
- **1v1 用 Session 切话题**：CEO ↔ AI 秘书的对话流，多 session 并行
- **AI 也可以 1v1 私聊**（不是只走 group），用 Session 切边界
- **TodoItem 关联**：必绑 `chatId`（决定回报去处）、可绑 `sessionId`（direct 时）+ `projectId`（工作类时；闲聊/提醒可空）
- **Workspace 单一事实源**：`{root}/<companyId>/projects/<projectId>/shared.git/` bare repo + `workers/<personId>/` 工作副本。AI 只能写自己副本，提交走 PR

### Skill / Tool（M2.5 实施）
- **Capability 概念已确认删除**（之前的 Skill 表"内在能力等级"是装饰性数据）
- 新 **Skill** = Claude Code 风格的可加载操作指南包（`<name>/SKILL.md`）
- **Tool** 增强：公司级共享授权 + 按需注入

---

## 三、已完成里程碑（M0 + M1）

### M0：协作底层修复 ✅

| 步骤 | commit | 内容 |
|------|--------|------|
| M0.1 | `b7229ab` | TodoItem/Chat/Session 接入 projectId；Worker Engine 工作上下文重构 |
| M0.2 | `f7d1c1a` | file-write 路径沙箱（双层：Executor 注入 `_workspaceRoot` + Handler 校验） |
| M0.3 | `7c022d6` | 删 cp -r 分支；统一 git clone；Executor 主循环前自动 ensure clone |
| M0.4 | `b899331` | merge 严格 fast-forward 校验 + 冲突文件列表；workspace-pr 幂等 |
| M0.5 | `efbe804` | 删除 ProjectDocument/PersonalDocument 等 3 张表 + 改 git 单轨制；新增文件 API |
| M0.6 | `8d7e5da` | 7 handler + IToolHandler 接口抽到 `packages/tools-runtime/` |

总变化：**+1356/−2904 行（净减 1548 行）**

详见 [`docs/architecture/m0-design.md`](./architecture/m0-design.md) 第八节"实施完成情况"。

### M1：DELEGATION 强语义 + 委派树 ✅

commit `585eec1`，16 文件 +493/−29

**新增能力**：
- TodoItem 5 个新字段（`parentTodoId / delegatedByPersonId / waitingForTodoIds / blockedReason / blockedDetail`）+ 2 状态（`waiting_for_subtasks / blocked`）
- Worker Engine 新 action：`delegate`（委派到具体同事）+ `block`（公司级缺资源沿委派链冒泡）
- 子 todo 完成时自动从父 `waitingForTodoIds` 移除；清空时父 → pending + 主动 `tryDispatchNext`（不等 30s tick）
- AI prompt 加"可委派同事清单"区块，动作菜单从 6 扩到 8
- `IStore.findTodoById` 用于子→父反查

**未实现（推迟到 M3 一并做）**：
- 派出去的任务 N 小时无响应自动告警委派方
- 委派关闭/取消 action（cancel_delegate）
- 死锁检测（A→B→A 环形委派）
- 委派树 UI（M2 做）

详见 [`docs/architecture/m1-design.md`](./architecture/m1-design.md)。

### M2.5（子集）：删除旧 Capability ✅

commit `0a8cd2b`，25 文件 net **−1134 行**

**净删除**（无新功能）：
- 旧 Skill 表 + 关联（schema / 3 服务 store / types）
- Person 服务：4 个 `/persons/:id/skills` 路由 + 5 个 service 方法 + DTO
- ReflectionService：`applySkillDeltas` + LLM `skillAssessments` 提示
- Web UI：技能 tab（~300 行） + `SkillEditDialog.vue` / `AddSkillDialog.vue` + 4 个 API

### M2.5（完整版）：新 Skill 体系 + 公司级 Tool 授权 + BehaviorLog ✅

**已实现**（M2.5 full）：
- **Skill 包**：Claude-Code 风格 `<id>/SKILL.md + manifest.json`。内置在 `tools/skills/`，公司专属在 `{root}/companies/{id}/skills/`（公司同名覆盖内置）
- **加载流程**：AI 看到 Skill Index → 输出 `load_skill {skillId}` → SKILL.md 注入下一步 prompt 末尾；单次执行上限 3 个
- **公司级 Tool 授权**：新增 `CompanyToolAuthorization` 表 + 3 个 IStore 方法（upsert/delete/find）+ `resolveAuthConfig`（Person 个人 config 非空时覆盖，否则用 Company config）+ Tool Index 自动 union
- **BehaviorLog**：4 个事件（`skill_loaded` / `tool_invoking` / `tool_succeeded` / `tool_failed`）+ 看板"AI 活动"侧栏"近期事件"流（颜色编码）
- **prompt slim**：Tool 列表改为"Tool Index"（name + 1-line），完整 schema 仅在 `use_tool` 加载
- **Web UI**：CompanyDetailView 新增 "Skill 包" tab（卡片列表 + 点击打开 SKILL.md 详情）+ dashboard 加 BehaviorLog 流
- **内置示例**：`code-review-checklist` / `git-commit-best-practices`

**未实现（推迟）**：公司级 Tool 授权的 Web UI（API 就绪，需要套用 Person Tool 授权页面）、Person 级 Skill 订阅过滤、Skill 内嵌脚本/资源解析、Marketplace 真正发布流程。详见 [`docs/architecture/m2.5-design.md`](./architecture/m2.5-design.md) §八。

### M2.5+ 收尾（M3 前清理，2026-05-12）

进入 M3 之前对内置 Tool / Skill 集合做了一次清空 + 重建，让测试流可控。

**内置 Tool 精简到 6 个**：
- `shell-runner` — 执行 shell；**含危险命令黑名单**（rm -rf /、dd of=/dev、mkfs、curl|sh、sudo、shutdown 等命中后 `success=false code='DANGEROUS_COMMAND'`，写 `dangerous_blocked` BehaviorLog）
- `file-write` — 写文件（保留 _workspaceRoot 沙箱）
- `browser-automation` — Playwright 控制浏览器（已有，依赖 playwright npm 包）
- `screen-capture` ← **新增** — 跨平台截屏/录屏（OS 原生工具优先，ffmpeg 录屏选装；检测不到二进制返回 NOT_AVAILABLE，不假装成功）
- `http-request` — 通用 HTTP 客户端（基础设施保留）
- `workspace-pr` — PR 流（基础设施保留）

**删除**：`email` / `office` / `pdf`（manifest + handler + tools-runtime 导出 + 两服务 tool.module / tool-registry 引用）

**Skill 包清空**：删除 M2.5 阶段加的 2 个示例（code-review-checklist / git-commit-best-practices）—— 架构改了重新写。

**TodoList 明确为 Person 固有能力**：通过 `create_subtodo` / `delegate` Action 在执行循环内使用，**不**作为 Skill 或 Tool。

详见 [`docs/architecture/tools-and-skills.md`](./architecture/tools-and-skills.md) 重写版。

### M2：委派树可视化 + 公司全局看板 ✅

详见 [`docs/architecture/m2-design.md`](./architecture/m2-design.md)。

**新增能力**：
- 后端单一聚合端点 `GET /companies/:id/dashboard`（`findTodosByPersonIds` + projects + PR queue + 成员活动 一次返回）
- `CompanyDetailView` 新增"看板"tab（默认 tab）
- `DelegationTree.vue` Vue Flow 图形化委派树（递归 BFS 布局）
- 5 张 summary 卡 + 活跃项目 / PR 队列 / AI 活动流三栏
- 30s 轮询 + 手动刷新按钮

**未实现（推迟）**：BehaviorLog 写入（M3）、SSE（按需）、拖拽布局（长期）

---

## 四、当前代码状态

### 分支
- `claude/review-codebase-status-bINNF`

### 编译状态
- 4 服务（person / worker-engine / company / gateway）的 `tsc --noEmit` 全部干净（除 9 个 pre-existing rootDir 问题）
- web 3 个 pre-existing TS 错误（与 master 一致，非本工作引入）：
  - `CreatePersonDialog.vue` 类型转换
  - `EditPersonForm.vue` 缺 `department` 字段（×2）

### 已知遗留
1. **services/person/src/company/** 是 gateway 不路由到的死代码副本。M0.5 已经把 legacy 路由删除（保持编译），但整个目录的去除留给 controller dedup（暂未做）。
2. ~~**`nest build` 失败**~~ 已过时：2026-07-13 实测 5 个服务 `nest build` + web `vite build` 全部通过，部署链路（Dockerfile / PM2 / deployment.md）已同步修复。
3. **文件模式多服务并发写丢数据**：`STORAGE_ADAPTER=file` 下各服务持内存快照、保存时整体覆盖 store.json（last-writer-wins）。文件模式仅用于单服务体验，多服务/生产必须用 prisma。详见 deployment.md §二。

### 数据迁移注意
M0.5 删除了 3 张表（`ProjectDocument / PersonalProjectCopy / PersonalDocument`）。生产部署前需备份 + 写一次性脚本把 `ProjectDocument.content` 写到 git。文件模式（`STORAGE_ADAPTER=file`）下旧 JSON 字段会被忽略。

---

## 五、剩余路线图

完整版见 [`docs/development-roadmap.md`](./development-roadmap.md)。摘要：

### M3：AI Reviewer + 反思扩展 + 缺技能反馈 ✅ 已完成（2026-05-12）

详见 [`docs/development-roadmap.md`](./development-roadmap.md#m3) §M3。摘要：

- **M3.1 AI Reviewer**：PR 创建即自动给 AI reviewer 派 sourceType=PR_REVIEW Todo；新 `submit_review` action；按 `minReviewers` 多人聚合判定。
- **M3.2 缺 Skill / Tool 反馈**：block reason 加 `NEED_SKILL`；阻塞 todo 详情有"我已解决，重新尝试"按钮一键拉回 pending（清 blockedReason/Detail/startedAt）。
- **M3.3 归档反思**：`reflectionService.reflect()` 扩到 'chat' / 'project'；`POST /chats/:id/archive` 关闭 session + 触发需求级反思；project archived 时 company 经 HTTP 调 person `POST /persons/:id/reflect` 跨需求反思。
- **M3.4 未完成 todo 询问 + 交付物清单**：archive 前盘点 chat 关联未完成 todo + 在 chat 发系统消息；PR merge 成功后生成 delivery manifest（path + sha256 + author + time）写到 `{root}/deliveries/{companyId}/pr-{id}.json`，返回 `deliveryManifestPath`。

### M4：关系层 + 历史项目查看页 ✅ 已完成（2026-05-12）

- **M4.1 Relationship**：`PersonRelationship` 表 (trustScore / collaborationCount / lastInteractionAt) + 事件驱动加减分 (complete +2 / defer -3 / block -1 / approved +1 / rejected -2) + prompt 注入 trustScore 等级提示 + `GET /persons/:id/relationships`。
- **M4.3 历史项目查看页**：项目列表 `进行中/已归档` 切换 + "档案"按钮弹出 ArchiveDetail dialog (chats + PRs + deliveryManifests)。
- **M4.4 档案搜索**：`/companies/:id/archive-search?q=` 跨 project / chat / 消息 LIKE + snippet,UI 顶部搜索框 + 命中列表。
- **M1 推迟**：`IdleLoopService.scanTimeouts()` 每轮扫超时 (in_progress 30min / waiting_reply 24h → defer);`cancel_delegate` action 让委派方主动撤销子任务。
- **未做**: 死锁检测 (todo A 等 B 等 A 链路), 推到 M5。

### M5 优化项（2026-05-12 增量）✅ 已完成

- **M5.1 SOUL 工作台重构**：新 `SoulMarkdownView.vue` 组件,渲染 Markdown + TOC 锚点 + 渲染/原始切换;SOUL 导入 dialog 改成左右分栏(编辑+实时预览)。
- **M5.2 AI 自主创建项目**:新 `Person.canCreateProject` 权限位 (Prisma schema + 3 服务 types + DTO + mapper);`company.service.createProject` 校验 AI 须 `canCreateProject=true`;execution-cognition prompt 在 `canCreateProject` 时给出 `POST /companies/:id/projects` 的 http-request 模板;EditPersonForm 加权限 switch。

### M5.3 Project ↔ CodeRepo ↔ Requirement 重构 🔄 Phase 1 完成 (设计 + schema)

CEO 确认的模型: `CodeRepo` 公司级仓池 + `Project↔CodeRepo` M:N + 新建 `Requirement` 表 + UI 创建 standalone requirement + PM 点归档自动打 tag。

- ✅ **Phase 1**: 设计文档 `docs/architecture/m5-project-repo-design.md` + Prisma schema (CodeRepo / ProjectRepo / Requirement + Project/Todo 扩展) + company-service IStore CRUD 骨架与最小 file/prisma 实现。
- ✅ **Phase 2 后端**: CodeRepo CRUD HTTP API (`POST/GET/PATCH/DELETE /companies/:id/code-repos`，支持 `source.type='empty' | 'git-url'` 两种基线)；ProjectRepo M:N 关联 API；createProject 自动配套 `kind='archive'` 的 CodeRepo (存非代码归档物，role='archive')；archive 仓系统专属不可手动 attach/detach。
- ⏳ Phase 2 前端: Web UI 公司"代码 / 资源仓"tab + 项目详情"关联仓"卡片 + 创建仓向导。
- ⏳ Phase 3: Requirement CRUD + Web UI (项目内 + standalone 入口)。
- ⏳ Phase 4: worker-engine WorkspaceContext 主键切到 codeRepoId, file-write / workspace-pr / clone 重新指向 share/repos/{name}/。
- ⏳ Phase 5: 项目归档自动打 tag + manifest 聚合。
- ⏳ Phase 6: 清理双轨,移除 projectId 兜底路径。

业务路径 (file-write / workspace-pr / cognition) 本次未动,旧 projectId 流程继续兼容。

### M5+：长期愿景（AI 自我成长） ⏳ 下一步

详见 [`docs/development-roadmap.md`](./development-roadmap.md) §M5+。重点:
- AI 反思后自动更新自身 Skill 文档
- 跨项目元反思
- 沟通风格周期性反思
- 项目档案跨公司召回
- AI 创建 AI

### M4：关系层 + 历史项目查看页

**待做**：
- Relationship 层：`trustScore / collaborationCount / lastInteractionAt / notes`（AI 反思后写入）
- 影响行为：AI 接受同事委派时参考 trustScore；优先回应高信任度同事
- 历史项目查看页：列出所有 archived 项目（聊天记录 / 文档 / git tag / merged PR / archived reflections）
- 项目档案搜索

### M5+：长期愿景（AI 自我成长）

不强制时间表。AI 反思后自动更新自身 Skill 文档、跨项目元反思、沟通风格周期性反思、AI 创建 AI 等。

### 已搁置（暂不实施）

2D/3D/VR 场景 / Web3 市场 / ROBOT 规则引擎 / Redis 异步队列 / 多真实员工账号系统

---

## 六、新会话开工建议

### 第一件事：读这 5 份核心文档
1. [`docs/handoff-to-next-session.md`](./handoff-to-next-session.md) — 本文档（你现在在读）
2. [`docs/development-roadmap.md`](./development-roadmap.md) — 路线图全貌
3. [`docs/architecture/collaboration-model.md`](./architecture/collaboration-model.md) — 协作模型规则
4. [`docs/architecture/m1-design.md`](./architecture/m1-design.md) — M1 委派树实施细节
5. [`docs/architecture/m2-design.md`](./architecture/m2-design.md) — M2 看板实施细节

读完上面 5 份就能直接动 M2.5 完整版（新 Skill 体系）或 M3 代码。

### 第二件事：M2.5 完整版的设计点
- Skill 包 manifest 格式（参考 Claude Code 的 `<name>/SKILL.md`）
- Skill 按需注入策略（按任务描述匹配 vs 关键词匹配 vs 显式装备）
- Tool 公司级 vs Person 级授权的覆盖语义
- Skill 包来源：本地 / git submodule / 未来 marketplace

### 不要做的事
- ❌ **不要重新讨论是否需要 Capability**——已确认删除
- ❌ **不要回到 2D 场景 / Web3 市场**——已正式搁置
- ❌ **不要给 ROBOT 类型补代码**——schema 字段保留就好，不开发
- ❌ **不要引入 Redis/BullMQ**——IdleLoop + 直接 HTTP 调用足够

---

## 七、运行环境提示

### 启动流程（开发模式）
```bash
pnpm install
pnpm --filter @claw/shared build      # 构建共享类型
pnpm --filter @claw/data-access build # 构建共享存储层 (R6 后三服务编译依赖它)
pnpm db:generate                       # 生成 Prisma client（schema 改了之后必跑）
pnpm dev:person:file                   # 终端 1 — Person 服务（文件模式）
pnpm dev:company:file                  # 终端 2 — Company 服务
pnpm dev:worker:file                   # 终端 3 — Worker Engine
pnpm dev:gateway                       # 终端 4 — Gateway
pnpm dev:web                           # 终端 5 — 前端 UI
```

### 数据库 vs 文件模式
- 文件模式（`STORAGE_ADAPTER=file`）零依赖，开箱即用
- 数据库模式需要 PostgreSQL + pgvector，跑 `pnpm db:push`

### 端口一览
- 3000 — 前端 UI
- 8080 — Gateway
- 8081 — Person 服务
- 8083 — Company 服务
- 8082 — Worker Engine

### 测试 M1 委派链（人工）
1. 创建公司 + 至少 3 个 AI Person（每个都配好 LLM cognition）
2. 把 3 个 Person 都加入公司
3. 创建 Project，新建 group chat 关联到 project，把 3 人都加入群
4. 在群里给"PM 角色"发 COMMAND："拆给 Dev-A 写前端、Dev-B 写后端，做完汇总报告"
5. 观察日志：PM 应该输出 2 个 `delegate` action，状态变 `waiting_for_subtasks`
6. Dev-A / Dev-B 各自完成后，PM 自动恢复并继续

---

## 八、文档地图

| 文档 | 作用 | 何时更新 |
|------|------|---------|
| `docs/handoff-to-next-session.md` | 会话交接（本文件） | 每个里程碑完成后 |
| `docs/development-roadmap.md` | 完整路线图 | 每个里程碑完成后 |
| `docs/architecture/collaboration-model.md` | 协作模型规则 | 协作语义变化时 |
| `docs/architecture/m0-design.md` | M0 设计 + 实施情况 | 已定稿 |
| `docs/architecture/m1-design.md` | M1 设计 + 实施情况 | 已定稿 |
| `docs/architecture/m2-design.md` | M2 设计 + 实施情况 | 已定稿 |
| `docs/architecture/m2.5-design.md` | （待写） | 开 M2.5 完整版前 |
| `docs/getting-started.md` | 启动指南 | 服务/端口变化时 |
| `docs/project-overview.md` | 产品愿景 | 大方向变化时（建议 M2.5 后整体重写一次） |

---

## 九、不确定事项 / 待 CEO 拍板

M2 阶段已确认的选择（图形化树 + 30s 轮询 + Element Plus + 先 M2.5 子集后 M2）已落地。

下一阶段（M2.5 完整版 → M3）开工前可能需要决定：

1. **新 Skill 包格式**：完全照抄 Claude Code 的 `<name>/SKILL.md` 还是定制？
2. **Skill 来源**：本地内置 / git submodule / 未来 marketplace —— 哪个先做？
3. **Tool 公司级授权**：CEO 一次配置全公司继承时，Person 级覆盖的 UI 入口在哪里？
4. **BehaviorLog 写入路径**：M3 时统一在 worker-engine 的 ToolRunner / ExecutionCognition 出入口拦截写入？
5. **AI Reviewer 角色**：是 Person 上的标记还是公司配置？哪些 PR 自动派给 AI Reviewer？
6. **session 关闭与 group chat 归档的反思整合**：M3 实施时是否合并到一套机制？
