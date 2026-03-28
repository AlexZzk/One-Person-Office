# 技术栈选型文档

> 版本：v0.1
> 日期：2026-03-28

---

## 一、选型总览

| 层级 | 技术选型 | 备注 |
|------|---------|------|
| 前端 SaaS | Vue3 + TypeScript + Element Plus + Vite | 已确定 |
| 后端服务框架 | TypeScript + NestJS | 见下方分析 |
| Worker 执行引擎 | TypeScript + NestJS（独立服务） | 借鉴 backer-cloud-claw，全新搭建 |
| 关系型 + 向量数据库 | PostgreSQL + pgvector | 见下方分析 |
| 缓存 + 消息队列 | Redis + BullMQ | |
| 文件存储 | MinIO | S3 兼容，完全自托管 |
| 容器化部署 | Docker + Docker Compose | |
| 直接部署进程管理 | PM2 | |
| 部署脚本 | Bash（Linux/Mac）+ PowerShell（Windows）| |
| Monorepo 管理 | pnpm workspace | |

---

## 二、后端语言：TypeScript + NestJS

### 为什么不用 Rust（ZeroClaw）

| 考量 | 结论 |
|------|------|
| 团队掌握程度 | 完全不了解 Rust，无法维护 |
| AI/LLM 生态 | Rust 生态极弱，TS/Python 最丰富 |
| 性能瓶颈 | 虚拟公司场景的瓶颈在 AI 调用的网络 IO，不在计算，Rust 优势不明显 |
| 风险 | 引入不熟悉的语言会拖慢所有环节 |

### 为什么不用 Java（Spring Boot）

Java 是团队的历史技能，Spring Boot 也是优秀的微服务框架，但在本项目中有以下不足：

| 考量 | 结论 |
|------|------|
| 与 backer-cloud-claw 的连接性 | backer-cloud-claw 是 TypeScript，借鉴其思路时使用同语言更顺畅 |
| 前后端类型共享 | TypeScript 可在前端和后端复用类型定义，减少重复 |
| AI/LLM SDK 生态 | TS 的 LangChain.js、Vercel AI SDK 等远比 Java 丰富 |
| 部署包体积 | JVM 较重，Docker 镜像更大，启动更慢 |

### 为什么选 TypeScript + NestJS

| 优势 | 说明 |
|------|------|
| 语言一致性 | 前端（Vue3）、后端（NestJS）、执行引擎均为 TypeScript |
| 类型共享 | 通过 Monorepo 的 shared 包，前后端共享接口类型定义 |
| NestJS 架构 | 模块/装饰器/依赖注入，架构风格与 Spring Boot 高度相似，Java 背景上手快 |
| AI 生态 | LangChain.js、AI SDK、各大模型官方 TS SDK 均完善 |
| 微服务支持 | NestJS 内置 Microservices 模块，支持 Redis/RabbitMQ 等多种传输层 |

---

## 三、数据库：PostgreSQL vs MySQL

### 对比

| 对比项 | PostgreSQL | MySQL 8.0 |
|--------|-----------|-----------|
| JSON/JSONB 支持 | JSONB（二进制，可索引，查询强） | JSON 列（功能完整，索引能力弱） |
| 向量扩展 | **pgvector**（原生插件，可替代独立向量 DB） | 无原生向量支持 |
| 复杂查询 | 更强，窗口函数/递归 CTE 更完善 | 8.0 已补齐大部分 |
| 并发写入 | MVCC 更彻底，高并发更稳定 | 大量并发写时锁竞争较多 |
| ORM 支持 | Prisma / TypeORM 完全支持 | Prisma / TypeORM 完全支持 |
| 熟悉程度 | 较陌生 | 熟悉（历史使用 MySQL） |

### 结论：选择 PostgreSQL

本项目选择 PostgreSQL 的核心原因是 **pgvector**。

在 Phase 1，pgvector 可以直接承担员工记忆的向量存储和检索，**无需额外部署 Qdrant 等独立向量数据库**，显著降低系统复杂度。PostgreSQL + pgvector 在百万级向量数据以内性能完全够用。

若 Phase 2 向量数据量大幅增长，可在数据模块的统一接口层下无感切换到 Qdrant，上层服务不需要改动。

