import type { ToolArtifact, ToolOutput } from '@claw/shared'

export type { ToolArtifact, ToolOutput }

/**
 * 所有工具 Handler 必须实现的接口。
 *
 * 新增一个内置工具：
 *   1. 创建 services/person/src/tool/handlers/<name>.handler.ts，实现此接口
 *   2. 在 ToolRegistryService 的构造函数中注入并调用 this.register(id, handler)
 *   3. 在 tools/<name>/manifest.json 声明工具元信息（含 configSchema 如有需要）
 *   完成，无需修改其他任何代码。
 *
 * config 参数（可选）：
 *   当工具需要 per-person 配置（如邮箱账号、API key）时，
 *   Person 授权工具时填写的配置会通过 config 参数传入。
 *   在 manifest.json 的 configSchema 中声明需要哪些配置项。
 */
export interface IToolHandler {
  /**
   * 执行工具逻辑。
   * @param input   符合工具 inputSchema 的本次调用参数
   * @param config  Person 授权此工具时填写的配置（账号/密钥等），可能为空对象
   */
  execute(
    input: Record<string, unknown>,
    config: Record<string, unknown>,
  ): Promise<ToolOutput>
}
