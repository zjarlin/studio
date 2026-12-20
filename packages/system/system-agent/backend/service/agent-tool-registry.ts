/**
 * 服务端领域工具注册表：插件后端把垂直领域能力注册进 Pi 页面助手。
 *
 * 页面工具由浏览器经 `std:page-agent` 注册并执行；本注册表里的工具在宿主后端执行，
 * 适合查询数据库、调用领域服务这类不应放到浏览器里的能力。工具名注册时去重，
 * 返回的 disposer 随插件 Fiber 卸载回收。
 */
export interface AgentToolContext {
  readonly userId: number | string
  readonly tenantId: string | null
  readonly roles: readonly string[]
  /** 当前 Pi 会话的工具调用信号；取消会话时应停止副作用。 */
  readonly signal: AbortSignal
}

export interface AgentTool {
  readonly name: string
  /** 可选页面作用域；精确页面键或以 * 结尾的前缀。省略表示所有页面可用。 */
  readonly pageKeys?: readonly string[]
  readonly description: string
  readonly parameters: Record<string, unknown>
  readonly execute: (args: unknown, context: AgentToolContext) => unknown | Promise<unknown>
}

export interface AgentToolRegistryContract {
  register(tool: AgentTool): () => void
  list(): readonly AgentTool[]
}

/** 纯内存注册表；不依赖 Cordis，宿主/测试都直接用它。 */
export class AgentToolStore implements AgentToolRegistryContract {
  private readonly tools = new Map<string, AgentTool>()

  register(tool: AgentTool): () => void {
    const name = tool.name.trim()
    if (name === '') throw new Error('Agent 工具名不能为空')
    if (this.tools.has(name)) throw new Error(`Agent 工具名重复：${name}`)
    this.tools.set(name, tool)
    return () => {
      if (this.tools.get(name) === tool) this.tools.delete(name)
    }
  }

  list(): readonly AgentTool[] {
    return [...this.tools.values()]
  }
}
