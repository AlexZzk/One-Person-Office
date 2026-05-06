# M1：DELEGATION 强语义委派 + 委派树（设计 + 实施）

> 版本：v1.0
> 日期：2026-04-29
> 状态：✅ 已实施（commit `585eec1`）
> 前置：[m0-design.md](./m0-design.md)、[collaboration-model.md](./collaboration-model.md)

---

## 一、目标

把"AI 之间互发消息"升级为"AI 之间真正委派任务"，建立**可观察、可回流、可阻塞冒泡**的委派树。

具体场景（来自路线图验收标准）：

- CEO 给 PM 派一句话任务
- PM 把任务拆成 3 个子任务，分别派给 3 个 Dev
- 3 个 Dev 各自完成后，PM **自动**收到通知并恢复执行（汇总 / 下一步）
- 任意 Dev 缺技能/缺人 → blocked 状态沿委派链冒泡到 CEO，CEO 看到具体阻塞原因后补缺

---

## 二、设计决策

### 2.1 为什么不直接复用现有的 `send_message`

`send_message` 的语义是"通知 / 报告"，发完就完，发送方继续往下走。但委派的语义是"我需要你帮我做完这件事，我等你结果"——**发送方应当暂停**，并且**接收方完成后应当反向触发发送方继续**。

直接用 `send_message` 模拟会导致：
- 父任务无法标记"我在等"——IdleLoop 会以为它已 done
- 子任务完成时父任务无回流路径

所以必须有一个独立的 `delegate` action 来表达强语义。

### 2.2 为什么不复用 `ask_colleague`

`ask_colleague` 是"问问题等回复"——面向对话。本质是把回复内容注入 LLM 上下文继续思考。

`delegate` 是"派任务等结果"——面向任务执行。子任务有自己独立的执行循环，完成的是工作产出而非一句回答。

两者在数据模型上完全不同：
- `ask_colleague` → todo.status = `waiting_reply` + `waitingChatId`
- `delegate` → todo.status = `waiting_for_subtasks` + `waitingForTodoIds[]`

### 2.3 阻塞冒泡为什么要"每层手动决定"

设计两条路线：

| 方案 | 说明 |
|------|------|
| (a) 自动冒泡 | 子 todo 一 block，自动设父 todo 也 block，一路到 CEO |
| (b) 每层手动 | 子 todo block → 通知父 → 父 AI 自决能否补 → 补不了再 block |

**选 (b)**。原因：父 AI 可能有未尝试的解法（拆得更细 / 换工具 / 自己上手），自动冒泡会跳过这些机会。这也对应你愿景里"AI 真正负责"——每层都要自己做判断。

### 2.4 子任务完成回流：被动 vs 主动

子 todo done 时，父 `waitingForTodoIds` 自动减一。两种触发父继续执行的方式：

- **被动**：等下一轮 IdleLoop tick（最多 30s 延迟）
- **主动**：handleComplete 内主动调 `tryDispatchNext(委派方)`

实施了**主动**模式：用户体验更连贯（CEO 不会看到 30 秒"无人理我"的窗口）。`tryDispatchNext` 已经做了 status 校验（only if person idle），不会与 IdleLoop 竞争。

### 2.5 委派透明性

每次 `delegate` 自动在原 chat 内插一条 RESULT_REPORT 消息：

> 已把任务「实现登录前端表单」派给 @Dev-A 处理。等他完成后我再继续主任务。

这让 CEO 在群聊里可以**看到整棵委派树**而不必专门去查数据库。intent 用 RESULT_REPORT 不触发对方 AI 自动回复（避免回路），对方靠 IdleLoop 拾起新 todo 即可。

---

## 三、Schema 增量

```prisma
model TodoItem {
  // 原有字段...

  // M1: 委派树关联
  parentTodoId        String?  // 父任务 ID（顶层为 null）
  delegatedByPersonId String?  // 派给我的人 ID（=parent.personId）
  waitingForTodoIds   String   @default("[]")  // JSON array of TodoItem.id
  blockedReason       String?  // NEED_PERSON / NEED_TOOL / NEED_INFO / OTHER
  blockedDetail       String?  // 自由文本说明

  // status 联合扩展: 加 'waiting_for_subtasks' / 'blocked'

  @@index([parentTodoId])
  @@index([delegatedByPersonId])
}
```

