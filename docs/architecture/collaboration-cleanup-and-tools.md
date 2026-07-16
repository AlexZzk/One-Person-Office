# 协作流程冗余清理 + 工具三分类重构

> 版本：v1.0
> 日期：2026-07-16
> 状态：已实现
> 关联：collaboration-model.md / task-lifecycle-and-intake.md / v0.x-multi-agent-fix-plan.md

本轮是对协作流程的整体审视产物：清理 5 处历史冗余（其中 1 处是实质性 bug）、
重构工具分类模型、补 2 处流程强化、重做工具/设置两个页面。

---

## 一、协作流程冗余清理（R1–R5）

### R1 删除聊天 `relay` 动作

聊天大脑动作词表从 `todo / relay / done` 收敛为 `todo / done`。
relay 让 AI 在聊天里转发消息并触发对方回复（深度上限曾是 20），产生无任务锚点的
AI↔AI 闲聊链——正经协作全部走任务态的 send_message / ask_colleague / delegate。
聊天提示词改为：涉及其他同事的工作 → 给自己建 todo，由执行引擎去委派。
AI↔AI 自动回复链深度上限从 20 降到 8。

### R2 `create_subtodo` 改为真正的父子结构

旧语义是"创建新任务 + **把原任务直接标 done**"——任务树断裂：委派方收到虚假完成
信号；根任务这样拆分会跳过自动交付 PR。现在与 delegate 统一：父任务进
`waiting_for_subtasks`，子任务（受派人=自己）完成后经 unblockParentIfReady 唤醒父任务。
子任务继承 chatId / 项目 / 需求 / 仓 / 分支绑定。

### R3 委派一律进协作群

删除"首次委派走 1v1 直聊、第二次委派升群 + 子任务迁移"的复杂逻辑（约 100 行）。
现在统一：源头是群就用群；否则首次委派即创建 `_coord:` 协作群
（委派方 + 受派人 + 源会话中的人类主管）。协作过程始终对用户可见。

### R4 codeRepo 单轨统一（实质性 bug 修复）

审视中发现的严重断层：**PR 的 diff / merge / 交付清单按老路径 `share/{projectName}`
找仓，而 worker 的分支实际推送在 `CodeRepo.bareRepoPath`（`share/repos/{slug}`）——
两边不是同一个仓，新流程的交付 PR 无法 diff 也无法合并**。同样，项目文件 API
（UI 的"项目文件"视图）读的也是老路径的空仓。

修复：
- `WorkspacePushRequest` 增加 `codeRepoId` 列；workspace-pr 创建 PR 时写入
  （executor 自动交付与手动路径都带上）
- 新 `resolveDeliveryBareRepo`：pr.codeRepoId → 项目主仓（role='main' / kind='project'）
  → 老路径（遗留数据兜底），diff / merge / 交付清单三处统一走它
- `ensurePersonWorkspaceClone` / `derivePersonWorkspacePath`（项目维度文件 API）
  统一解析到项目主仓，与 worker 干活目录合一
- createProject 不再创建老路径死仓
- 顺带删除 person 服务里的 company 死代码目录（唯一活接口
  `GET /persons/:id/companies` 移入 PersonService）

### R5 读文件统一走 file-* 工具

执行提示词删除"用 http-request 调 /projects/:pid/files 读文件"的指引，
统一为 file-list / file-read / file-search（沙箱安全 + 省 token）。
HTTP 文件 API 保留，只服务前端 UI。

---

## 二、工具三分类（按作用域和风险划界）

### 分类定义

| 类别 | 成员 | 边界 | 授权模型 |
|------|------|------|---------|
| **workspace 工作空间** | file-read/list/search/write、workspace-pull/push/pr | 只作用于任务绑定的代码仓沙箱内 | 内置即用；JobProfile 按角色收边界 |
| **system 系统能力** | shell-runner、screen-capture、browser-automation | 触碰宿主机资源，高风险 | 全员可用但角色受限；shell 危险命令黑名单 |
| **connector 外部连接** | http-request（未来 email/calendar/web-search…） | 只访问外部世界 | 公司配凭证启用，个人可覆盖；**平台内部服务被防火墙拦截** |

