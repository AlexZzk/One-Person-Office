# 员工 SOUL 设计规范

> 版本：v0.1
> 日期：2026-03-28

---

## 一、概述

SOUL（灵魂）是 AI 员工的完整内在世界，是员工区别于其他员工的核心所在。

**三个核心原则**：
1. **与 AI 模型解耦**：SOUL 完整存储在数据模块，换模型不丢失任何内容
2. **随员工转移**：员工出售/转移时，SOUL 完整迁移（credential 除外）
3. **持续成长**：通过反思机制，SOUL 随工作经历不断演化

---

## 二、SOUL 五层结构

```
┌──────────────────────────────────────────────┐
│                 Employee SOUL                 │
│                                              │
│  ┌──────────────────────────────────────┐   │
│  │  Layer 1：身份层 Identity（静态核心）  │   │
│  │  定义员工是「谁」                      │   │
│  └──────────────────────────────────────┘   │
│  ┌──────────────────────────────────────┐   │
│  │  Layer 2：能力层 Capability（可成长）  │   │
│  │  定义员工「能做什么」                  │   │
│  └──────────────────────────────────────┘   │
│  ┌──────────────────────────────────────┐   │
│  │  Layer 3：记忆层 Memory（持续积累）   │   │
│  │  定义员工「知道什么」「经历过什么」    │   │
│  └──────────────────────────────────────┘   │
│  ┌──────────────────────────────────────┐   │
│  │  Layer 4：反思层 Reflection（自我成长）│   │
│  │  定义员工「如何进步」                  │   │
│  └──────────────────────────────────────┘   │
│  ┌──────────────────────────────────────┐   │
│  │  Layer 5：关系层 Relationship（社交） │   │
│  │  定义员工「与谁协作」                  │   │
│  └──────────────────────────────────────┘   │
└──────────────────────────────────────────────┘
```

---

## 三、各层详细设计

### 3.1 身份层 Identity

**定位**：员工的静态核心，创建后基本不变（除非用户主动修改）。

**包含内容**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `name` | string | 员工姓名 |
| `avatar` | string | 视觉模型资产 ID |
| `backstory` | string | 背景故事（影响 AI 的 Persona） |
| `personality` | string[] | 性格特质标签，如 `["严谨", "好奇", "直率"]` |
| `values` | string[] | 核心价值观，如 `["效率优先", "诚实反馈"]` |
| `communicationStyle` | string | 沟通风格描述，影响输出表达方式 |
| `role` | string | 职位/角色，如 `"数据分析师"` |

**在 AI 调用中的作用**：构成 System Prompt 的 Persona 部分，让每个员工的输出都有独特的"风格"。

---

### 3.2 能力层 Capability

**定位**：员工的内在技能集合，记录「擅长什么」和「擅长程度」。

> **注意**：Skill（技能）和 Tool（工具）是不同概念。技能是内在能力，工具是外部资源。详见 [Tools & Skills 规范](./tools-and-skills.md)。

**技能结构**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `name` | string | 技能名称，如 `"数据分析"` |
| `proficiency` | number | 熟练度 0-100，通过反思动态更新 |
| `description` | string | 技能描述，影响 Prompt 中的能力声明 |
| `acquiredAt` | Date | 习得时间 |
| `lastUpdatedAt` | Date | 最近一次熟练度更新时间 |

**熟练度的作用**：
- 影响任务分配（公司模块在选择执行员工时参考熟练度）
- 影响员工对任务的自我评估（「我对这个任务有 80% 把握」）
- 影响反思后的自我提升幅度

---

### 3.3 记忆层 Memory

**定位**：员工的知识和经历积累，是让 AI 员工「有历史」的关键。

**三种记忆类型**：

#### 工作记忆（Working Memory）
- 当前任务的短期上下文
- 任务结束后清空
- 存储位置：Redis（TTL 与任务生命周期绑定）

#### 情节记忆（Episodic Memory）
- 经历过的事件：完成的任务、参与的对话、协作的经历
- 长期积累，不主动清除
- 存储位置：PostgreSQL（结构化元信息）+ pgvector（语义向量，用于检索）
- 检索方式：执行任务时，根据当前任务语义相似度检索相关历史情节

#### 知识记忆（Semantic Memory）
- 员工在工作中积累的领域知识
- 可由员工主动学习（读取文档、完成学习任务）获得
- 存储位置：pgvector（向量检索为主）

**记忆注入流程**：

```
任务开始
  │
  ▼
工作记忆初始化（当前任务上下文）
  │
  ▼
检索情节记忆（相关历史经历 Top-K）
  │
  ▼
检索知识记忆（相关领域知识 Top-K）
  │
  ▼
构建 Prompt：[身份] + [能力声明] + [相关记忆] + [当前任务]
  │
  ▼
调用 AI 模型
```

