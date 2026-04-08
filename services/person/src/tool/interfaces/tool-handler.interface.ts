import type { ToolArtifact, ToolOutput } from '@claw/shared'

export type { ToolArtifact, ToolOutput }

/**
 * 所有工具 Handler 必须实现的接口。
 *
 * 新增一个内置工具：
 *   1. 创建 services/person/src/tool/handlers/<name>.handler.ts，实现此接口
 *   2. 在 ToolRegistryService 的构造函数中注入并注册
 *   3. 在 tools/<name>/manifest.json 声明工具元信息
 *   完成，无需修改其他任何代码。
 */
export interface IToolHandler {
  /**
   * 执行工具逻辑。
   * @param input  符合工具 inputSchema 的参数对象
   * @returns      结构化结果 + 可选产物列表（文件/截图/视频等）
   */
  execute(input: Record<string, unknown>): Promise<ToolOutput>
}