MySQL 的 SQL 语法知识 90% 可直接复用，Prisma ORM 的使用体验两者无差别，迁移成本极低。

---

## 四、存储分工

| 数据类型 | 存储方案 | 理由 |
|---------|---------|------|
| 员工/公司/工具结构化数据 | PostgreSQL | 关系型，事务支持 |
| 员工 SOUL 配置 | PostgreSQL（JSONB） | 半结构化，需要查询 |
| 情节记忆 / 知识记忆 | PostgreSQL + pgvector | 向量检索 |
| 对话历史 / 任务日志 | PostgreSQL | 结构化查询需求 |
| 工作记忆（短期上下文） | Redis（带 TTL） | 高速读写，任务结束自动过期 |
| 消息队列 | Redis + BullMQ | 任务调度、员工通信 |
| 热点配置缓存 | Redis | 减少数据库查询 |
| 视觉资产（贴图/模型文件） | MinIO | 对象存储，S3 兼容 |

---

## 五、Monorepo 结构

使用 **pnpm workspace** 管理 Monorepo，所有服务在同一仓库内统一管理：

```
ClawOffice/
├── package.json              # workspace 根配置
├── pnpm-workspace.yaml
├── tsconfig.base.json        # 共享 TS 配置
│
├── packages/
│   ├── shared/               # 共享类型、工具函数、常量
│   │   ├── types/            # 前后端共享的 TypeScript 类型
│   │   └── utils/
│   └── data-access/          # 数据模块共享库（Prisma Client + 封装）
│
├── services/
│   ├── gateway/              # gateway-service（NestJS）
│   ├── company/              # company-service（NestJS）
│   ├── worker-engine/        # worker-engine（NestJS）
│   ├── employee/             # employee-service（NestJS）
│   ├── tool/                 # tool-service（NestJS）
│   └── asset/                # asset-service（NestJS）
│
├── apps/
│   └── web/                  # ui-service（Vue3 + Vite）
│
├── infra/
│   ├── docker/               # 各服务 Dockerfile
│   ├── docker-compose.yml    # 容器化部署
│   ├── docker-compose.dev.yml# 开发环境
│   └── scripts/              # 部署脚本
│
└── docs/                     # 项目文档
```

### 共享包的价值

```typescript
// packages/shared/types/employee.ts
// 前端和后端都引用同一个类型定义，不会不同步

export interface EmployeeDTO {
  id: string
  name: string
  role: string
  soul: EmployeeSOUL
  // ...
}
```

---

## 六、ORM：Prisma

选择 **Prisma** 作为 ORM：

| 优势 | 说明 |
|------|------|
| TypeScript 原生 | 自动生成完整的类型定义，无需手写 |
| Schema 即文档 | `schema.prisma` 清晰描述所有数据模型 |
| 迁移管理 | 内置数据库迁移（`prisma migrate`），版本化管理 schema 变更 |
| 多数据库支持 | 同一套 API 支持 PostgreSQL / MySQL / SQLite（开发环境可用 SQLite） |
| pgvector 支持 | 通过 `@prisma/client` 扩展支持向量字段 |

---

## 七、关键依赖包

### 后端（NestJS 服务）

| 包 | 用途 |
|----|------|
| `@nestjs/core` | NestJS 框架核心 |
| `@nestjs/microservices` | 微服务通信 |
| `@nestjs/bull` | BullMQ 集成（消息队列） |
| `@prisma/client` | 数据库 ORM |
| `ioredis` | Redis 客户端 |
| `@aws-sdk/client-s3` | MinIO（S3 兼容）客户端 |
| `zod` | 运行时数据校验 |
| `@anthropic-ai/sdk` | Anthropic Claude API |
| `openai` | OpenAI API |

### 前端（Vue3）

| 包 | 用途 |
|----|------|
| `vue` | Vue3 框架 |
| `element-plus` | UI 组件库 |
| `pinia` | 状态管理 |
| `vue-router` | 路由 |
| `axios` | HTTP 客户端 |
| `socket.io-client` | WebSocket 实时通信 |
| `phaser` 或 `pixi.js` | 2D 场景渲染（Gather 风格）|