---

### 3.4 反思层 Reflection

**定位**：任务完成后的自我评估与成长机制。反思深度由模型能力决定，系统不加限制。

**反思触发时机**：
- 每次任务执行完成后
- 收到其他员工/用户的反馈时
- 达到一定时间周期时（如每周总结）

**反思流程**：

```
任务执行完成
      │
      ▼
[反思 Prompt]
给定：任务目标 + 执行过程 + 执行结果
问题：
  1. 这次任务完成质量如何（0-10）？
  2. 哪些地方做得好？
  3. 哪些地方可以改进？
  4. 涉及到哪些技能？对应技能熟练度应如何调整？
  5. 有什么值得记住的经验？
      │
      ▼
解析反思结果
  ├── 质量评分 → 写入任务记录
  ├── 经验总结 → 写入情节记忆
  └── 技能调整 → 更新能力层熟练度
```

**反思结果数据结构**：

```typescript
interface ReflectionRecord {
  taskId: string
  timestamp: Date
  qualityScore: number        // 0-10，自评
  whatWentWell: string        // 做得好的地方
  improvements: string        // 可改进的地方
  experienceSummary: string   // 写入情节记忆的内容
  skillAdjustments: Array<{
    skillName: string
    delta: number             // 熟练度变化，如 +2 或 -1
    reason: string
  }>
}
```

---

### 3.5 关系层 Relationship

**定位**：员工与其他员工之间的协作历史和社交关系，让员工"认识"自己的同事。

**关系结构**：

| 字段 | 类型 | 说明 |
|------|------|------|
| `targetEmployeeId` | string | 对方员工 ID |
| `trustScore` | number | 信任度 0-100，基于协作历史动态更新 |
| `collaborationCount` | number | 协作次数 |
| `lastInteractionAt` | Date | 最近一次交互时间 |
| `notes` | string | 员工对对方的主观印象（由 AI 自动生成） |

**信任度的作用**：
- 影响员工向对方委派任务的意愿
- 影响员工对对方消息的响应优先级
- 在通信协商中影响让步程度

---

## 四、SOUL 完整数据结构

```typescript
interface EmployeeSOUL {
  // === 身份层 ===
  identity: {
    name: string
    avatarAssetId: string
    backstory: string
    personality: string[]
    values: string[]
    communicationStyle: string
    role: string
  }

  // === 能力层 ===
  capabilities: {
    skills: Array<{
      name: string
      proficiency: number         // 0-100
      description: string
      acquiredAt: Date
      lastUpdatedAt: Date
    }>
  }

  // === 记忆层 ===
  memory: {
    // 工作记忆存 Redis，此处只存引用 key
    workingMemoryKey: string | null
    // 情节记忆和知识记忆存 pgvector，此处存命名空间前缀
    episodicMemoryNamespace: string
    semanticMemoryNamespace: string
  }

  // === 反思层 ===
  reflection: {
    totalTasksCompleted: number
    averageQualityScore: number
    recentReflections: ReflectionRecord[]   // 保留最近 N 条
    reflectionEnabled: boolean              // 可关闭以节省 Token
  }

  // === 关系层 ===
  relationships: Array<{
    targetEmployeeId: string
    trustScore: number
    collaborationCount: number
    lastInteractionAt: Date
    notes: string
  }>
}
```

---

## 五、SOUL 与 brain_config 的区别

SOUL 和 brain_config 是员工数据中两个不同维度的内容：

| | SOUL | brain_config |
|--|------|-------------|
| 描述 | 员工是谁、能做什么、知道什么 | 用哪个 AI 模型来「驱动」员工 |
| 归属 | 员工本身 | model_preference 归员工；credential 归当前拥有者 |
| 转移时 | 完整保留 | model_preference 保留；credential 强制清空 |
| 类比 | 一个人的人格、记忆、能力 | 一个人使用的语言/工具 |

---

## 六、SOUL 初始化

新员工创建时，SOUL 通过以下两种方式初始化：

### 方式一：模板初始化
用户从预设模板（如「销售专员」「数据分析师」「客服代表」）创建员工，系统预填身份层和能力层。

### 方式二：自定义初始化
用户通过 UI 表单逐字段填写员工的身份层，能力层技能手动添加。记忆层和反思层从空白开始，随工作积累。

---

## 七、SOUL 的不变性保证

以下情况不会修改 SOUL 的身份层：
- 员工执行任务（只修改记忆层、反思层）
- 员工转移到新公司（只清空 brain_config.credential）
- brain_config 变更（与 SOUL 完全独立）

只有用户主动在 UI 中编辑，或员工通过特定的"自我更新"任务，才能修改身份层。
