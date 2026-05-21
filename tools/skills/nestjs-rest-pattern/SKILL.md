# NestJS REST 接口实现规范

> 给后端工程师在本仓库写 controller / service / dto 的约束清单。

## 1. 分层职责 (严格)

| 文件 | 职责 | 不该做的 |
|---|---|---|
| `*.controller.ts` | HTTP 路由 / 参数绑定 / 调 service / 返回 DTO | 业务逻辑 / DB 访问 / 跨模块调用 |
| `*.service.ts` | 业务逻辑 / 调 store / 抛 HttpException | 直接处理 req/res / 自己拼 SQL |
| `*.dto.ts` | 用 class-validator 装饰输入校验 | 业务方法 |
| `*.module.ts` | provider / controller 注册 | 业务 |
| `storage/*.store.ts` | 数据访问 (Prisma 或 File) | 业务校验 |

## 2. Controller 骨架

```ts
import { Body, Controller, Get, Param, Post, Patch, Delete } from '@nestjs/common'
import { TodoService } from './todo.service'
import { CreateTodoDto, UpdateTodoDto } from './dto/todo.dto'

@Controller('todos')
export class TodoController {
  constructor(private readonly svc: TodoService) {}

  @Get()
  list() {
    return this.svc.list()
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.svc.get(id)
  }

  @Post()
  create(@Body() dto: CreateTodoDto) {
    return this.svc.create(dto)
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateTodoDto) {
    return this.svc.update(id, dto)
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.svc.remove(id)
  }
}
```

## 3. Service 骨架

```ts
import { Inject, Injectable, NotFoundException, ConflictException } from '@nestjs/common'
import { IStore } from '../storage/store.interface'
import type { CreateTodoDto, UpdateTodoDto } from './dto/todo.dto'

@Injectable()
export class TodoService {
  constructor(@Inject(IStore) private readonly store: IStore) {}

  async list() {
    return this.store.findTodos()
  }

  async get(id: string) {
    const t = await this.store.findTodoById(id)
    if (!t) throw new NotFoundException(`Todo ${id} not found`)
    return t
  }

  async create(dto: CreateTodoDto) {
    if (!dto.title?.trim()) {
      throw new ConflictException('title cannot be empty')
    }
    return this.store.createTodo({ title: dto.title.trim(), done: false })
  }

  async update(id: string, dto: UpdateTodoDto) {
    await this.get(id)  // 复用 get → 404 check
    return this.store.updateTodo(id, dto)
  }

  async remove(id: string) {
    await this.get(id)
    await this.store.deleteTodo(id)
  }
}
```

## 4. DTO + 校验

```ts
import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator'

export class CreateTodoDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string

  @IsOptional()
  @IsBoolean()
  done?: boolean
}

export class UpdateTodoDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string

  @IsOptional()
  @IsBoolean()
  done?: boolean
}
```

main.ts 必须有 `app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }))`, 这样 DTO 校验自动生效。

## 5. 错误处理

| 场景 | 抛什么 | HTTP 状态 |
|---|---|---|
| 资源找不到 | `throw new NotFoundException(msg)` | 404 |
| 输入非法 | `throw new BadRequestException(msg)` (但首选 DTO 校验自动产 400) | 400 |
| 业务冲突 (重名 / 状态不合法) | `throw new ConflictException(msg)` | 409 |
| 权限不足 | `throw new ForbiddenException(msg)` | 403 |
| 鉴权失败 | `throw new UnauthorizedException(msg)` | 401 |

错误 message 要面向客户端开发者: "Todo abc-123 not found" 而非 "no result".

## 6. 路由命名 (RESTful)

| 操作 | Method | Path |
|---|---|---|
| 列表 | GET | `/todos` |
| 详情 | GET | `/todos/:id` |
| 创建 | POST | `/todos` |
| 全量更新 | PUT | `/todos/:id` |
| 部分更新 | PATCH | `/todos/:id` |
| 删除 | DELETE | `/todos/:id` |
| 子资源 | GET/POST | `/todos/:id/comments` |
| 状态动作 (非 CRUD) | POST | `/todos/:id/complete` |

## 7. 测试 (jest)

每个 service 必须有对应的 `*.service.spec.ts`:

```ts
import { Test } from '@nestjs/testing'
import { TodoService } from './todo.service'

describe('TodoService', () => {
  let svc: TodoService
  const mockStore = { findTodos: jest.fn(), findTodoById: jest.fn(), createTodo: jest.fn(), updateTodo: jest.fn(), deleteTodo: jest.fn() }

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TodoService, { provide: 'IStore', useValue: mockStore }],
    }).compile()
    svc = moduleRef.get(TodoService)
    jest.clearAllMocks()
  })

  it('create rejects empty title', async () => {
    await expect(svc.create({ title: '' })).rejects.toThrow('title cannot be empty')
  })

  it('get throws NotFound when missing', async () => {
    mockStore.findTodoById.mockResolvedValue(null)
    await expect(svc.get('x')).rejects.toThrow('not found')
  })
})
```

## 8. 不要做的事

- ❌ 直接在 controller 里访问 prisma — 走 store 接口
- ❌ 跨服务 import — 通过 HTTP / 事件 / 共享 store
- ❌ 把 Prisma 错误直接抛给 client — 用 try/catch 转 HttpException
- ❌ Pagination 用 offset (大数据集会慢) — 用 cursor-based 或者明确 limit
- ❌ N+1 query — 用 prisma `include` 或 `findMany` 批量
