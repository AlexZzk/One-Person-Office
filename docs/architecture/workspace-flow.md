# Workspace 协作流设计（Person -> Company Shared）

> 目标：让 Person 在个人工作空间完成项目后，可以**可追溯、可审核、可回滚**地推送到公司共享空间。

## 1. 核心对象

### 1.1 工作空间模型

- **Company Shared Workspace（公司共享空间）**
  - 统一事实源（Source of Truth），类似 Git 的主仓库。
  - 示例：`/workspace/{companyId}/shared`。
- **Person Workspace（个人工作空间）**
  - 每个成员在每个公司都有独立目录。
  - 示例：`/workspace/{companyId}/members/{personId}`。
- **Task Branch（任务分支）**
  - Person 在个人空间内按任务创建分支，避免多人互相覆盖。
  - 命名建议：`task/{taskId}-{short-desc}`。

### 1.2 变更对象

- **Workspace Snapshot**：一次工作区快照（可回溯版本点）。
- **ChangeSet**：Person 从上游基线到当前分支的改动集合。
- **Push Request（PR）**：将 ChangeSet 推送到共享空间的审查单。
- **Review Decision**：`approved` / `changes_requested` / `rejected`。

## 2. 推荐流程（MVP）

1. **Clone / Sync**
   - Person 从 `shared/main` 同步到个人空间。
   - 记录 `baseSnapshotId`（本次开发的共同基线）。
2. **Create Task Branch**
   - 在个人空间创建任务分支并绑定 `taskId`。
3. **Develop & Local Commit**
   - 每次阶段性修改都写入本地 commit（含变更摘要、文件列表、关联任务）。
4. **Pre-push Check**
   - 运行标准检查：格式化、单测、构建、敏感信息扫描。
5. **Create Push Request**
   - 生成变更对比（diff）+ 风险说明 + 测试结果。
6. **Review / Auto-check**
   - 审核人或规则引擎审查。
   - 未通过则回到个人分支继续修改。
7. **Merge to Shared**
   - 通过后执行合并，生成新的 `sharedSnapshotId`。
8. **Broadcast & Rebase**
   - 通知其他 Person 拉取最新共享快照，降低后续冲突。

## 3. 关键规则（建议强制）

- **禁止直接写 shared/main**：所有写入必须走 Push Request。
- **推送最小粒度**：一个 Push Request 对应一个任务目标，避免超大 diff。
- **必须关联任务单**：每次推送绑定 `taskId`，便于问责和追踪。
- **冲突显式处理**：冲突必须在个人空间解决后再提交审核。
- **审查留痕**：保留审查意见、讨论记录、审批时间和审批人。
- **可回滚**：共享空间每次合并都可按 snapshot 回退。

## 4. API 设计建议

### 4.1 Workspace 同步

- `POST /companies/:id/workspace/sync`
  - 入参：`personId`, `fromRef=shared/main`。
  - 出参：`workspaceSnapshotId`, `baseSnapshotId`。

### 4.2 本地提交

- `POST /companies/:id/workspace/commits`
  - 入参：`personId`, `branch`, `message`, `changedFiles[]`, `taskId`。

### 4.3 发起推送

- `POST /companies/:id/workspace/push-requests`
  - 入参：`personId`, `sourceBranch`, `targetRef=shared/main`, `taskId`, `summary`。
  - 出参：`pushRequestId`, `diffStat`, `checks`。

### 4.4 审核与合并

- `POST /companies/:id/workspace/push-requests/:prId/reviews`
- `POST /companies/:id/workspace/push-requests/:prId/merge`

## 5. 数据模型建议

```text
workspace_snapshots
- id, company_id, ref_name, parent_snapshot_id, manifest_hash, created_by, created_at

workspace_commits
- id, company_id, person_id, branch, base_snapshot_id, message, diff_summary, created_at

workspace_push_requests
- id, company_id, person_id, task_id, source_branch, target_ref, status, risk_level,
  check_report, created_at, merged_at

workspace_reviews
- id, push_request_id, reviewer_person_id, decision, comment, created_at
```

## 6. 审核策略建议（先简单后增强）

- **MVP（规则审核）**
  - 必须通过 build/test；禁止修改受保护目录；禁止泄露密钥。
- **Phase 2（语义审核）**
  - 引入 AI Reviewer：总结风险、识别潜在破坏性变更、给出回归测试建议。
- **Phase 3（策略引擎）**
  - 根据目录/模块设置 CODEOWNERS 风格审批矩阵。

## 7. 落地顺序（推荐）

1. 先做 **Push Request 状态机 + diff 持久化 + 审核留痕**。
2. 再做 **自动检查管线（build/test/secret scan）**。
3. 最后补 **冲突辅助、自动回滚、AI 审核**。

## 8. 你这个场景的具体建议

针对“A 和 B 都说做完，但文件找不到”的问题，最低可行防线是：

1. 每个任务必须创建任务分支；
2. 每天至少一次本地 commit（强制写 changedFiles）；
3. 只允许通过 Push Request 合入共享空间；
4. 合并后自动生成交付物清单（文件路径 + checksum + 责任人 + 时间）。

这样即使项目失败，也能回答：
- 谁在什么时候改过哪些文件；
- 哪次审核放行了这些改动；
- 当前共享空间来自哪次合并。
