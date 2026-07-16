# 任务生命周期恢复 + 立项闭环（Intake Chain）

> 版本：v1.0
> 日期：2026-07-16
> 状态：已实现
> 关联：collaboration-model.md / m5-project-repo-design.md / v0.x-multi-agent-fix-plan.md

本文档记录一次针对"一人公司协作核心链路"的修复：解决两个长期存在的断层——

1. **任务被中断后无法再唤起**（deferred 是死状态、进程重启丢任务、LLM 抖动杀链路）
2. **需求 / 项目 / 工作空间 / 代码仓概念割裂**（聊天里提需求 → 需求没登记、项目没创建、任务没绑仓 → 实施者文件工具全被拒 → 流程卡死）

---

## 一、断层诊断（修复前）

### 1.1 中断不可恢复的根因

| 中断来源 | 旧行为 | 后果 |
|---------|--------|------|
| LLM 调用失败（限流/网络/过载） | 立即 `deferred`，**且不发任何通知** | 一次 429 杀死整条委派链 |
| 执行超时（15min） | 立即 `deferred` | 同上 |
| worker-engine 进程重启 | 任务停留 `in_progress`，30min 后被 scanTimeouts 打成 `deferred` | 重启即丢任务 |
| ask_colleague 等待 24h 无回复 | `deferred` | 对方一次没回，任务死 |
| 执行体内部异常 | finally 兜底 `deferred` | 同上 |

**关键事实：`deferred` 没有任何自动恢复机制。** IdleLoop 只调度 `pending`；看板的"重新尝试"按钮只对 `blocked` 开放。所有系统性故障（并非 AI 主观放弃）都被汇入了这个死状态。

### 1.2 概念割裂的根因

用户在聊天里对 PM 说"我要做个人博客"时的实际链路：

```
用户消息 → ChatService.generateAIReply → PM 输出 <action type=todo>
  → createTodo(projectId = chat/session 继承, 直聊里通常是 null;
               requirementId / codeRepoId 永远是 null)
  → PM executor 拆解 → delegate 子任务(继承父任务的 null 绑定)
  → 实施者 file-write → "TOOL_FAILED: 任务未绑代码仓" → ask/block → 卡死
```

- 聊天大脑的动作词表只有 `todo / relay / done`——**没有任何动作能创建需求或项目**
- Requirement 服务有完整 CRUD + dispatchTodo（正确绑定），但只有 UI 能调，AI 够不到
- M5.2 的 `canCreateProject` + http-request 模板是唯一的 AI 立项途径，但创建后**不回填当前任务**，
  当前任务依然无绑定，文件工具照样被拒——等于没修

---

## 二、修复 1：任务生命周期恢复

### 2.1 状态机语义收紧

核心原则：**区分"系统性中断"和"主观放弃"**。

- **系统性中断**（LLM 失败 / 超时 / 进程崩溃）→ 带退避自动重试，不进死状态
- **主观放弃**（AI 明确输出 `defer`、MAX_STEPS 无进展、循环检测）→ `deferred` + 通知委派方（原有行为）

### 2.2 requeueOrDefer（executor）

所有系统性中断统一走 `ExecutorService.requeueOrDefer(person, todo, reason)`：

```
attempts < 3 → status='pending', dueAt = now + attempts*2min（退避）,
               blockedReason='SYSTEM_RETRY',
               blockedDetail=JSON {attempts, lastError, nextAttemptAt}
attempts ≥ 3 → deferred + notifyDeferred（提示用户可在看板一键重排）
```

- 重试计数记在 `blockedReason='SYSTEM_RETRY'` + `blockedDetail` JSON 里，**无 schema 变更**
- 只统计**连续**失败：任意一次 LLM 成功响应即清零标记
- IdleLoop 天然跳过 `dueAt` 在未来的 pending 任务，退避由此实现

接入点：LLM 调用失败、15min 执行超时（带 `aborted` 标志让迟到的循环立即退出）、
finally 兜底、scanTimeouts 的 in_progress>30min。

### 2.3 启动孤儿恢复（idle-loop）

worker-engine 是唯一执行进程 → 进程启动时任何 `in_progress` 任务都是孤儿（旧进程已死）。
`recoverOrphansOnBoot()` 在首轮 tick 前把它们直接拉回 `pending`、busy 的员工重置 idle。
**重启后 30 秒内任务自动继续，不再等 30 分钟然后死掉。**

### 2.4 waiting_reply 超时唤醒（idle-loop）

等回复超过 24h 不再 defer：在等待的会话里写一条系统 NOTIFY（"等待 X 已超 24h，请调整策略"），
把任务拉回 `pending`。恢复执行的 AI 在 Recent Context 里看到提示，自主决定换人问 / 直接决策 / 上报。

