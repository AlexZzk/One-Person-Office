# 开发分支协作流程

> 模拟真实公司 GitHub Flow: 每个员工在私有 worker clone 里改文件, 通过 git push/pull
> 互相同步. 这份 SKILL 告诉你怎么用 workspace-push / workspace-pull / workspace-pr
> 三个工具协作而不踩雷。

## 1. 分支模型

仓库里有两类分支:

| 类型 | 名字 | 谁能推 | 推送方式 |
|------|------|--------|---------|
| **Protected** (受保护) | `main` / `master` / `prod` / `production` / `pre` / `staging` / `release` | 经 PR 审核合并 | **workspace-pr** (创建 Push Request 等审核) |
| **Dev** (开发) | 任何其他名字, 系统默认 `task/<slug>-<id>` | 直接推 | **workspace-push** (不走 PR, 队友可直接 pull) |

executor 会在 delegate 时为父任务生成一个 `task/<slug>-<id>` 分支名, 写入 todo.branch,
并自动注入到 workspace-push / workspace-pull 的 `_branch` 字段. **你不需要操心分支名**, 
直接调工具就用对的分支.

**关键约束**: 同一父任务下所有子任务共享同一个 `todo.branch`. 这意味着架构师 / 前端 /
后端 都推同一个 `task/<X>` 分支, 互相 pull 就能看到对方的提交. 跨 codeRepo 时也用同名.

## 2. 标准工作流 (实施者: 前端 / 后端 / 架构师)

### 2.1 接到任务后, 第一件事 — pull 最新

```
<execution>{"action":"use_tool","toolId":"workspace-pull","input":{}}</execution>
```

不传 branch → 默认拉 `_branch` (当前任务级开发分支). 看到队友最新提交后, 你才知道
该基于什么继续干. 第一次 pull 可能拉到的是空分支 (你是第一个动手的) — OK, 那就基于
工作空间当前 HEAD 开始干.

### 2.2 file-list / file-read 了解项目结构

```
<execution>{"action":"use_tool","toolId":"file-list","input":{"recursive":true,"limit":100}}</execution>
<execution>{"action":"use_tool","toolId":"file-read","input":{"filePath":"<root>/<某关键文件>"}}</execution>
```

### 2.3 用 file-write 写你负责的部分

```
<execution>{"action":"use_tool","toolId":"file-write","input":{"filePath":"<root>/src/foo.ts","content":"..."}}</execution>
```

每次只写一个文件; 大改动分多个 file-write 步骤.

**file-write 会自动 commit + push 到任务分支** — 工具结果里会有 `[auto-push]` 标记.
成功时你不需要再手动调 workspace-push, 队友下次 workspace-pull 立刻能看到.

### 2.4 auto-push 失败时才手动 workspace-push

`[auto-push] WARNING` 出现时 (通常是和队友提交冲突), 按顺序处理:

```
<execution>{"action":"use_tool","toolId":"workspace-pull","input":{"dirtyPolicy":"stash"}}</execution>
<execution>{"action":"use_tool","toolId":"workspace-push","input":{
  "commitMessage": "feat(api): add POST /todos endpoint with jest tests"
}}</execution>
```

不传 branch → 默认推到当前任务级分支. commitMessage 必须有意义, 像写 PR title.

### 2.5 整个子任务做完 → complete

```
<execution>{"action":"complete","result":"实现了 POST/GET/PATCH/DELETE /api/todos, 写入路径 src/api/todos.ts + tests/todos.spec.ts; 推送到 task/<X>, commit sha=ab12cd34. 单测全过."}</execution>
```

complete 的 result 里**必须**写清楚:
- 写了哪些文件 (路径)
- 推送了什么 commit (sha 前 8 位)
- 测试是否通过 / 任何已知遗留

## 3. PM / 架构师 在恢复执行时 (waiting_for_subtasks → pending) 的流程

子任务完成后, 你的主任务恢复. 此时:

### 3.1 先 workspace-pull 看队友实际产出了什么

```
<execution>{"action":"use_tool","toolId":"workspace-pull","input":{}}</execution>
```

看 changedFiles + recentCommits 字段, 知道队友具体推了什么.

### 3.2 file-read 验收交付物

按子任务受派人 complete 时的 result, file-read 对应文件看是否真做了, 不要光看 commit message.

### 3.3 决定下一步

- 全部达标 → 主任务 complete, result 里列出每个子任务的产物
- 有缺漏 → 用 `send_message` 在协作群里点名要求改, 或者 `delegate` 派一个修复子任务
- 严重偏离 → `cancel_delegate` 取消老的, 重派一个 briefing 更明确的

## 4. 最终交付 (task branch → main) 是自动的

**根任务 (顶层 todo) complete 时, 系统会自动把任务分支的全部提交打包成一个交付 PR
(targetBranch=main), 进入审核流** — PM 不需要也不应该手动调 workspace-pr.
完成通知里会带 PR id, 用户在"推送请求"页审核合并.

手动 workspace-pr 只保留给特殊场景 (pre-release / prod 发布等). 向开发分支
(task/...) 调 workspace-pr 会被拒绝 (`NON_PROTECTED_TARGET`).

## 5. 常见坑

### ❌ 反例: 忽略 [auto-push] WARNING 直接 complete

file-write 的结果里如果是 `[auto-push] WARNING`, 说明你的改动**还没**同步给队友.
直接 complete 队友和用户都看不到你的工作. 先按 2.4 处理再 complete.

### ❌ 反例: 不 pull 就开始 file-write

```
file-write (auto-push 冲突失败)
```
你写的可能是已过时的版本, auto-push 内置 rebase, 和队友提交冲突时会失败.

### ✅ 正确: 先 pull 再写

```
workspace-pull → file-list / file-read → file-write (auto-push 成功)
```

### ❌ 反例: 用 workspace-pr 直接推开发分支

```
workspace-pr targetBranch="task/foo"
```
被拒绝. PR 是给 protected 分支的, 开发分支用 workspace-push.

### ❌ 反例: 自创分支名

```
workspace-push branch="my-cool-branch"
```
不必, executor 已经为当前任务注入 `_branch=task/<slug>-<id>`. 直接不传 branch 字段
就用对的. 自创会破坏"同任务共享分支"的约定, 队友找不到你的工作.

## 6. 并发协作

同一父任务下多人都推同一分支, 工作冲突的可能性存在 (但合理拆分时少见). 处理:

- `workspace-push` 默认 `rebaseBeforePush=true`, 推前自动 pull --rebase
- rebase 冲突时返回 `REBASE_CONFLICT` 错误码, 你需要:
  1. `workspace-pull dirtyPolicy="stash"` 先把改动收起来
  2. 手动用 file-read 看冲突文件, file-write 重写
  3. 再 workspace-push

## 7. 一句话总结

- **写**之前 `workspace-pull` 看队友新工作
- **写完** `workspace-push` 让队友能看见
- **交付** 到 protected 分支才用 `workspace-pr`
