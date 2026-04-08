# Person 完整结构规范

> 版本：v0.2
> 日期：2026-03-28

---

## 一、概述

Person 是 ClawOffice 的核心基础实体。它的完整结构由 **8 个独立系统**组成，每个系统职责单一、边界清晰。

**重要概念澄清**：

- **SOUL（灵魂）** 是这 8 个系统中的**一个**，专门描述「这个人是什么样的人」——性格、价值观、沟通风格。SOUL 不是所有系统的统称。
- **Cognition（认知驱动）** 决定「这个人怎么思考」——通过大模型、规则引擎，还是作为真人不需要系统介入。它是组合挂载的可选项。
- **Action（行动）** 是「这个人打算做什么」——TodoList，驱动执行引擎工作。

```
Person 完整结构
│
├── Identity（身份标识）   → 这个人「叫什么、是谁」
├── SOUL（灵魂）           → 这个人「是什么样的人」    ← 性格核心
├── Capability（能力）     → 这个人「能做什么」
├── Memory（记忆）         → 这个人「记得什么」
├── Reflection（反思）     → 这个人「如何成长」
├── Relationship（关系）   → 这个人「认识谁」
├── Action（行动）         → 这个人「打算做什么」      ← TodoList
└── Cognition（认知驱动）  → 这个人「怎么思考」        ← 组合挂载，可选
```

---

## 二、Identity（身份标识）

**定位**：Person 的外部标识信息。回答「这个人是谁」的基本事实性问题。与 SOUL 的区别在于：Identity 是**客观事实**（叫什么名字、什么职位），SOUL 是**性格特质**（是什么样的人）。

| 字段 | 类型 | 说明 |
|------|------|------|
| `name` | string | 姓名/名称 |
| `role` | string | 职能/头衔，如 "产品经理"、"后端工程师" |
| `avatarAssetId` | string? | 视觉形象资产 ID（模型模块） |

**变更规则**：仅用户主动修改才变更，系统执行不影响。

---

## 三、SOUL（灵魂）

**定位**：Person 的性格核心，定义「这个人是什么样的人」。这是让 Alice 和 Bob 在相同输入下给出不同回应的根本原因。

**SOUL 是构建 AI Prompt 中 Persona 部分的唯一数据来源**：

```
System Prompt Persona =
  SOUL.backstory          （背景故事，塑造人物来源）
  + SOUL.personality      （"你是一个严谨、好奇的人"）
  + SOUL.values           （"你重视效率和诚实"）
  + SOUL.communicationStyle（"你说话简洁直接，不废话"）
```

| 字段 | 类型 | 说明 |
|------|------|------|
| `backstory` | string? | 背景故事，塑造 SOUL 形成的来源 |
| `personality` | string[] | 性格标签，如 `["严谨", "好奇", "直率"]` |
| `values` | string[] | 核心价值观，如 `["效率优先", "诚实反馈"]` |
| `communicationStyle` | string? | 沟通风格，如 "简洁直接，不拐弯抹角" |

**变更规则**：
- 身份层字段（name/role）变更不影响 SOUL
- 仅用户主动编辑，或 Person 通过「自我更新」任务才能修改 SOUL
- Cognition 变更（换模型）完全不影响 SOUL
- Person 转移时，SOUL 完整保留

---

## 四、Capability（能力）

**定位**：Person 的内在技能集合，描述「能做什么」和「擅长程度」。

> **注意**：Skill（技能）和 Tool（工具）是完全不同的概念。
> Skill = Person 内在能力，不可单独转让。
> Tool = 外部独立资产，有归属权。
> 详见 [Tools & Skills 规范](./tools-and-skills.md)。

| 字段 | 类型 | 说明 |
|------|------|------|
| `name` | string | 技能名称，如 "数据分析"、"Python 编程" |
| `type` | SkillType | 技能分类：technical / domain / communication / management / creative |
| `proficiency` | number | 熟练度 0-100，通过 Reflection 动态更新 |
| `description` | string? | 技能描述，影响 Prompt 中的能力声明 |