### 2.5 看板兜底（web）

任务详情弹窗的重试按钮从仅 `blocked` 扩展到 `blocked | deferred`（deferred 显示"重新排入队列"）。
彻底放弃的任务用户始终有一键复活的入口。

---

## 三、修复 2：立项闭环（setup_project 动作）

### 3.1 新执行动作

```json
<execution>{"action":"setup_project",
  "projectName":"personal-blog",
  "requirementTitle":"个人博客系统",
  "requirementDescription":"...markdown 详述..."}</execution>
```

一个动作原子完成整条 Intake Chain：

```
按名字找项目(不区分大小写)
  ├─ 存在 → 复用
  └─ 不存在 → 经 company-service 创建
              (自动配套 kind='project' 主仓 + archive 仓 — P0-B 已有能力;
               AI 创建受 canCreateProject 权限约束, 无权限时返回结构化指引)
→ 解析主代码仓 (ProjectRepo role='main' 优先, 其次 kind='project')
→ 创建 Requirement (绑项目+主仓, assignee=当前 person, status='developing')
→ 回填当前 todo 的 projectId / requirementId / codeRepoId (DB + 内存对象)
→ 回填来源会话 (group chat 补 chat.projectId; direct chat 补 session.projectId)
```

执行主循环在该动作后**重载 workspace 上下文 + ensure clone**——同一次执行的后续步骤
立即可用文件工具；此后 `delegate` / `create_subtodo` 的子任务自动继承绑定（原有继承逻辑）。

### 3.2 角色与提示词

- JobProfile 白名单：`pm` / `ceo` / `generalist(default)` 获得 `setup_project`
- PM promptGuidance 增加铁律：**需求确认之后、委派之前，任务未绑项目就必须先 setup_project**
- 未绑定任务的 Workspace 提示改为指向 setup_project（原先引导写 `_local` 临时目录的指引删除）
- M5.2 的 http-request 建项目模板废弃，统一走 setup_project

### 3.3 修复后的标准流程（个人博客示例）

```
1. 用户 → PM 直聊: "我要做个人博客"
2. PM 聊天大脑: <action todo> 给自己建任务
3. PM executor:
   step1 ask_colleague 用户确认需求(INTAKE PROTOCOL, 原有)
   step2 setup_project → 项目"personal-blog"创建 + 主仓初始化 + 需求登记
                        + 本任务/本会话绑定
   step3+ delegate 架构师/前端/后端 (子任务全部继承 项目+需求+仓+任务分支)
4. 实施者: workspace-pull → file-write(自动 commit+push) → 根任务完成自动交付 PR
5. 用户在"推送请求"页审核合并; 需求在需求列表可见、项目在项目列表可见
```

---

## 四、涉及文件

| 文件 | 变更 |
|------|------|
| `services/worker-engine/src/executor/executor.service.ts` | setup_project 动作 + requeueOrDefer + LLM 失败/超时/finally 改重排队 + workspace 热重载 |
| `services/worker-engine/src/idle-loop/idle-loop.service.ts` | 启动孤儿恢复 + in_progress 超时改重排队 + waiting_reply 超时改唤醒 |
| `services/worker-engine/src/cognition/execution-cognition.service.ts` | 动作菜单 12 (setup_project) + 未绑定指引重写 + M5.2 模板替换 |
| `services/worker-engine/src/job-profile/job-profile.service.ts` | ExecutorAction + pm/ceo/default 白名单 + PM 立项铁律 |
| `services/person/src/job-profile/job-profile.service.ts` | 同步 ExecutorAction + 白名单 |
| `services/worker-engine/src/storage/{store.interface,file.store,prisma.store}.ts` | updateTodo 支持 projectId/requirementId/codeRepoId/dueAt; updateChat/updateChatSession 支持 projectId |
| `apps/web/src/components/dashboard/CompanyDashboardTab.vue` | 重试按钮扩展到 deferred + SYSTEM_RETRY 标签 |

无 Prisma schema 变更；file / prisma 两种存储模式均兼容。

---

## 五、后续可做（本次未动）

- 聊天大脑（thinkForChat）动作词表仍只有 todo/relay/done —— 立项统一由执行循环完成，聊天侧暂不重复建设
- Requirement 状态流转自动化（delegate → developing、PR merge → reviewing、验收 → done）
- deferred 任务由委派方 AI 自动感知并决策重派/换人（当前靠通知 + 用户一键重排）
- 死锁检测（A 等 B 等 A 环）仍推迟（M5 遗留）
