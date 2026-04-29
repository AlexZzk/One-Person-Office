# 协作模型（Collaboration Model）

> 版本：v1.0
> 日期：2026-04-28
> 状态：定稿（取代 communication.md / workspace-flow.md / company-workspace-ui-plan.md 中的部分内容）

本文档定义 ClawOffice 平台上人与 AI、AI 与 AI 协作的完整模型，包含：项目、群聊、1v1 会话、TodoItem、归档等核心实体的关系与生命周期。

---

## 一、设计前提

平台目标：**一人公司**——一个真实人（CEO）+ 多个 AI Person。

业务隔离：

- **公司（Company）** 是业务隔离单位：一个用户可以同时拥有多家公司（开发公司、移民服务公司等），公司之间数据完全隔离。
- 当前阶段不支持公司外部多真实员工；HUMAN 类型 Person 仅作为 CEO 自身的占位（账号体系延后）。

部署假设：**单机本地部署**。一台机器跑全部服务，所有 git 操作走文件系统路径，**无需网络、无需账号**。

---

## 二、核心实体与关系

```
Company
├── 0..N Project
│   ├── status: active | archived（不可逆）
│   └── 0..N Group Chat（每个 = 一个独立需求）
│       ├── status: active | archived
│       ├── 直接挂 ChatMessage（不分 session）
│       └── 直接挂 TodoItem（不分 session）
│
└── 0..N Direct Chat（1v1）
    └── 0..N ChatSession（话题切片）
        ├── projectId?（可选关联项目）
        ├── status: active | closed
        ├── 挂 ChatMessage
        └── 挂 TodoItem
```

### 实体职责

| 实体 | 职责 |
|------|------|
| Company | 业务隔离单位；持有项目、Direct Chat、AI 成员 |
| Project | 一个完整的开发对象；下挂多个需求（Group Chat）；归档不可逆 |
| Group Chat | **一个需求的全生命周期协作场所**（沟通/开发/测试/修 bug）；不分 session |
| Direct Chat | 两人间长期对话频道；用 Session 切话题 |
| ChatSession | Direct Chat 内的话题切片，承载一段连贯的沟通和工作 |
| TodoItem | 一个具体待办；必绑 chatId，决定回报去处 |

### TodoItem 的关联规则（重要）

```typescript
TodoItem {
  chatId:     string  // 必填：决定"完成时回到哪通知"
  sessionId?: string  // direct chat 来源时有；group 来源时为 null
  projectId?: string  // 工作类任务有；闲聊/提醒类可空
  ...
}
```

**核心原则**：TodoItem 只必绑 chatId，**不强制绑项目**。原因：

- 闲聊型："提醒我每天定点吃药" → 没有项目
- 工作型："实现登录功能" → 有项目
- 提醒型："今天临时开个会" → 没有项目

完成回报通过 sessionId 找回原 session（或直接 chatId）发 RESULT_REPORT，确保**会话隔离 + 内容溯源**。

---

## 三、群聊语义

### 铁律
- **一个群聊 = 一件事**：开了就是为一个需求服务，完成即归档
- **群聊不分 session**（M0/M1 阶段；上下文超长靠"压缩历史"应对，不开新 session）
- 长期上下文超长策略（后期）：压缩历史 → 打包成"前情提要" → 新建群聊继承

### 创建时机
- 由 AI 负责人或 CEO 决定立项后创建
- 工具：`create_project_and_group(projectName, requirementName, members[])`
- 原子操作：创建 Project + 创建 Group Chat（关联到该 Project）+ 拉入参与者

### 加人原则
- 已存在的需求群中途要加人，**只往群里加，不另开新群**
- 新需求 → 必须新群

### 归档流程

由 AI 负责人通过工具 `archive_group_chat(chatId)` 触发：

1. 校验：群下所有 TodoItem 必须为终态（done / cancelled）
2. 若有未完成 TodoItem：拒绝归档，列出清单要求确认（M0 简单策略）；后期升级为 AI 主动询问
3. 触发反思 + 写入 EpisodicMemory
4. 群状态 → archived（只读）

### 项目归档

由 CEO 验收后 AI 负责人执行 `archive_project(projectId)`：