`waitingForTodoIds` 用 JSON string 而非 String[]，是为了兼容 SQLite/PostgreSQL 双数据库。

---

## 四、Worker Action 扩展

```typescript
export interface WorkerAction {
  action: 'complete' | 'send_message' | 'ask_colleague' | 'use_tool'
        | 'create_subtodo' | 'delegate' | 'block' | 'defer'

  // delegate 专属
  assignToPersonName?: string  // 同公司同事姓名

  // block 专属
  blockedReason?: 'NEED_PERSON' | 'NEED_TOOL' | 'NEED_INFO' | 'OTHER'
  blockedDetail?: string

  // 其余字段...
}
```

终止动作集合（执行循环退出条件）从 `complete / defer / create_subtodo` 扩展到包含 `delegate / block`。

---

## 五、handleDelegate 流程

```
1. 验证 action.assignToPersonName 在同公司可通信（canCommunicate）
2. 验证 target ≠ self（"不能委派给自己"）
3. createTodo({
     personId: target.id,
     title, description, priority,
     status: 'pending',
     sourceType: 'DELEGATION',
     sourcePersonId: person.id,
     // 继承父 todo 的协作上下文
     chatId: todo.chatId,
     sessionId: todo.sessionId,
     projectId: todo.projectId,
     // 委派树
     parentTodoId: todo.id,
     delegatedByPersonId: person.id,
   })
4. updateTodo(todo.id, {
     status: 'waiting_for_subtasks',
     waitingForTodoIds: JSON.stringify([...currentWaiting, sub.id]),
   })
5. 在 todo.chatId 内发 RESULT_REPORT 通报委派
6. return — 退出执行循环
```

---

## 六、handleComplete 的回流逻辑

```
1. updateTodo(todo.id, { status: 'done', completedAt: now })
2. notifyCompletion(person, todo, result)  // 在原 chat 通知委派者
3. if (todo.parentTodoId) → unblockParentIfReady(parentTodoId, todo.id)
```

`unblockParentIfReady`：

```
1. parent = findTodoById(parentTodoId)
2. remaining = parent.waitingForTodoIds 中移除 doneSubId
3. if remaining.length > 0:
     更新 parent.waitingForTodoIds = remaining  // 还在等其他子任务
     return
4. else:  // 所有子任务完成
     if parent.status === 'waiting_for_subtasks':
       updateTodo(parent.id, { status: 'pending', waitingForTodoIds: '[]' })
       parentPerson = findPerson(parent.personId)
       tryDispatchNext(parentPerson)  // 主动触发,不等 30s tick
     else:
       updateTodo(parent.id, { waitingForTodoIds: '[]' })  // 父已 done/cancelled,只清空列表
```

---

## 七、handleBlock 流程

```
1. updateTodo(todo.id, {
     status: 'blocked',
     blockedReason,
     blockedDetail,
   })
2. markIdle(person.id)  // 让 person 可以接其他任务
3. 通知 todo.delegatedByPersonId（回退到 sourcePersonId）:
   在 todo.chatId 内发 RESULT_REPORT:
   "@upstream，任务「X」当前阻塞了。
    原因(NEED_PERSON): ...
    请决定:补充资源/同事后让我重试,或将此情况进一步上报。"
4. return — 退出执行循环

冒泡: 上游 AI 在下一轮被 IdleLoop 拾起时,看到 blocked 子任务的通知,
      自决"我能不能补这个缺"。补不了 → 自己也调 block，继续向上一层。
      最终冒泡到 CEO,CEO 在 UI 看到 blocked + reason + detail。
```

---

## 八、Prompt 增量

新加"可委派同事清单"区块（注入自 `loadColleagues`）：

