import type { Context } from '@deepseek-ai/cordis'
export { definePlugin } from './index.js'

export interface Database {
  query<T>(sql: string, values?: readonly (string | number | Uint8Array | null)[]): Promise<T[]>
}

export type Principal = Readonly<{
  user: string
  tenant: string
  role?: 'admin' | 'operator' | 'viewer'
  actions?: readonly string[]
}>

export type HttpHandler = (request: Request, principal: Principal) => Response | Promise<Response>

/** 宿主提供的 `std:http` 路由注册服务；返回清理函数。 */
export interface HttpService {
  register(path: string, handler: HttpHandler): () => void
}

/** 服务端领域工具的执行上下文（当前请求的登录主体）。 */
export interface AgentToolContext {
  userId: number | string
  tenantId: string | null
  roles: readonly string[]
  /** 当前 Pi 会话的工具调用信号；取消会话时应停止副作用。 */
  signal: AbortSignal
}

/** 供 Pi 页面助手在后端执行的领域工具；参数是 JSON Schema。 */
export interface AgentTool {
  name: string
  description: string
  parameters: Record<string, unknown>
  execute(args: unknown, context: AgentToolContext): unknown | Promise<unknown>
}

export interface AgentToolRegistry {
  register(tool: AgentTool): () => void
  list(): readonly AgentTool[]
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'std:db': Database
    'std:http': HttpService
    'std:agent-tools': AgentToolRegistry
  }
}

export declare function db(ctx: Context): Database
export declare function http(ctx: Context, path: string, handler: HttpHandler): void
export declare function registerAgentTool(ctx: Context, tool: AgentTool): void
