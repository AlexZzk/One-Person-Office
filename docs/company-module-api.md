# Company 模块 API 参考

> 版本：v1.0（C1）
> 服务地址：`http://localhost:8081`（与 Person 模块同服务）
> 内容类型：`application/json`

---

## 目录

1. [核心概念](#1-核心概念)
2. [数据模型](#2-数据模型)
3. [Company CRUD](#3-company-crud)
4. [成员管理](#4-成员管理)
5. [Workspace 协作接口](#5-workspace-协作接口)
6. [错误处理](#6-错误处理)
7. [设计说明](#7-设计说明)

---

## 1. 核心概念

### 公司与员工的关系

```
Person ──┐
         ├─► CompanyMember ──► Company
Person ──┘
```

- **Company**（公司）是组织实体，独立存在，可有零到多名成员。
- **CompanyMember**（成员关系）是 `Person` 加入 `Company` 后产生的身份记录，Person 不会因此被修改，关系删除后 Person 依然存在。
- **Employee（员工）** 不是独立类型，而是"已加入某公司的 Person"的称谓。同一个 Person 可以同时是多家公司的成员。

### 成员角色（MemberRole）

| 值 | 含义 |
|----|------|
| `owner` | 所有者，拥有最高权限（C2+ 任务调度时有效） |
| `admin` | 管理员，可管理成员（C2+） |
| `member` | 普通成员（默认值） |

> C1 阶段角色仅作记录，权限控制将在 C2 实现。

---

## 2. 数据模型

### CompanyDTO

```typescript
{
  id:           string          // cuid
  name:         string          // 公司名称
  description?: string          // 公司简介
  industry?:    string          // 所属行业
  logoUrl?:     string          // 图标 URL
  sharedWorkspacePath?: string  // 公司共享工作空间目录
  status:       "ACTIVE" | "INACTIVE"
  memberCount:  number          // 当前成员数量
  createdAt:    string          // ISO 8601
  updatedAt:    string
}
```

### CompanyMemberDTO

```typescript
{
  id:        string
  companyId: string
  personId:  string
  role:      "owner" | "admin" | "member"
  title?:    string             // 在该公司的职位名称，如 "CTO"、"前端工程师"
  workspacePath?: string        // 该成员在公司内的个人工作空间目录
  joinedAt:  string             // ISO 8601

  // 关联 Person 的基础信息（只读，来自 Person 表）
  person: {
    id:             string
    name:           string
    role:           string      // Person 自身的职能，如 "后端工程师"
    cognitiveType:  "AI" | "ROBOT" | "HUMAN"
    activityStatus: "idle" | "busy" | "reflecting" | "wandering" | "offline"
    isOnline:       boolean
    avatarAssetId?: string
  }
}
```

> `person.role`（职能）是 Person 的内在属性，`CompanyMember.title`（职位）是该 Person 在此公司的头衔，两者相互独立。

### GET /companies/:id 响应（含成员列表）

```typescript
CompanyDTO & {
  members: CompanyMemberDTO[]   // 按 joinedAt 升序
}
```

---

## 3. Company CRUD

### 创建公司

```
POST /companies
```

**请求体**

```json
{
  "name": "Alpha Labs",
  "industry": "人工智能",
  "description": "专注于 AI Agent 研发与落地的创业公司",
  "sharedWorkspacePath": "/workspace/alpha-labs/shared"
}
```

**字段规则**

| 字段 | 必填 | 约束 |
|------|------|------|
| `name` | ✅ | 非空字符串，最长 100 字符 |
| `description` | 否 | 最长 500 字符 |
| `industry` | 否 | 最长 100 字符 |
| `logoUrl` | 否 | URL 字符串 |
| `sharedWorkspacePath` | 否 | 共享工作空间目录，最长 300 字符 |

**响应**：`201 Created` → `CompanyDTO`（`memberCount: 0`）

---

### 查询公司列表

```
GET /companies
```

返回所有公司，按 `createdAt` 降序。

**响应**：`200 OK` → `CompanyDTO[]`

> 列表接口不含 `members` 字段，成员列表请通过 `GET /companies/:id` 或 `GET /companies/:id/members` 获取。

---

### 获取单个公司（含成员列表）

```
GET /companies/:id
```

**响应**：`200 OK` → `CompanyDTO & { members: CompanyMemberDTO[] }`

**示例响应**

```json
{
  "id": "clx1abc",
  "name": "Alpha Labs",
  "industry": "人工智能",
  "description": "专注于 AI Agent 研发与落地的创业公司",
  "status": "ACTIVE",
  "memberCount": 2,
  "createdAt": "2026-03-31T08:00:00.000Z",
  "updatedAt": "2026-03-31T08:00:00.000Z",
  "members": [
    {
      "id": "mbr_01",
      "companyId": "clx1abc",
      "personId": "per_alice",
      "role": "owner",
      "title": "CEO",
      "joinedAt": "2026-03-31T08:00:00.000Z",
      "person": {
        "id": "per_alice",
        "name": "Alice",
        "role": "产品经理",
        "cognitiveType": "AI",
        "activityStatus": "idle",
        "isOnline": false
      }
    }
  ]
}
```

---

### 更新公司

```
PATCH /companies/:id
```

所有字段可选，只更新传入的字段。

**请求体示例**

```json
{
  "name": "Alpha Labs Inc.",
  "status": "INACTIVE"
}
```

**字段规则**

| 字段 | 类型 | 说明 |
|------|------|------|
| `name` | string | 最长 100 字符 |
| `description` | string | 最长 500 字符 |
| `industry` | string | 最长 100 字符 |
| `logoUrl` | string | URL |
| `sharedWorkspacePath` | string | 共享工作空间目录，最长 300 字符 |
| `status` | `"ACTIVE"` \| `"INACTIVE"` | 公司状态 |

**响应**：`200 OK` → 更新后的 `CompanyDTO`

---

### 删除公司

```
DELETE /companies/:id
```

级联删除：所有 `CompanyMember` 关系记录随之删除，**但 Person 本身不受影响**。

**响应**：`204 No Content`

---

## 4. 成员管理

### 获取成员列表

```
GET /companies/:id/members
```

**响应**：`200 OK` → `CompanyMemberDTO[]`，按 `joinedAt` 升序

---

### 添加成员

```
POST /companies/:id/members
```

将一个已存在的 Person 加入公司。

**请求体**

```json
{
  "personId": "per_alice",
  "role": "owner",
  "title": "CEO",
  "workspacePath": "/workspace/alpha-labs/members/per_alice"
}
```

**字段规则**

| 字段 | 必填 | 说明 |
|------|------|------|
| `personId` | ✅ | 必须是已存在的 Person ID |
| `role` | 否 | `owner` \| `admin` \| `member`，默认 `member` |
| `title` | 否 | 在该公司的职位名称，最长 100 字符 |
| `workspacePath` | 否 | 成员个人工作空间目录，最长 300 字符 |

**响应**：`201 Created` → `CompanyMemberDTO`

**错误场景**

| HTTP 状态码 | 场景 |
|-------------|------|
| `404` | Person 不存在，或 Company 不存在 |
| `409 Conflict` | 该 Person 已是此公司成员 |

---

### 更新成员角色 / 职位

```
PATCH /companies/:id/members/:memberId
```

**请求体**（字段均可选）

```json
{
  "role": "admin",
  "title": "技术总监",
  "workspacePath": "/workspace/alpha-labs/members/per_alice"
}
```

**响应**：`200 OK` → 更新后的 `CompanyMemberDTO`

---

### 移除成员

```
DELETE /companies/:id/members/:memberId
```

仅删除成员关系，**Person 本身不受影响**。

**响应**：`204 No Content`

---

## 5. Workspace 协作接口

> 工作流已支持：同步快照、分支提交、Push Request、审核、合并、审查记录留痕。

### 同步共享空间到个人工作空间

`POST /companies/:id/workspace/sync`

```json
{
  "personId": "per_alice",
  "fromRef": "shared/main"
}
```

### 记录个人 commit

`POST /companies/:id/workspace/commits`

```json
{
  "personId": "per_alice",
  "projectPath": "/workspace/alpha-labs/shared/a",
  "branch": "task/TASK-123-login-api",
  "message": "feat: implement login endpoint",
  "changedFiles": ["src/auth/login.ts"],
  "taskId": "TASK-123"
}
```

### 发起 Push Request

`POST /companies/:id/workspace/push-requests`

> 约束：`sourceBranch` 必须至少已有 1 条 commit，否则返回 `409 Conflict`。`projectPath` 为必填，用于区分公司下不同项目。

### 查询 Push Request 列表

`GET /companies/:id/workspace/push-requests?status=open|approved|merged|rejected`

### 全局 PR 列表（跨公司）

`GET /companies/workspace/push-requests?companyId=&projectPath=&status=`

### 审核 Push Request

`POST /companies/:id/workspace/push-requests/:pushRequestId/reviews`

> 决策：`approved` / `changes_requested` / `rejected`。每次审核都会写入审查记录。

### 查询审核记录

`GET /companies/:id/workspace/push-requests/:pushRequestId/reviews`

### 合并 Push Request

`POST /companies/:id/workspace/push-requests/:pushRequestId/merge`

> 约束：只有 `approved` 状态允许合并；合并后返回新的 `sharedSnapshotId`。

---

## 6. 错误处理

所有错误响应遵循统一格式：

```json
{
  "statusCode": 404,
  "message": "Company clx1abc not found",
  "error": "Not Found"
}
```

**常见错误码**

| HTTP 状态码 | 场景 |
|-------------|------|
| `400 Bad Request` | 请求体字段类型错误或缺少必填项 |
| `404 Not Found` | Company / Person / Member 不存在 |
| `409 Conflict` | 重复添加同一 Person 为成员 |
| `500 Internal Server Error` | 数据库异常 |

---

## 7. 设计说明

### 为什么 Company 在 person-service 而不是独立服务？

Company 的核心操作（添加成员、查询成员详情）强依赖 Person 数据。C1 阶段将 Company 作为 person-service 内的模块，可以直接访问 Person 存储层，避免跨服务网络调用。

随着 C2/C3 阶段 Company 发展出独立业务逻辑（任务调度、广播通信），届时再将其抽取为独立服务。

### `Person.identity.role` vs `CompanyMember.title`

```
Person.identity.role  = "后端工程师"   ← 这个人是干什么的（内在属性，与公司无关）
CompanyMember.title   = "技术总监"     ← 在这家公司的头衔（外部赋予，随公司关系存在）
```

Person 离开公司（删除 CompanyMember）后，`role` 依然存在，`title` 随关系消失。

### 数据库结构

```
companies
  id, name, description, industry, logoUrl, status, createdAt, updatedAt

company_members
  id, companyId → companies.id, personId → persons.id
  role, title, joinedAt
  UNIQUE(companyId, personId)   ← 防止重复加入
```

---

## 附录：快速验收

无需 UI，通过 curl 完成 C1 验收：

```bash
BASE=http://localhost:8081

# 1. 创建公司
COMPANY=$(curl -s -X POST $BASE/companies \
  -H "Content-Type: application/json" \
  -d '{"name":"Alpha Labs","industry":"AI"}')
COMPANY_ID=$(echo $COMPANY | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")
echo "Company: $COMPANY_ID"

# 2. 查看公司（此时 memberCount=0）
curl -s $BASE/companies/$COMPANY_ID | python3 -m json.tool

# 3. 创建一个 AI Person（如果还没有）
PERSON=$(curl -s -X POST $BASE/persons \
  -H "Content-Type: application/json" \
  -d '{
    "cognitiveType": "AI",
    "identity": {"name": "Alice", "role": "产品经理"},
    "soul": {"personality": ["严谨"], "values": ["效率优先"]}
  }')
PERSON_ID=$(echo $PERSON | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")
echo "Person: $PERSON_ID"

# 4. 将 Person 加入公司
curl -s -X POST $BASE/companies/$COMPANY_ID/members \
  -H "Content-Type: application/json" \
  -d "{\"personId\":\"$PERSON_ID\",\"role\":\"owner\",\"title\":\"CEO\"}" \
  | python3 -m json.tool

# 5. 再次查看公司（memberCount=1，members 列表含 Alice）
curl -s $BASE/companies/$COMPANY_ID | python3 -m json.tool

# 6. 移除成员（不影响 Person 本身）
MEMBER_ID=$(curl -s $BASE/companies/$COMPANY_ID/members \
  | python3 -c "import sys,json; print(json.load(sys.stdin)[0]['id'])")
curl -s -X DELETE $BASE/companies/$COMPANY_ID/members/$MEMBER_ID
echo "Member removed, Person still exists:"
curl -s $BASE/persons/$PERSON_ID | python3 -c "import sys,json; d=json.load(sys.stdin); print(d['identity']['name'], 'still here')"
```