**熟练度的作用**：
- 影响任务分配（公司模块选择执行 Person 时参考）
- 影响 Person 对任务难度的自我评估
- 由 Reflection 系统根据执行经验自动更新

---

## 五、Memory（记忆）

**定位**：Person 的知识和经历积累，是让 AI Person「有历史感」的关键。

**三种记忆类型**：

#### 工作记忆（Working Memory）
- 当前任务的短期上下文
- 任务结束后清空
- 存储：Redis（TTL 与任务生命周期绑定）

#### 情节记忆（Episodic Memory）✅ Phase E2 已实现
- 经历过的事件：完成的任务、参与的对话、协作的经历
- **触发时机**：用户主动关闭 Session（话题）时，LLM 自动生成摘要并向量化存储
- 长期积累，不主动清除
- 存储：PostgreSQL（结构化元信息）+ pgvector（语义向量，用于检索）
- 开关：`Person.memoryEnabled`（默认 false，需用户主动启用）
- 配置：需要 Embedding 服务，可在 Cognition 中配置个人 Embedding 覆盖系统默认

#### 知识记忆（Semantic Memory）
- 在工作中积累的领域知识
- 存储：pgvector（向量检索）

**记忆注入流程**：

```
执行任务 / 处理消息
      │
      ▼
检索情节记忆（语义相关的历史经历 Top-K）
      │
      ▼
检索知识记忆（相关领域知识 Top-K）
      │
      ▼
构建 Prompt：[SOUL] + [Capability] + [相关记忆] + [当前 TodoItem]
```

---

## 六、Reflection（反思）

**定位**：任务完成后的自我评估与成长机制。是 Capability 熟练度动态增长的驱动引擎。

**反思触发时机**：
- 每次 TodoItem 完成后
- 收到其他 Person 或用户的反馈时
- 达到特定时间周期（如每日/每周总结）

**反思产出**：
1. 质量评分（0-10）写入任务记录
2. 经验总结写入 Memory（情节记忆）
3. 技能熟练度调整写入 Capability
4. 可能生成新的 TodoItem 加入 Action（如"我需要加强 X 技能"）

**反思数据结构**：

```typescript
interface ReflectionRecord {
  id: string
  personId: string
  sourceType: 'todo_item' | 'conversation' | 'schedule'
  sourceId: string
  qualityScore: number          // 0-10，自评
  whatWentWell?: string
  improvements?: string
  experienceSummary: string     // 写入情节记忆的内容
  skillAdjustments: Array<{
    skillName: string
    delta: number               // 熟练度变化，如 +2 或 -1
    reason: string
  }>
  newTodoItems?: string[]       // 反思产生的新行动项
  createdAt: Date
}
```

---

## 七、Relationship（关系）

**定位**：Person 与其他 Person 之间的协作历史和社交关系，让 Person 真正「认识」自己的协作者。

| 字段 | 类型 | 说明 |
|------|------|------|
| `targetPersonId` | string | 对方 Person ID |
| `trustScore` | number | 信任度 0-100，基于协作历史动态更新 |
| `collaborationCount` | number | 协作次数 |
| `lastInteractionAt` | Date | 最近一次交互时间 |
| `notes` | string? | 主观印象，由 AI 在反思后自动生成 |

**信任度的作用**：
- 影响接受对方委派任务的意愿
- 影响对对方消息的响应优先级
- 在任务协商中影响让步程度

**更新时机**：每次协作成功完成后，双方关系层自动更新。

---

## 八、Action（行动）

**定位**：Person 的个人 TodoList，驱动 Worker 执行引擎的工作循环。这是「意图」的持久化形式——Person 打算做什么。

**TodoItem 来源**：

| sourceType | 来源 | 说明 |
|-----------|------|------|
| `COMMAND` | User 或外部系统 | 直接指令，优先级由发送方指定 |
| `DELEGATION` | 其他 Person | 任务委派，Person 可接受/拒绝/协商 |
| `REFLECTION` | 反思系统 | 反思后自动生成的改进行动 |
| `SCHEDULE` | 定时调度器 | 计划任务，定期触发 |
| `SELF` | Person 自主决定 | Person 在执行过程中自主产生的子任务 |