1. 校验：项目下所有 Group Chat 必须 archived
2. 自动动作：
   - git tag 打版本（如 `v1.0-archived-20260428`）
   - 聊天记录冻结
   - 生成项目档案（`docs/archive/{projectId}/`）
   - Project.status → archived
3. 不可逆：归档后**无法重新激活**；要继续做必须建新项目（哪怕是回退也算新项目）
4. 归档后通过"历史项目查看"页面访问（M2/M3 提供）

---

## 四、1v1 Direct Chat 语义

### Session 切片
- 每个新话题开新 Session（CEO/AI 主动开）
- Session 内可派 TodoItem
- Session.projectId 可选——讨论某项目时关联，否则空

### 典型用法
- CEO ↔ AI 秘书：闲聊、咨询、定提醒（多 session 并行）
- PM AI ↔ Dev AI：单线沟通（如对齐接口字段、单独问细节）
- 私下沟通后结论应该回到对应 Group Chat 同步

### Session 关闭
- CEO 或 AI 主动关闭（"这个话题告一段落"）
- 触发反思 + 写入 EpisodicMemory（已实现）
- 关闭前必须所有 TodoItem 为终态

### 派活合法性
- 1v1 Chat 也允许下达 COMMAND/DELEGATION
- Worker Engine 执行时通过 sessionId → projectId 链路找到工作目录
- 若 session 无 projectId：纯闲聊型 todo（如提醒）允许；工作型 todo（涉及代码/文档）拒绝并提示"需要先关联项目"

---

## 五、Workspace（项目工作空间）

### 目录模型

```
{workspaceRoot}/{companyId}/projects/{projectId}/
├── shared.git/                  ← 公司共享 bare repo（唯一事实源）
└── workers/
    ├── {personA-id}/
    │   └── {projectName}/       ← Person A 的工作副本（git working tree）
    └── {personB-id}/
        └── {projectName}/       ← Person B 的工作副本
```

### 铁律

- AI 只能写 `workers/{自己的 personId}/{projectName}/` 目录下
- AI 不能直接写 `shared.git/`
- 协作 = 在自己副本里 commit → 通过 PR 推到 shared.git
- 看到别人的最新代码 = 等 PR merge 后从 shared.git sync

### 单一事实源

**所有项目内容存在 git 里。** 删除原有的 ProjectDocument / PersonalProjectCopy / PersonalDocument 数据库双轨制（M0.5）。

UI 编辑文档 = 调 API → API 操作对应工作目录的 git → commit/push。

### 项目创建时的初始内容

CEO 创建项目时，可选择三种初始化方式：

| 方式 | 系统行为 |
|------|---------|
| 空项目 | `git init --bare` 空 bare repo |
| 导入本地源（非 git） | `git init --bare` + 用源内容做 initial commit |
| 导入本地源（已是 git 仓） | `git clone --bare <localPath>` 保留历史 |

幂等性：bare repo 已存在则跳过初始化。

### 副本生命周期

- AI 第一次执行某项目相关 TodoItem 时，Worker Engine 自动 `git clone <bare-repo> <worker-path>`（M0.3）
- 之后幂等
- 执行任务前可选自动 sync（pull 最新）（M0.4 / M3）

---

## 六、TodoItem 完成回报链路

```
1. AI 完成执行 → action: complete
2. 系统读取 todo.chatId（必有）
3. 若 sessionId 有 → 在该 session 内发 RESULT_REPORT
   若 sessionId 无（group chat 来源）→ 直接在 chat 内发 RESULT_REPORT
4. 若 todo 是 DELEGATION 来源 → 同时通知委派方（parentTodo.assignedToPersonId）
5. 父 TodoItem 检查：所有 waitingForTodoIds 已完成 → 自动 unblock
```

---

## 七、AI 间委派与协作

### 委派语义（M1 实现）

新增字段：

```typescript
TodoItem {
  parentTodoId?:     string      // 父任务 ID（委派链根）
  delegatedByPersonId?: string   // 是谁派给我的
  waitingForTodoIds: string[]    // 我在等哪些子任务完成
  blockedReason?:    string      // 阻塞原因（NEED_PERSON / NEED_TOOL / NEED_INFO 等）
  blockedDetail?:    string      // 阻塞详情
}
```

