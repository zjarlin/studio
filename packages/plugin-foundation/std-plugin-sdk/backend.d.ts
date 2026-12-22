import type { Context } from '@deepseek-ai/cordis'
export { definePlugin } from './index.js'

export interface Database {
  query<T>(sql: string, values?: readonly (string | number | Uint8Array | null)[]): Promise<T[]>
  /** 可选的同一数据库事务；宿主支持时，插件用它在一次提交里同步文档与派生索引。 */
  transaction?<T>(fn: (db: Database) => Promise<T>): Promise<T>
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

/** 插件在操作日志页贡献的 tab；稳定标识与标题都取插件制品，只有图标和排序可覆盖。 */
export interface OperationLogSource {
  title?: string
  icon?: string
  order?: number
}

/** 一次领域写操作。敏感凭据和请求体不应放入 detail。 */
export interface OperationLogEntry {
  action: string
  target?: string
  bizId?: string
  result?: 'success' | 'failure'
  detail?: unknown
}

/** 宿主操作日志服务。TTL 和过期清理由宿主统一控制，插件不能关闭过期。 */
export interface OperationLogService {
  registerSource(owner: string, source: OperationLogSource): () => void
  record(owner: string, principal: Principal, entry: OperationLogEntry, request?: Request): Promise<void> | void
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
  /** 可选页面作用域；精确页面键或以 * 结尾的前缀。省略表示所有页面可用。 */
  pageKeys?: readonly string[]
  description: string
  parameters: Record<string, unknown>
  execute(args: unknown, context: AgentToolContext): unknown | Promise<unknown>
}

export interface AgentToolRegistry {
  register(tool: AgentTool): () => void
  list(): readonly AgentTool[]
}

/** 当前请求登录态的摘要（后端服务层视图）。 */
export interface SessionInfo {
  user: string
  tenant: string
  role?: string
  actions?: readonly string[]
}

/** 人员摘要：兼容 studio_account 的 (tenant, username) 主键。 */
export interface DirectoryUser {
  id: string
  user: string
  name?: string
  tenant: string
  role?: string
  enabled?: boolean
  departmentIds?: readonly string[]
}

/** 部门摘要；插件可用 parentId 自行组树。 */
export interface DirectoryDepartment {
  id: string
  name: string
  parentId?: string | null
  enabled?: boolean
  sort?: number
}

/** 人员 / 部门 / 登录态只读抽象。低代码插件实现它并通过 `std:lowcode` 暴露。 */
export interface DirectoryService {
  session(principal: Principal): SessionInfo | Promise<SessionInfo>
  listUsers(principal: Principal, query?: { keyword?: string; departmentId?: string }): Promise<readonly DirectoryUser[]>
  listDepartments(principal: Principal): Promise<readonly DirectoryDepartment[]>
  listDepartmentMembers(principal: Principal, departmentId: string): Promise<readonly DirectoryUser[]>
}

/** 宿主已有的只读部门目录服务（旧宿主也可能只提供其中一部分）。 */
export interface HostDepartmentsService {
  list(tenant: string): Promise<readonly { id: string; name: string }[]>
  memberships(tenant: string, user: string): Promise<readonly string[]>
}

export type LowCodeRow = Record<string, unknown>

export interface LowCodeColumn {
  prop: string
  label?: string
  type?: string
  display?: boolean
  hide?: boolean
  search?: boolean
  searchOperator?: string
  storage?: {
    column?: string
    type?: string
    create?: boolean
    update?: boolean
    generate?: boolean
    nullable?: boolean
    default?: unknown
    defaultFrom?: string
  }
  rules?: readonly { required?: boolean }[]
  [key: string]: unknown
}

export interface LowCodeDefinition {
  code?: string
  table?: string
  id?: string
  tenantColumn?: string
  kind?: string
  page?: Record<string, unknown>
  menu?: Record<string, unknown>
  permissions?: Record<string, unknown>
  option?: { title?: string; rowKey?: string; column?: LowCodeColumn[]; [key: string]: unknown }
  [key: string]: unknown
}

export interface LowCodeResourceSummary {
  code: string
  name: string
  source: 'lowcode' | 'runtime' | 'builtin' | string
  definition: LowCodeDefinition
}

export interface LowCodeQuery {
  pageNo?: number
  pageSize?: number
  [key: string]: unknown
}

export interface LowCodePage<T extends LowCodeRow = LowCodeRow> {
  total: number
  list: T[]
  columns?: readonly LowCodeColumn[]
}

/** 后端资源服务：每个方法显式接收当前请求 principal，杜绝跨租户/越权调用。 */
export interface LowCodeResourceService<T extends LowCodeRow = LowCodeRow> {
  readonly code: string
  list(principal: Principal, query?: LowCodeQuery): Promise<LowCodePage<T>>
  get(principal: Principal, id: string | number): Promise<T | undefined>
  create(principal: Principal, data: Partial<T> | Record<string, unknown>): Promise<{ id?: unknown } | true>
  update(principal: Principal, data: Partial<T> | Record<string, unknown>): Promise<unknown>
  remove(principal: Principal, id: string | number): Promise<unknown>
  metadata(principal?: Principal): Promise<LowCodeDefinition>
}

/**
 * 低代码运行时服务抽象（`std:lowcode`）。
 *
 * 由底座低代码核心包（`@zjarlin/system-lowcode`）实现；其他插件通过 `lowCodeService(ctx)` 或 `ctx.get('std:lowcode')`
 * 使用同一份契约，不需要直接依赖 `@zjarlin/system-lowcode`。
 */
export interface LowCodeService extends DirectoryService {
  get<T extends LowCodeRow = LowCodeRow>(code: string): LowCodeResourceService<T>
  listResources(principal?: Principal): Promise<readonly LowCodeResourceSummary[]>
  metadata(code: string): Promise<LowCodeDefinition | undefined>
  /** 元数据变化后刷新（后端当前无需额外动作，保留统一契约）。 */
  refresh(): Promise<void>
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'std:db': Database
    'std:http': HttpService
    'std:operation-log': OperationLogService
    'std:agent-tools': AgentToolRegistry
    'std:departments': HostDepartmentsService
    'std:lowcode': LowCodeService
  }
}

export declare function db(ctx: Context): Database
export declare function http(ctx: Context, path: string, handler: HttpHandler): void
export declare function registerAgentTool(ctx: Context, tool: AgentTool): void
export declare function registerOperationLogSource(ctx: Context, source: OperationLogSource): void
export declare function recordOperation(ctx: Context, principal: Principal, entry: OperationLogEntry, request?: Request): Promise<void> | void
export declare function operationLogService(ctx: Context): OperationLogService

/**
 * 写请求的操作名响应头。壳读取后写入操作日志并从响应中移除。
 * `OPERATION_LOG_SKIP` 表示插件已自行记录，壳不要重复记录。
 */
export declare const OPERATION_LOG_HEADER: 'x-std-operation'
export declare const OPERATION_LOG_SKIP: '-'
/** 给写响应标注人类可读的操作名（例如「保存设备」）。 */
export declare function withOperationLog(response: Response, action: string): Response
/** 声明这次写请求已由插件自行记录（或实际只读），壳不再自动记录。 */
export declare function skipOperationLog(response: Response): Response

/** 读取 `std:lowcode` 服务：插件只依赖 SDK 抽象，不直接依赖低代码插件实现。 */
export declare function lowCodeService(ctx: Context): LowCodeService