**TodoItem 数据结构**：

```typescript
interface TodoItem {
  id: string
  personId: string
  title: string
  description?: string
  priority: number              // 0-100，越高越优先
  status: 'pending' | 'in_progress' | 'done' | 'cancelled' | 'deferred'

  sourceType: TodoSourceType    // 见上方来源表
  sourceId?: string             // 来源记录 ID（消息 ID、反思 ID 等）
  sourcePersonId?: string       // 发起人（DELEGATION 时有值）

  interruptable: boolean        // 执行中能否被更高优先级任务打断
  dueAt?: Date

  createdAt: Date
  startedAt?: Date
  completedAt?: Date
}
```

**状态机与 Person.activityStatus 的联动**：

```
Person.activityStatus = idle
      │
      ▼（Worker 引擎轮询）
有 pending TodoItem？
  ├── 是 → 取最高优先级项 → status = in_progress → Person.activityStatus = busy
  └── 否 → 继续 idle（触发 idle 行为，Phase E4）

TodoItem 完成
      │
      ├── status = done
      ├── 触发 Reflection
      └── Person.activityStatus = idle（等待下一项）
```

**接受/拒绝逻辑（DELEGATION 类型）**：

Worker 引擎在将 DELEGATION 类型消息转为 TodoItem 前，会评估：
1. 是否有相关 Skill（Capability 层）
2. 当前 Action 队列是否过载
3. 与发送方的 trustScore（Relationship 层）

---

## 九、Cognition（认知驱动）

**定位**：Person「怎么思考」的驱动配置。通过**组合方式**挂载到 Person，HUMAN 类型不需要此配置。

| cognitiveType | Cognition.mode | 说明 |
|--------------|----------------|------|
| AI | LLM | 通过大语言模型驱动，需配置 provider/model/token |
| ROBOT | RULE | 通过规则引擎驱动（Phase E4+） |
| HUMAN | 无 | 真实人类，系统不介入思考过程 |

**LLM 模式的两类配置**：

| 配置项 | 归属 | 转移时处理 |
|--------|------|----------|
| `provider` + `model`（模型偏好） | Person 本身 | 随 Person 完整保留 |
| `token`（访问凭证） | 当前拥有者 | 任何转移时强制清空 |

> Cognition 变更（换模型或换 token）完全不影响 SOUL、Capability、Memory 等其他系统。

---

## 十、各系统对比一览

| 系统 | 回答的问题 | 是否随 Person 转移 | 由谁修改 |
|------|----------|-----------------|---------|
| Identity | 这个人叫什么、是谁 | ✅ 完整保留 | 用户主动修改 |
| SOUL | 这个人是什么样的人 | ✅ 完整保留 | 用户主动修改 / 自我更新任务 |
| Capability | 这个人能做什么 | ✅ 完整保留 | Reflection 系统自动更新 |
| Memory | 这个人记得什么 | ✅ 完整保留 | 执行/对话过程自动写入 |
| Reflection | 这个人如何成长 | ✅ 完整保留 | 任务完成后自动触发 |
| Relationship | 这个人认识谁 | ✅ 完整保留 | 协作完成后自动更新 |
| Action | 这个人打算做什么 | ⚠️ 进行中任务需处理 | 消息/反思/调度/自主 |
| Cognition | 这个人怎么思考 | model_preference ✅ / token ❌清空 | 用户配置 |

---

## 十一、SOUL 初始化

新 Person 创建时：

**模板初始化**：从预设模板（如「销售专员」「数据分析师」「客服代表」）创建，系统预填 Identity + SOUL + 初始 Capability。

**自定义初始化**：用户逐字段填写 Identity 和 SOUL，手动添加初始技能。Memory、Reflection、Relationship、Action 从空白开始，随工作自然积累。

**HUMAN 类型**：不需要配置 SOUL（可选填），不需要 Cognition，系统只管理 Identity、Action 和 Relationship。