### 委派动作（Worker Engine action）

新增 `delegate` action：

```json
<execution>
{
  "action": "delegate",
  "title": "实现登录前端表单",
  "description": "...",
  "assignToPersonId": "person_dev_a_id",
  "priority": 70
}
</execution>
```

效果：
- 创建子 TodoItem（chatId 继承父 todo，sessionId 继承父 todo）
- 父 todo 进入 `waiting_for_subtasks` 状态，进入 waitingForTodoIds[]
- 子 todo 完成后自动通知父 todo 所在 person，触发父 todo 重新调度

### 缺人通用反馈机制

任何 AI 拆解任务时发现"需要某种角色但没找到合适的"：

```
1. AI 检查公司里是否有合适 Person
2. 无 → todo.status = blocked
        todo.blockedReason = "NEED_PERSON"
        todo.blockedDetail = JSON: {roleNeeded, why}
3. 通知 delegatedByPersonId（父任务委派方）
4. 父 AI 收到后自评：自己能不能补这个缺
5. 若也补不了 → 同样 blocked → 继续向上反馈
6. 一路冒泡到 CEO
7. CEO 在 UI 上看到 blocked 的 todo + 缺人原因 → 创建新 AI Person 加入公司
8. 创建完成后 → 解除 blocked → 重新派
```

后续可复用此机制处理"缺工具"、"缺权限"、"缺信息"等场景。

---

## 八、反思与记忆触发时机

| 触发点 | 写入实体 | 实现状态 |
|--------|---------|---------|
| TodoItem 完成 | ReflectionRecord | 已有（E3） |
| Direct Chat 的 Session 关闭 | EpisodicMemory | 已有（E2） |
| Group Chat 归档 | EpisodicMemory + 需求级反思 | M3 新增 |
| Project 归档 | 项目档案 + 跨需求元反思 | M3+ 新增 |
| 周期性沟通风格反思 | （新表 CommunicationReflection） | M5+ 长期愿景 |

---

## 九、Skill 与 Tool 角色（与协作模型的关系）

> 详细设计见 M2.5（[development-roadmap.md](../development-roadmap.md)）

- **Skill**（Claude Code 风格）：可挂载到 Person 或 Company 的"操作指南包"，按需加载，不污染 system prompt
- **Tool**（外部能力）：file-write、workspace-pr、shell、http、email 等，可配置授权
- **Capability** 概念在 M2.5 内**删除**（详见 roadmap）

协作场景中：
- AI 接到 todo 时：根据任务描述自动加载相关 Skill
- AI 执行过程中：根据需要调用 Tool
- 调用记录：写入 BehaviorLog，UI 在"AI 活动"侧栏展示，不污染聊天

---

## 十、AI 自我成长（长期愿景）

> 仅作为方向记录，M5+ 实现

- AI 反思后自动更新自身 Skill 文档（"我学到了 X"）
- 跨项目元反思（"我做过 5 个登录系统，模式 A 效果最好"）
- 沟通风格周期性反思（"我跟 CEO 说话太啰嗦，要更简洁"）
- 项目档案索引——"我做过哪些项目"可查可召回

每个阶段（M0–M5）的 schema 设计都为这部分预留扩展位（特别是 BehaviorLog、ReflectionRecord 的数据结构）。

---

## 十一、与现有规划文档的关系

| 旧文档 | 处理 |
|--------|------|
| `communication.md`（DELEGATION/intent 详细描述） | 大部分作废；本文档 + M1 设计取代 |
| `workspace-flow.md`（PR 流程） | 保留 PR 状态机部分；目录模型由本文档替代 |
| `company-workspace-ui-plan.md`（UI 规划） | 保留 PR 一级菜单设计 |
| `worker-engine.md`（执行引擎设计） | 保留绑定关系/状态机；执行流程在 M0/M1 中扩展 |
| `tools-and-skills.md` | M2.5 实施时整体重写 |
| `memory-system.md`（E2 记忆系统） | 不变 |
| `person-structure.md`（Person 结构） | M2.5 删除 Skill/Capability 时同步修订 |
| `system-design.md` | Redis 队列章节标记为"暂不实施" |
