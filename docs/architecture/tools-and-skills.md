# Tools 与 Skills 系统（M2.5+ 实施版）

> 2026-05-12 重写。M2.5 完成 + 内置工具精简后的现状。

## 一、两类能力的边界

| | **Tool** | **Skill** |
|---|---|---|
| 是什么 | AI 通过 `use_tool` 调用的外部能力（执行命令、写文件、截图…） | AI 通过 `load_skill` 加载的领域指南（SKILL.md 文本） |
| 注入方式 | 一直在 Tool Index 索引中（name + 1-line），完整 schema 调用时加载 | 默认不在 prompt；AI 主动 load 后注入 SKILL.md 全文到下一步 |
| 数据形态 | Handler 类（代码）+ manifest.json（schema） | SKILL.md（Markdown）+ manifest.json（描述） |
| 例子 | shell-runner、file-write、browser-automation | code-review-checklist、react-best-practices |

**TodoList 不是 Skill 也不是 Tool**：它是 Person 的固有能力，通过 `create_subtodo` / `delegate` 等 Action 在执行循环里使用，不需要授权。

## 二、内置 Tool 清单（M2.5+ 精简版）

worker-engine + person-service 默认注册 6 个内置 Tool：

| ID | 类型 | 说明 |
|---|---|---|
| `shell-runner` | execute | 执行 shell 命令；含**危险命令黑名单**（rm -rf /、dd of=/dev、mkfs、curl\|sh、sudo、shutdown 等），命中直接拒绝并标记 `needs_approval` |
| `file-write` | edit | 写文件；强制 `_workspaceRoot` 沙箱（仅允许写入当前任务的 projectWorkspacePath） |
| `browser-automation` | execute | Playwright 控制浏览器；需要 `playwright` npm 包 + `playwright install chromium` |
| `screen-capture` | execute | 截屏 / 录屏；调 OS 自带工具（screencapture / scrot / grim / PowerShell），录屏需要 ffmpeg |
| `http-request` | execute | 通用 HTTP 客户端（也用于读取项目文件 API） |
| `workspace-pr` | execute | 提交工作副本改动 + 创建 PR（M0.4 PR 流） |

**已删除（M2.5+）**：`email` / `office` / `pdf`。这三类对当前测试流不必要，后续真的需要再以社区工具的形式加回。

## 三、Tool 加载流程

```
                          ┌─────────────────────────────────────┐
                          │  worker-engine 启动                  │
                          │  ToolRegistryService onModuleInit   │
                          │  扫描 tools/<id>/manifest.json       │
                          │  upsert 到 DB (id, schema, config…)  │
                          └─────────────────────────────────────┘
                                            │
                                            ▼
[Executor.execute(person, todo)]
   ↓ ToolService.getToolDescriptionsForPerson(personId)
   ↓   = Person 个人 grant ∪ Person 所属任一公司的 grant
   ↓   返回 "name [handler]: description" 一行索引
   ↓ 注入 system prompt 的 "Tool Index" 区块
   ↓
[LLM 思考]
   ↓ <execution>{"action":"use_tool","toolId":"shell-runner","input":{"command":"ls"}}</execution>
   ↓
[Executor.handleUseTool]
   ↓ ToolService.executeTool(toolId, { personId, input })
   ↓   解析 authConfig: Person 个人 config（非空）∨ Company config
   ↓   ToolRunner.run(tool, input, personId, authConfig)
   ↓     → handler.execute(input, config)
   ↓   shell-runner 入口先过 detectDanger() 黑名单
   ↓
[结果回到执行循环 + BehaviorLog]
   - 成功     → behaviorType='tool_succeeded'
   - 失败     → behaviorType='tool_failed'
   - 危险拦截 → behaviorType='dangerous_blocked' (code='DANGEROUS_COMMAND')
```

## 四、Skill 加载流程

详见 [`m2.5-design.md`](./m2.5-design.md) §二。摘要：

