# Tools（工具）与 Skills（技能）规范

> 版本：v0.1
> 日期：2026-03-28

---

## 一、核心区别

backer-cloud-claw 中 Tools 和 Skills 定义混乱，根本原因是把两个**本质不同**的概念放在同一层处理。ClawOffice 对此做出明确区分：

```
Tool（工具）= 员工与外部世界交互的接口
Skill（技能）= 员工内在的能力特质
```

| 维度 | Tool（工具） | Skill（技能） |
|------|------------|-------------|
| 本质 | 外部资源 | 内在能力 |
| 所属模块 | 工具模块 | 员工模块（SOUL 能力层） |
| 归属 | 公司或员工，可转让、可授权 | 属于员工 SOUL，随员工转移，不可单独转让 |
| 有无的影响 | 无工具 = 无法执行该类外部操作 | 无技能 = 执行质量低或拒绝任务 |
| 获得方式 | 公司购买/配置，授权给员工 | 员工通过工作经历和反思习得 |
| 转移时 | 归属关系重置，重新授权 | 随员工 SOUL 完整转移 |

---

## 二、关系示例

| 场景 | 涉及的 Tool | 涉及的 Skill |
|------|-----------|------------|
| 员工写代码并执行 | 代码执行器（外部工具） | 编程能力（内在技能） |
| 员工搜索资料 | Web Search API | 信息检索与归纳 |
| 员工分析数据 | 数据库查询工具 | 数据分析能力 |
| 员工撰写报告 | 文档编辑工具（可选） | 写作与表达能力 |
| 员工发送邮件 | Email API | 商务沟通能力 |

**组合逻辑**：

```
技能（Skill） × 工具（Tool） = 实际执行能力

✅ 有「编程技能」+ 有「代码执行工具」   → 能写并运行代码
⚠️  有「编程技能」但无「代码执行工具」  → 能写代码，但无法运行（输出代码让人执行）
⚠️  有「代码执行工具」但无「编程技能」  → 工具被滥用，执行质量极低
❌ 两者都没有                          → 无法完成编程类任务
```

---

## 三、Tool（工具）详细规范

### 3.1 工具分类

| 类型 | 说明 | 示例 |
|------|------|------|
| `search` | 信息检索类 | Web Search、内部知识库搜索 |
| `execute` | 代码/命令执行类 | Python Executor、Shell Runner |
| `storage` | 文件读写类 | 文件系统、对象存储读写 |
| `api` | 外部 API 调用类 | Email API、日历 API、第三方 SaaS |
| `database` | 数据库操作类 | SQL 查询、数据写入 |
| `communication` | 通信类 | 发送消息、推送通知 |
| `custom` | 自定义工具 | 用户自定义接入的工具 |

### 3.2 工具数据结构

```typescript
interface Tool {
  id: string                  // 全局唯一 ID（市场预留）
  name: string                // 工具名称
  type: ToolType              // 工具分类
  description: string         // 工具用途描述（注入 Prompt 帮助 AI 决定何时使用）
  version: string             // 版本号

  // 接入配置
  integration: {
    handler: string           // 工具处理器标识（tool-service 内部路由用）
    inputSchema: JSONSchema   // 输入参数 Schema（AI 调用时按此格式输出）
    outputSchema: JSONSchema  // 输出结果 Schema
    timeout: number           // 超时时间（ms）
    retryConfig: RetryConfig  // 重试策略
  }

  // 归属与权限
  ownership: {
    ownerId: string           // 拥有者 ID（公司 ID 或员工 ID）
    ownerType: 'company' | 'employee'
    isTransferable: boolean   // 是否可转让（市场预留）
  }

  // 授权列表：拥有工具 ≠ 可使用工具
  authorizations: Array<{
    granteeId: string         // 被授权方 ID
    granteeType: 'company' | 'employee'
    permissions: ('use' | 'manage' | 'transfer')[]
    grantedAt: Date
    expiresAt: Date | null
  }>

  metadata: {
    createdAt: Date
    updatedAt: Date
    usageCount: number
  }
}
```

### 3.3 工具调用流程

```
worker-engine 决定调用工具
      │
      │  请求：{ toolId, input }
      ▼
tool-service
  ├── 验证 worker 对该工具是否有 use 权限
  ├── 验证 input 符合 inputSchema
  ├── 执行工具（调用对应 handler）
  ├── 记录使用日志
  └── 返回结果（符合 outputSchema）
      │
      ▼
worker-engine 接收结果，继续任务
```

---

## 四、Skill（技能）详细规范

### 4.1 技能分类

| 类型 | 说明 | 示例 |
|------|------|------|
| `technical` | 技术类技能 | 编程、数据分析、系统设计 |
| `domain` | 领域知识类 | 财务分析、法律知识、医疗知识 |
| `communication` | 沟通类 | 商务写作、客户服务、谈判 |
| `management` | 管理类 | 项目管理、任务分解、团队协调 |
| `creative` | 创意类 | 内容创作、设计思维、头脑风暴 |

### 4.2 技能数据结构

```typescript
interface Skill {
  name: string
  type: SkillType
  proficiency: number         // 0-100
  description: string         // 技能描述，影响 Prompt 中的能力声明
  acquiredAt: Date
  lastUpdatedAt: Date

  // 熟练度历史（用于展示成长曲线）
  proficiencyHistory: Array<{
    value: number
    changedAt: Date
    reason: string            // 来自哪次反思
  }>
}
```

### 4.3 技能熟练度的作用

**在任务分配中**：
```
公司模块分配任务时，会查询候选员工的相关技能熟练度
→ 熟练度高的员工优先分配（可配置策略）
```

**在 Prompt 构建中**：
```
// 熟练度 >= 80
"你在数据分析方面有深厚的专业积累，能够处理复杂的数据集。"

// 熟练度 40-79
"你具备基本的数据分析能力，可以完成常规的分析任务。"

// 熟练度 < 40
"你对数据分析有初步了解，遇到复杂问题时建议寻求协助。"
```

**在自我评估中**：
员工接到任务时，会根据技能熟练度评估自己能否完成，并决定是否需要委派或协作。

---

## 五、工具与技能的生命周期对比

### Tool 生命周期

```
创建（注册工具）
  → 归属分配（公司或员工）
  → 授权（允许哪些员工使用）
  → 使用（worker-engine 调用）
  → 归属转移（员工出售时归属重置）
  → 停用/删除
```

### Skill 生命周期

```
初始化（员工创建时设定初始技能）
  → 随任务执行积累经验
  → 反思后更新熟练度
  → 随员工转移（完整保留）
  → 不可单独删除（是 SOUL 的一部分）
```

---

## 六、常见困惑解答

**Q：「调用 GPT-4」是 Tool 还是 Skill？**

A：都不是。调用 AI 模型是通过 brain_config 配置的，是员工「思考」的方式，不属于工具模块也不属于技能。

**Q：员工的「Python 技能」和「代码执行工具」有什么区别？**

A：「Python 技能」决定员工能写出多好的 Python 代码（内在质量）；「代码执行工具」决定员工能否实际运行代码（外部能力）。两个独立维度。

**Q：工具可以设置为「所有员工都能用」吗？**

A：可以。授权时将 `granteeId` 设为公司 ID，`granteeType` 设为 `'company'`，即表示公司内所有员工均可使用。