三层概念明文化：
- **Action = 协作与系统原语**——凡调用平台内部 API 的能力一律做成执行动作
  （setup_project / submit_review / …）或由 executor 注入，不走工具
- **Tool = 对世界的能力**，按三类归位
- **Skill = 怎么干活的知识**，不赋予新能力

### 落地内容

1. `ToolCategory` 类型（shared）+ 11 个 manifest 的 `type` 值迁移到新三类；
   启动 seeding 会刷新存量 DB 行的分类（`refreshed tool category` 日志）
2. **http-request 平台 API 防火墙**：目标是 gateway/person/worker/company 服务地址时
   返回 `PLATFORM_API_FORBIDDEN` 并指引改用执行动作。用户自己的本地应用
   （如 AI 团队开发中的 localhost:3000 站点）不受影响
3. **workspace-pr 从 LLM 工具面摘除**：file-write 自动推分支 + 根任务完成自动开交付 PR
   之后，LLM 主动调它只会造成重复 PR。工具列表不再展示，误调返回解释；
   handler 保留供系统内部（自动交付）调用
4. **PR 评审 diff 改为注入**：executor 预取 diff（截断 24KB）直接进 prompt，
   AI 不再用 http-request 调平台 API 拉 diff（也省一次工具往返）

---

## 三、流程强化（F1 / F3）

### F1 需求状态自动流转

```
planning → developing   setup_project 登记需求时
         → reviewing    根任务完成、交付 PR 创建时 (worker-engine PATCH)
         → done         交付 PR 合并时 (company-service: pr.taskId → todo.requirementId)
```

需求列表由此成为用户视角的真实验收进度视图。

### F3 deferred/blocked 子任务的 PM 决策指引

委派历史注入中，检测到 [deferred]/[blocked] 子任务时给出决策树：
看原因 → 换更清晰的描述重派同一人 / 换角色合适的人 / block 上报缺口 /
放弃该子项并在结果中注明。禁止无视失败子任务假装主任务成功。

---

## 四、页面重设计

### 工具页（ToolsView）

- 统一 `page-header` 页头模式（与公司/员工页一致）
- 左列按三分类分组展示（组头 + 色点 + 一句话边界说明）
- 每个工具卡带授权状态徽章：内置即用 / 角色受限 / 公司配凭证 / 已禁用
- 详情"谁能用"按分类动态渲染授权模型说明
- 快速执行折叠为"开发者调试"区
- 旧分类值（storage/vcs/api/execute）前端做兜底映射，存量数据不白屏

### 设置页（SettingsView）

- 服务状态改为**真实探测四个服务**（经 gateway 代理：/health、/persons、
  /companies、/workers/health——worker-engine 为此加了 `workers/health` 别名路由）
- 删除严重过期的"路线图"区块（停留在 "E3 Worker Engine 规划中"）与
  无实际作用的"请求超时"设置、未接线的侧边栏开关
- 主题色持久化 localStorage（main.ts 启动恢复）
- 版本信息更新为当前实际状态

---

## 五、涉及文件（摘要）

| 区域 | 文件 |
|------|------|
| R1 | person: chat.service.ts / cognition.service.ts |
| R2/R3/R5 | worker-engine: executor.service.ts / execution-cognition.service.ts |
| R4 | prisma schema (+codeRepoId)、3 服务 storage types/file/prisma、company.service.ts、workspace-pr.handler.ts、workspace.dto.ts、person 服务 company 目录删除 |
| 工具 | shared/types/tool.ts、11 个 manifest、两服务 tool.service.ts（分类刷新）、http-request.handler.ts（防火墙）、executor（工具面收缩 + diff 注入） |
| F1/F3 | executor / company.service / execution-cognition |
| UI | ToolsView.vue、SettingsView.vue、main.ts、worker health.controller |

## 六、暂缓项（已确认，另行处理）

- **R6 存储层合并**：三服务各自复制的 IStore + file + prisma（~6000 行重复）
  合并到 `@claw/data-access`——单独 PR 做，避免与功能改动混淆
- **F2 验收环节策略**（交付前强制 QA/PM 验收）：涉及产品决策，待讨论
