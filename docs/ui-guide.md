# ClawOffice UI 使用指南

> 版本：v1.0（E1 Person 模块）
> 技术栈：Vue 3 · Vite · Element Plus · Pinia
> 服务地址：`http://localhost:3000`（dev）

---

## 目录

1. [快速启动](#1-快速启动)
2. [界面总览](#2-界面总览)
3. [仪表盘](#3-仪表盘-dashboard)
4. [Person 管理](#4-person-管理)
5. [对话系统](#5-对话系统)
6. [任务管理](#6-任务管理)
7. [Person 详情页](#7-person-详情页)
8. [系统设置](#8-系统设置)
9. [前端架构说明](#9-前端架构说明)
10. [Company 页面重构规划](#10-company-页面重构规划)

---

## 1. 快速启动

### 前提条件

- Person 服务运行中（`http://localhost:8081`）
- Node.js 18+，pnpm 8+

### 启动步骤

```bash
# 项目根目录
pnpm dev:web
```

访问 `http://localhost:3000`，自动跳转到 `/dashboard`。

### API 代理

前端所有 `/api/*` 请求由 Vite dev server 代理到 `http://localhost:8081`，无需处理跨域。

```
前端请求 GET /api/persons
         ↓ Vite proxy 转发
后端接收 GET /persons
```

---

## 2. 界面总览

### 整体布局

```
┌──────────────────────────────────────────────────────────┐
│  侧边栏（固定）         │  主内容区（滚动）               │
│  ─────────────────────  │  ──────────────────────────── │
│  🏢 ClawOffice          │  当前路由对应的页面内容          │
│                         │                                 │
│  工作台                 │                                 │
│  ● 总览                 │                                 │
│  ● Persons              │                                 │
│                         │                                 │
│  即将推出               │                                 │
│  ● 公司      [E2]       │                                 │
│  ● 虚拟办公室 [计划中]  │                                 │
│  ● 数据分析  [计划中]   │                                 │
│                         │                                 │
│  系统                   │                                 │
│  ● 设置                 │                                 │
│                         │                                 │
│  [◀ 收起]               │                                 │
└──────────────────────────────────────────────────────────┘
```

### 侧边栏操作

| 操作 | 说明 |
|------|------|
| 点击导航项 | 切换页面 |
| 点击 `◀ 收起` / `▶ 展开` | 收起/展开侧边栏（收起后图标模式） |
| 悬停收起状态的图标 | 显示 tooltip 标签 |
| 灰色项目 | E2+ 功能，当前不可用 |

---

## 3. 仪表盘（Dashboard）

路由：`/dashboard`

### 统计卡片

| 卡片 | 数据来源 |
|------|---------|
| 总人数 | 所有 Person 数量 |
| AI 人员 | cognitiveType = AI 数量 |
| 人类成员 | cognitiveType = HUMAN 数量 |
| 活跃状态 | status = ACTIVE 数量 |

数据在每次进入仪表盘时自动刷新。

### 快速指引

页面底部展示 4 步入门流程，帮助新用户了解操作路径：

1. 创建 Person（AI 或人类）
2. 配置大脑（AI 需要 LLM Provider + Token）
3. 发送消息（对话或指令）
4. 查看任务（任务列表 / 进度跟踪）

### 最近 Person

展示最新创建的 6 个 Person，点击卡片直接跳转详情页。

---

## 4. Person 管理

### 4.1 查看列表

路由：`/persons`

**筛选 Tab**

| Tab | 说明 |
|-----|------|
| 全部 | 显示所有 Person |
| AI | 仅 cognitiveType = AI |
| 人类 | 仅 cognitiveType = HUMAN |

Tab 标签实时显示对应数量。

**搜索**：输入框可按姓名或职能实时过滤（前端过滤，无需额外请求）。

---

### 4.2 创建 Person

点击页面右上角「+ 新建 Person」，打开三步向导弹窗：

#### 第一步：基础信息

| 字段 | 必填 | 说明 |
|------|------|------|
| 认知类型 | ✅ | AI / ROBOT / 人类，点击卡片选择 |
| 姓名 | ✅ | 如 `Alice`、`产品助手` |
| 职能/角色 | ✅ | 如 `产品经理`、`数据分析师` |
| 部门 | 否 | E2 公司模块使用 |

#### 第二步：SOUL 性格

| 字段 | 必填 | 说明 |
|------|------|------|
| 背景故事 | 否 | 构成 Persona 的来源叙事 |
| 性格标签 | 否 | 输入后回车添加，可删除 |
| 价值观标签 | 否 | 输入后回车添加，可删除 |
| 沟通风格 | 否 | 一句话描述，影响 AI 回复风格 |

> **提示**：SOUL 直接影响 AI 的回复风格和语气。填写越具体，AI 表现越有个性。

#### 第三步：大脑配置（仅 AI 类型）

| 字段 | 必填 | 说明 |
|------|------|------|
| LLM 提供商 | 否 | Anthropic（Claude）或 OpenAI（GPT） |
| 模型 | 否 | 如 `claude-sonnet-4-6`、`gpt-4o` |
| API Token | 否 | `sk-ant-...` 或 `sk-...`，加密存储 |

> **提示**：创建时不填 Token 也可以，后续在详情页「大脑配置」单独填写。未配置 Token 的 AI Person 无法进行对话，只能接收指令（COMMAND）。

点击「完成创建」后自动跳转到该 Person 的详情页。

---

### 4.3 Person 卡片

卡片展示：
- 头像（彩色首字母，颜色区分类型：AI=紫色，人类=蓝色）
- 姓名、职能
- 类型徽章 + 状态徽章
- 性格标签（前 3 个）
- 大脑配置状态提示
- 💬 快速对话按钮（直接跳转详情页对话 Tab）

---

### 4.4 删除 Person

在 Person 详情页右上角点击「删除」按钮，二次确认后执行。

**注意**：删除操作不可逆，关联的技能、对话、消息、任务全部级联删除。

---

## 5. 对话系统

位置：Person 详情页 → 右侧面板 → 「💬 对话」Tab

### 5.1 消息意图

发送消息前需选择意图类型：

| 意图 | 图标 | 说明 | AI 需要大脑 |
|------|------|------|------------|
| 对话 | 💬 | 自由对话，AI 实时回复 | ✅ 是 |
| 指令 | ⚡ | 直接分配任务，转为 TodoItem | ❌ 否 |
| 委派 | 📋 | 协作任务，转为 TodoItem | ❌ 否 |
| 通知 | 🔔 | 告知信息，仅记录不回复 | ❌ 否 |

### 5.2 发送对话（CHAT）

1. 选择意图「💬 对话」
2. 在底部输入框输入内容
3. 按 **Enter** 发送（**Shift + Enter** 换行）
4. 等待 AI 回复（显示打字动画）

**多轮对话**：同一 sessionId 下的消息自动组成上下文，AI 会记住本次对话的前 40 条消息。

**新建会话**：点击对话区域右上角「+ 新对话」，清除当前消息并生成新的 sessionId。

---

### 5.3 发送指令（COMMAND）

1. 选择意图「⚡ 指令」
2. 额外字段展开：
   - **任务标题**：不填则使用消息内容作为标题
   - **优先级**：0–100 滑块，越高越优先（默认 50）
   - （可选）截止日期
3. 发送后 AI 无文字回复，系统提示「已创建任务：{任务标题}」
4. 任务出现在「✅ 任务」Tab 中

---

### 5.4 消息气泡

| 显示位置 | 角色 |
|---------|------|
| 右侧（深色背景） | 用户发出的消息 |
| 左侧（浅色背景） | AI 回复的消息 |
| 居中（灰色小字） | 系统提示（任务创建、会话开始等） |

消息气泡左上角显示意图徽章（仅用户消息），右下角显示发送时间。

---

### 5.5 常见问题

**AI 没有回复？**
- 检查该 Person 是否已配置大脑（详情页 → 资料 Tab → 大脑配置）
- 检查 API Token 是否有效（`hasCredential: true`）
- 查看网络请求，422 错误说明 Token 未配置

**如何跨页面保持对话上下文？**
- 每次打开相同的 sessionId 会自动加载历史消息
- sessionId 在 URL query param 中可手动指定：`/persons/:id?session=my-session-id`

---

## 6. 任务管理

位置：Person 详情页 → 右侧面板 → 「✅ 任务」Tab

### 6.1 筛选任务

顶部 Radio 按钮组筛选：`全部 / 待处理 / 进行中 / 已完成`

### 6.2 任务卡片

每个任务展示：
- **状态按钮**：○（待处理）、◐（进行中）、✓（已完成），点击循环切换状态
- 任务标题（已完成状态显示删除线）
- 任务描述（单行截断）
- 优先级徽章（紧急/普通/低）
- 截止日期（超期显示红色）
- 创建时间

### 6.3 更新任务状态

**方式一**：点击任务卡片左侧的状态圆钮，按 `待处理 → 进行中 → 已完成 → 待处理` 循环切换。

**方式二**：点击卡片右侧「···」更多按钮，下拉菜单精准选择目标状态。

### 6.4 任务来源标识

| 来源（sourceType） | 产生方式 |
|-------------------|---------|
| `COMMAND` | 用户通过「⚡ 指令」消息创建 |
| `DELEGATION` | 用户通过「📋 委派」消息创建 |
| `REFLECTION` | E3 版本：Person 反思后自动创建 |
| `SCHEDULE` | E3 版本：定时调度创建 |
| `SELF` | E3 版本：Person 执行中自主创建 |

---

## 7. Person 详情页

路由：`/persons/:id`

### 7.1 整体布局

```
┌─────────────────────────────────────────────────────────┐
│ [← 返回]  Persons / Alice                  [🗑 删除]    │
├──────────────────────────┬──────────────────────────────┤
│  左侧：资料面板（300px）  │  右侧：工作面板              │
│  ─────────────────────── │  ──────────────────────────  │
│  头像 + 姓名 + 标签       │  [💬 对话]  [✅ 任务]        │
│                           │                              │
│  [资料] [技能] [编辑]     │  ChatWindow / TodoList      │
│                           │                              │
│  内容随 Tab 切换          │  内容随 Tab 切换             │
└──────────────────────────┴──────────────────────────────┘
```

### 7.2 左侧面板 Tab

#### 资料 Tab

- **SOUL 信息**：背景故事、性格标签、价值观标签、沟通风格
- **大脑配置**：显示当前 LLM provider/model，Token 状态；点击「配置」按钮打开弹窗
- **状态**：当前活动状态（idle / busy / offline 等）

#### 技能 Tab

- 显示所有技能的名称、类型和熟练度进度条
- 点击右上角「+ 添加」打开添加技能弹窗
- 熟练度颜色：绿（≥80）/ 紫（≥60）/ 橙（≥40）/ 红（<40）

#### 编辑 Tab

内联编辑表单，可修改：
- 姓名、职能/角色、部门
- SOUL：背景故事、性格标签（可删除/新增）、价值观标签、沟通风格
- 点击「保存修改」立即生效，自动刷新左侧资料显示

---

### 7.3 大脑配置弹窗

通过「资料 Tab → 大脑配置 → 配置」按钮打开。

**配置项**
- 认知模式：LLM（当前支持）/ 规则引擎（E4+）
- LLM 提供商：Anthropic / OpenAI
- 模型名称：如 `claude-sonnet-4-6`
- API Token：输入框，已有 Token 时提示「已配置，留空则保持不变」

**移除大脑**：弹窗底部「移除大脑」按钮，二次确认后删除 Cognition 配置。

---

### 7.4 添加技能弹窗

通过「技能 Tab → + 添加」按钮打开。

- 技能名称（必填）
- 技能类型（必选）
- 熟练度：拖动滑块 0–100，实时显示等级标签（初学/入门/熟练/专家级）
- 描述（选填）

---

## 8. 系统设置

路由：`/settings`

### 关于

- 版本号、技术栈信息
- 「检测服务连接」按钮：向 Person 服务发起健康检查，显示在线/离线状态

### API 连接

- Person 服务地址（当前固定，修改需重启 dev server）
- API 超时（秒）

### 外观

- **主题色**：5 个预设颜色（Indigo / Blue / Emerald / Rose / Amber），点击实时切换

> **注意**：主题色切换仅在当前会话生效，刷新后恢复默认。持久化配置将在 E3 版本实现。

### 路线图

展示各模块开发阶段状态：

| 模块 | 状态 |
|------|------|
| E1 · Person 模块 | 已完成 |
| UI 可视化层 | 当前 |
| E2 · Company 模块 | 下一步 |
| E3 · Worker Engine | 规划中 |
| E4 · Virtual Office | 规划中 |

---

## 9. 前端架构说明

### 目录结构

```
apps/web/src/
├── api/
│   ├── client.ts         # Axios 实例（baseURL=/api，30s 超时）
│   ├── persons.ts        # Person / Cognition / Skills / Todos API
│   └── messages.ts       # 消息 / 对话 API
├── stores/
│   ├── persons.ts        # Pinia：Person 列表与当前 Person
│   └── chat.ts           # Pinia：对话消息与会话状态
├── layouts/
│   └── MainLayout.vue    # 应用 Shell（侧边栏 + router-view）
├── views/
│   ├── DashboardView.vue
│   ├── PersonsView.vue
│   ├── PersonDetailView.vue
│   └── SettingsView.vue
├── components/
│   ├── AppSidebar.vue
│   ├── person/
│   │   ├── PersonAvatar.vue        # 头像组件
│   │   ├── PersonCard.vue          # 列表卡片
│   │   ├── CreatePersonDialog.vue  # 创建三步弹窗
│   │   ├── CognitionEditDialog.vue # 大脑配置弹窗
│   │   ├── EditPersonForm.vue      # 内联编辑表单
│   │   ├── AddSkillDialog.vue      # 添加技能弹窗
│   │   └── TodoList.vue            # 任务列表
│   └── chat/
│       └── ChatWindow.vue          # 对话窗口
├── styles/
│   └── theme.css         # 设计系统（CSS 自定义属性）
└── utils/
    └── misc.ts           # 工具函数（formatTime, cogTypeLabel 等）
```

### 设计令牌（Design Tokens）

全局 CSS 自定义属性定义于 `styles/theme.css`，主要变量：

```css
/* 颜色 */
--color-primary:        #5E6AD2   /* 主色调（可运行时修改） */
--color-bg-base:        #F4F5F7   /* 页面背景 */
--color-bg-surface:     #FFFFFF   /* 卡片/面板背景 */
--color-bg-elevated:    #FFFFFF   /* 弹出层背景 */
--color-sidebar-bg:     #111318   /* 侧边栏背景 */
--color-text-primary:   #0F172A
--color-text-secondary: #64748B
--color-text-tertiary:  #94A3B8
--color-border:         #E2E8F0

/* 间距 */
--space-1: 4px  --space-2: 8px   --space-3: 12px
--space-4: 16px --space-5: 20px  --space-6: 24px

/* 圆角 */
--radius-sm: 6px  --radius-md: 8px  --radius-lg: 12px

/* 过渡 */
--transition-fast:   150ms ease
--transition-normal: 250ms ease

/* 布局 */
--sidebar-width:           220px
--sidebar-collapsed-width: 56px
```

### 状态管理

**personsStore**

```typescript
// 读取
const store = usePersonsStore()
store.list          // 所有 Person
store.current       // 当前详情页 Person
store.aiPersons     // computed: 仅 AI 类型
store.activeCount   // computed: ACTIVE 数量

// 写入
await store.fetchAll({ cognitiveType: 'AI' })
await store.fetchOne(id)
await store.create(dto)
await store.update(id, patch)
await store.remove(id)
```

**chatStore**

```typescript
const chat = useChatStore()
chat.messages       // 当前会话消息列表
chat.sessionId      // 当前 sessionId
chat.sending        // 是否正在等待 LLM 回复

await chat.initSession(personId, sessionId?)  // 初始化/切换会话
chat.newSession()                             // 开启新会话
await chat.send(content, intent, extra?)      // 发送消息
await chat.loadHistory(personId, sessionId)  // 加载历史
```

### 路由结构

```
/                     → 重定向到 /dashboard
/dashboard            → DashboardView
/persons              → PersonsView
/persons/:id          → PersonDetailView
/persons/:id?tab=todos → 直接打开任务 Tab
/settings             → SettingsView
```

---

## 10. Company 页面重构规划

为承载 Workspace / MR 审核流程，Company 详情页将从“单视图（简介+成员）”升级为“二级导航工作台（概览 / 成员 / Workspace / 交付记录）”。详细规划见：

- [Company 页面重构规划（含 Workspace / MR）](./architecture/company-workspace-ui-plan.md)