```
SkillRegistry.listForPerson(companyId)        # builtin + 公司专属合并
   → Skill Index 注入 prompt
AI 输出 load_skill{skillId}
   → SkillRegistry.load(skillId, companyId)   # 公司优先 → builtin 回退
   → SKILL.md 全文追加到 loadedSkills
   → 下一轮 prompt 末尾出现 "Loaded Skills" 区块
```

单次执行最多 load 3 个 Skill；同名重复 load 拒绝。

## 五、危险 shell 命令黑名单

实现位置：`packages/tools-runtime/src/handlers/shell-runner.handler.ts` 的 `DANGEROUS_PATTERNS`。

当前规则：

- `rm -rf /` / 系统目录递归删除（含 --no-preserve-root）
- `dd of=/dev/...`、`mkfs`、`fdisk` / `parted` / `gdisk` / `sfdisk`
- 重定向到 `/dev/sd*` / `/dev/nvme*` 等裸设备
- fork bomb (`:(){:|:&};:`)
- `curl|sh` / `wget|bash` 等远程管道执行（含 python/perl/node/ruby）
- `chmod -R 777 /` / `chown -R foo /` （递归扫根/家目录）
- 任何 `sudo` / `doas` / `su -` 提权
- `shutdown` / `halt` / `poweroff` / `reboot` / `init 0|6`
- `> /etc/passwd|shadow|sudoers|hosts|fstab|crontab`

命中后 handler 返回：

```json
{
  "success": false,
  "code": "DANGEROUS_COMMAND",
  "needsApproval": true,
  "error": "Refused to execute dangerous command: <reason>..."
}
```

Executor 识别 `code='DANGEROUS_COMMAND'` 写 `dangerous_blocked` BehaviorLog（仪表盘"近期事件"会以警告色高亮）。

**后续 milestone**：引入 `ShellAuthorizationRequest` 表 + Web UI 审批面板，让 CEO 可一次性放行某条危险命令。当前只做拦截，不做审批工作流。

## 六、`screen-capture` 平台依赖检测

| 平台 | screenshot | record |
|---|---|---|
| macOS | `screencapture`（系统自带） | `ffmpeg -f avfoundation` |
| Linux | `grim` / `scrot` / `gnome-screenshot` / `maim` / `import`（依次探测） | `ffmpeg -f x11grab -i $DISPLAY` |
| Windows | PowerShell + `System.Windows.Forms`（系统自带） | `ffmpeg -f gdigrab` |

检测不到对应二进制时返回：

```json
{ "success": false, "code": "NOT_AVAILABLE", "error": "Install: linux→scrot/grim/...; macOS→screencapture; windows→powershell." }
```

不假装成功 — AI 收到失败会按 prompt 指引去 `defer` 或建议 CEO 装依赖。

## 七、新加 Tool 的步骤

1. 写 Handler：`packages/tools-runtime/src/handlers/<name>.handler.ts`（或 worker-engine 专属 handlers）
2. 在 `packages/tools-runtime/src/index.ts` `export`
3. 在 worker-engine 与 person-service 的 `tool.module.ts` providers + `tool-registry.service.ts` constructor 注入 + `onModuleInit` register
4. 写 manifest：`tools/<id>/manifest.json`（id/name/description/inputSchema/outputSchema/configSchema）
5. `pnpm --filter @claw/tools-runtime build`（如果改了 runtime 包）

ToolRegistryService onModuleInit 会自动扫描 `tools/` 目录把 manifest upsert 到 DB；新工具下一次重启就出现在授权页面。

## 八、新加 Skill 的步骤

1. 创建目录 `tools/skills/<id>/`
2. 写 `manifest.json`（id/name/description/trigger/tags）
3. 写 `SKILL.md`
4. 重启 worker-engine（SkillRegistry.onModuleInit 重新发现）
5. 任意 AI Person 在公司里都能在 Skill Index 看到它

社区 Skill：在 `tools/skills/` 下 `git submodule add` 即可，无需改代码。
