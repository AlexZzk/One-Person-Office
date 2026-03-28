# Tools（工具）与 Skills（技能）规范

> 版本：v0.2
> 日期：2026-03-28

---

## 一、核心区别

backer-cloud-claw 中 Tools 和 Skills 定义混乱，根本原因是把两个**本质不同**的概念放在同一层处理。ClawOffice 对此做出明确区分：

```
Tool（工具）= 独立的外部能力资产，有拥有者，可直接调用
Skill（技能）= Person 内在的能力特质，属于 Capability 层
```

| 维度 | Tool（工具） | Skill（技能） |
|------|------------|-------------|
| 本质 | 独立资产，外部能力接口 | 内在能力，Person Capability 层的组成部分 |
| 所属模块 | 工具模块（独立中心） | 人员模块（Capability 层） |
| 拥有者 | 有且只有一个（公司或 Person） | 无独立拥有者，属于 Person 整体 |
| 使用权 | 与拥有权分离，需显式授权 | Person 天然拥有自己的技能 |
| 有无的影响 | 无工具 = 无法执行该类外部操作 | 无技能 = 执行质量低或拒绝任务 |
| 独立使用 | 可直接调用，无需 Person 或 Company | 不可脱离 Person 独立使用 |
| 转移时 | 按归属规则处理（见下方） | 随 Person 完整转移，不可单独转让 |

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

### 3.2 工具归属与转移规则

工具有且只有**一个拥有者**，拥有者类型为公司或 Worker，两者的转移规则完全不同：

#### 公司拥有的工具

```
公司拥有工具
  ├── Worker 可被授权「使用」，但不拥有
  ├── Worker 出售时：Worker 失去使用权，工具留在公司
  └── 公司出售工具时：
        创建副本（新独立工具资产）→ 副本归属买方
        原工具不变，仍属于卖方公司
        副本记录 source_tool_id（溯源）
```

#### Worker 拥有的工具

```
Worker 拥有工具
  ├── Worker 天然有使用权
  ├── Worker 可授权所在公司或其他 Worker 使用
  └── Worker 出售时：工具随 Worker 一起转移给新拥有者
        新拥有者自动成为工具的拥有者
        原公司若有使用权，使用权自动失效（需重新授权）
```

#### 归属规则总结

| 场景 | 工具归属公司 | 工具归属 Worker |
|------|------------|----------------|
| Worker 正常使用 | 需公司授权 | 天然可用 |
| Worker 被出售 | 工具留在公司，Worker 失去使用权 | 工具随 Worker 转移 |
| 工具出售 | 买方得到副本，原件不变 | 同左 |
| 公司解散 | 工具归公司拥有者 | 工具不受影响 |

### 3.3 工具数据结构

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

  // 归属（有且只有一个拥有者）
  ownership: {
    ownerId: string           // 拥有者 ID（公司 ID 或 Worker ID）
    ownerType: 'company' | 'worker'
    sourceTool Id?: string    // 若为副本，记录源工具 ID（市场溯源）
    isTransferable: boolean   // 是否允许出售副本（市场预留）
  }

  // 使用授权列表（与归属权完全独立）
  authorizations: Array<{
    granteeId: string         // 被授权方 ID
    granteeType: 'company' | 'worker'
    permissions: ('use' | 'manage')[]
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

### 3.4 工具直接调用（无需 Worker 或 Company）

工具是独立资产，可以不经过 Worker 直接调用：

```
POST /tools/:id/execute
  Body: { input: {...} }
  Auth: 调用方需有该工具的 use 权限

→ tool-service 验证权限 → 执行 handler → 返回结果
```

这使得工具可以作为轻量的"函数即服务"独立使用，例如直接运行一个 shell 脚本工具，无需启动 Worker 引擎。

### 3.5 工具调用流程（通过 Worker）

```
worker-engine 决定调用工具
      │
      │  请求：{ toolId, input, workerId, companyId? }
      ▼
tool-service
  ├── 解析使用权：Worker 自有工具 OR 公司授权给该 Worker 的工具
  ├── 验证 input 符合 inputSchema
  ├── 执行工具（调用对应 handler）
  ├── 记录使用日志（工具 + Worker + 任务关联）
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
创建（注册工具，指定拥有者）
  → 授权（允许哪些 Worker / Company 使用）
  → 使用（worker-engine 调用 OR 直接 API 调用）
  → 归属转移：
      - Worker 被出售 + 工具属于该 Worker → 工具随 Worker 转移
      - Worker 被出售 + 工具属于公司 → 工具留在公司，Worker 失去使用权
      - 出售工具副本 → 创建新资产，原件不变
  → 停用/删除
```

### Skill 生命周期

```
初始化（Person 创建时设定初始技能）
  → 随任务执行积累经验
  → Reflection 系统触发后更新熟练度
  → 随 Person 完整转移（Person 出售时）
  → 不可单独删除（是 Person Capability 层的一部分）
```

---

## 六、常见困惑解答

**Q：「调用 GPT-4」是 Tool 还是 Skill？**

A：都不是。调用 AI 模型是通过 brain_config 配置的，是员工「思考」的方式，不属于工具模块也不属于技能。

**Q：员工的「Python 技能」和「代码执行工具」有什么区别？**

A：「Python 技能」决定员工能写出多好的 Python 代码（内在质量）；「代码执行工具」决定员工能否实际运行代码（外部能力）。两个独立维度。

**Q：工具可以设置为「公司内所有员工都能用」吗？**

A：可以。工具拥有者（公司）可以授权整个公司，此时公司内所有关联的 Worker 均获得使用权，无需逐个授权。

**Q：Worker 出售了，它名下的工具怎么处理？**

A：工具随 Worker 一起转移给新拥有者。如果原公司也希望继续使用该工具，需要向新拥有者购买副本或重新申请授权。

**Q：公司解散了，公司名下的工具归谁？**

A：归公司的拥有者（创建该公司的用户），工具的 `ownerType` 从 `company` 变为 `user`（个人），后续可再授权给新公司或 Worker 使用。