```
--- Colleagues you can delegate to (same company) ---
  • Bob — 后端工程师 [AI]
  • Carol — 前端工程师 [AI]
Use the exact name above for "assignToPersonName" in delegate.
If none of them fits the role you need → use block with reason=NEED_PERSON.
```

动作菜单从 6 个扩到 8 个，明确区分四种"做不下去"的处理：

| 情况 | 用 | 含义 |
|------|----|----|
| 拆给自己继续 | `create_subtodo` | 大任务太宽，拆成小步 |
| 派给具体同事 | `delegate` | 强语义委派，等子任务回来 |
| 公司缺资源 | `block` | 需要 CEO 补人/补工具，沿委派链冒泡 |
| 个人不行 | `defer` | 我这次干不了，让委派者重新分配 |

---

## 九、IStore 接口增量（3 服务对齐）

```typescript
// 新增
abstract findTodoById(id: string): Promise<DbTodo | null>

// createTodo 签名扩展
{
  // ...现有字段
  parentTodoId?: string | null
  delegatedByPersonId?: string | null
  waitingForTodoIds?: string  // JSON array string, defaults to "[]"
  blockedReason?: string | null
  blockedDetail?: string | null
}

// updateTodo 签名扩展
{
  // ...现有字段
  waitingForTodoIds?: string
  blockedReason?: string | null
  blockedDetail?: string | null
}
```

3 个服务（person / worker-engine / company）的 PrismaStore + FileStore 同步实现。

---

## 十、未实现 / 推迟到 M3

- ❌ **超时检测**：派出去的任务 N 小时无响应自动告警委派方。设计上跟 ask_colleague 的超时是同一类问题（Bug-A14），M3 一并做。
- ❌ **委派关闭/取消**：委派出去后想撤回，目前没有 action。M3 可加 `cancel_delegate`。
- ❌ **死锁检测**：A 委派 B、B 又委派回 A 的环形委派目前不阻止。M3 可加循环检测。
- ❌ **可视化**：委派树 UI 在 M2 做。M1 只在数据层和 chat 通知层让委派树可观察。

---

## 十一、提交摘要

| 文件 | 变更 |
|------|------|
| `packages/data-access/prisma/schema.prisma` | TodoItem 加 5 字段 + 2 索引 + 2 状态 |
| `packages/shared/src/types/person.ts` | TodoStatus 联合扩展，新 TodoBlockedReason，TodoItem 加字段 |
| `services/{person,worker-engine,company}/src/storage/types.ts` | DbTodo 加新字段 |
| `services/{person,worker-engine,company}/src/storage/store.interface.ts` | createTodo/updateTodo 扩展 + 新增 findTodoById |
| `services/{person,worker-engine,company}/src/storage/{prisma,file}.store.ts` | 6 个实现同步 |
| `services/worker-engine/src/executor/executor.service.ts` | WorkerAction 扩展 + handleDelegate / handleBlock / unblockParentIfReady / loadColleagues |
| `services/worker-engine/src/cognition/execution-cognition.service.ts` | colleagues 字段 + 8 动作菜单 + 同事清单区块 |

总计：16 文件，+493 / −29 行。

---

## 十二、验收方法（手动）

无现成 e2e 测试。手动验证步骤：

1. 启 4 服务（person / worker-engine / company / gateway）+ 前端
2. 创建公司 + 3 个 AI Person（PM / Dev-A / Dev-B），都加入公司
3. 创建项目（绑定到一个 group chat）
4. 在 group chat 里给 PM 发 COMMAND："实现登录功能，前后端各派一人"
5. 观察日志：
   - PM 应该输出 `delegate` action 派给 Dev-A 和 Dev-B（两步）
   - PM 状态变 `waiting_for_subtasks`，TodoItem 表有两个子 todo
   - 子 todo 各自被 Dev-A / Dev-B 拾起执行
6. 当两个子 todo 都 done → PM 父 todo 自动回到 pending → IdleLoop 立即拾起继续
7. 测 block：让某个 Dev 输出 block(NEED_PERSON)，验证 PM 在 chat 里收到通知
