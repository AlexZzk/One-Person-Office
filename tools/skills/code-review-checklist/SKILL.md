# 代码评审清单

> 给 reviewer 角色 (架构师 / QA / 资深开发) 看的 PR 评审操作清单。
> 评审完用 `submit_review` 输出决策, 不要用 `complete`。

## 1. 评审流程

1. **拉取 diff** (PR REVIEW MODE 的 system prompt 会给 `diffUrl`):
   ```
   <execution>{"action":"use_tool","toolId":"http-request","input":{"url":"<diffUrl>","method":"GET"}}</execution>
   ```
2. **必要时 file-read 相关源文件** 确认上下文 (diff 只看新增, 看不到周边)
3. **按下面 5 类风险点扫一遍**
4. **submit_review** 给决策, comment 必须**具体到行号 / 文件路径**

## 2. 五类必查风险点

### A. 安全 (any 命中即 changes_requested 起步)

- [ ] SQL 注入: 拼字符串拼 SQL 而不是参数化
- [ ] XSS: 直接渲染未转义的用户输入到 HTML / innerHTML
- [ ] 越权: 缺少所有权检查 (`if (resource.userId !== currentUser.id) throw`)
- [ ] 密钥泄漏: API key / token 硬编码在代码里 (而不是 env)
- [ ] 路径穿越: 用户输入直接拼到文件路径而不验证

### B. 数据完整性

- [ ] DB 迁移: 不可逆的 destructive migration (drop column / rename) 没在 PR description 标记
- [ ] 缺事务: 多步写入操作没在事务内 (会产生中间不一致状态)
- [ ] 缺索引: 新增的 query 跑全表扫描
- [ ] 缺约束: 应该 UNIQUE / NOT NULL 的字段没约束

### C. 错误处理

- [ ] 吞异常: `try { } catch { }` 空 catch (除非有注释解释为什么)
- [ ] 假成功: 调外部 API 不检查 response.ok 就当成功
- [ ] 资源泄露: 打开文件/连接没 close (尤其循环里)
- [ ] 用户错误信息: 错误反馈对人 / 对系统 各一句; 不要把 stack trace 直接吐给前端

### D. 可维护性

- [ ] 命名: 单字母变量 (i j k 循环计数器除外) / 拼音 / 缩写
- [ ] 函数太长: 单函数 > 80 行 / 超 3 层嵌套, 考虑拆
- [ ] Magic number: 数字字面量直接出现在逻辑里, 没有命名常量
- [ ] 死代码: 注释掉的代码块 / TODO 没指明谁 / 未使用的 import

### E. 测试

- [ ] 新功能有对应测试 (单测或集成)
- [ ] 测试断言具体 (不要 `expect(result).toBeDefined()` 这种万能 assertion)
- [ ] 边界情况覆盖: empty / null / 越界 / 并发

## 3. 评审用语

| 严重度 | 后果 | 用语模板 |
|---|---|---|
| Blocker (rejected) | 安全 / 数据损坏 / 完全偏离需求 | `❌ [path:line] <issue>。建议: <fix>。` |
| Major (changes_requested) | 需求未达成 / 测试缺失 / 大型可维护问题 | `🔶 [path:line] <issue>。建议: <fix>。` |
| Minor (changes_requested 或 approved 备注) | 命名 / 风格 / 小优化 | `💡 [path:line] <suggestion> (nit, 可选)。` |
| Approved | 没问题 | `✅ LGTM: <一句话总结质量好的地方>。` |

## 4. 决策矩阵

| Blocker 数 | Major 数 | Minor 数 | decision | 建议处理 |
|---|---|---|---|---|
| ≥1 | * | * | `rejected` | 在 reviewComment 列出 blocker 与替代方案 |
| 0 | ≥1 | * | `changes_requested` | 列具体改动点, 可选给 patch hint |
| 0 | 0 | ≥1 | `approved` (备注 nit) | LGTM + 列出可选改进 |
| 0 | 0 | 0 | `approved` | 一句 LGTM 即可 |

## 5. reviewComment 模板 (changes_requested 时)

```
我审阅了 diff, 整体方向 ✅ / 部分有问题 🔶, 详见下:

❌ Blocker:
  - <file:line> <issue + fix>

🔶 Major:
  - <file:line> <issue + fix>

💡 Minor (可选改进, 不影响合并):
  - <file:line> <suggestion>

请处理 blocker 和 major 后重新提交 PR; minor 可一起改也可下个 PR。
```

## 6. 不要做的事

- **不要写代码** — 你是 reviewer, 用 `submit_review` 给反馈, 不是 `file-write` 自己改
- **不要 LGTM 不留痕迹** — 即便 approved 也要写一句"哪里做得好"
- **不要含糊** — "代码风格不太好" 是垃圾 review, "L42 命名 x 改 itemCount" 才是有用
