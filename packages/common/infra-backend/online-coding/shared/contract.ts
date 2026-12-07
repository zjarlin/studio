/**
 * online-coding 的公共契约。
 *
 * 形态对齐"浏览器里写 TypeScript、保存即部署"这一类平台：
 * 每个 val 是一个独立可部署单元，有触发方式（http / cron）、自己的 URL、
 * 自己的 SQLite、自己的密钥、线性的版本历史。
 */

/** 触发方式。http 有独立 URL；cron 按计划执行。 */
export type ValTrigger = 'http' | 'cron'

export type LogLevel = 'info' | 'warn' | 'error'

/** val 的元信息，不含源码。 */
export interface Val {
  id: string
  name: string
  trigger: ValTrigger
  /** trigger=cron 时必填；支持五段 cron、`@hourly` 这类别名，以及 `@every 90`（秒） */
  schedule: string | null
  /** 当前激活版本号，从 1 开始 */
  revision: number
  enabled: boolean
  createdAt: number
  updatedAt: number
}

export interface RevisionSummary {
  revision: number
  createdAt: number
}

export interface Revision extends RevisionSummary {
  valId: string
  code: string
}

export interface LogEntry {
  id: number
  valId: string
  revision: number
  level: LogLevel
  message: string
  at: number
}

/** 面向用户代码的 SQL 句柄，参数化绑定，不暴露 Database 实例。 */
export interface SqlApi {
  run(sql: string, ...params: unknown[]): void
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[]
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T | null
}

/** 用户代码能看到的全部能力，就这些。没有 process、没有 require、没有 fs。 */
export interface ValContext {
  log: (...args: unknown[]) => void
  sql: SqlApi
  /** 该 val 自己的密钥，键值对 */
  env: Record<string, string>
  val: { id: string; name: string }
}

/** http 型 val 的默认导出。 */
export type HttpHandler = (request: Request, context: ValContext) => Response | Promise<Response>

/** cron 型 val 的默认导出。 */
export type CronHandler = (context: ValContext) => void | Promise<void>

/** 一次执行的完整结果，已从 Worker 序列化回来。 */
export interface ExecuteOutcome {
  status: number
  headers: Record<string, string>
  body: string
}

/** 创建实例的全部可注入项。库内不读环境变量、不监听端口、不猜路径。 */
export interface OnlineCodingOptions {
  /** 平台库：vals / revisions / logs / secrets */
  dbPath: string
  /** 每个 val 的 SQLite 与落盘源码都放这里 */
  dataDir: string
  /** 单次执行上限，默认 10000ms */
  timeoutMs?: number
  /** 日志保留条数，默认 5000 */
  logRetention?: number
  /** 是否放开 CORS，默认 false */
  cors?: boolean
  /** 请求体上限，默认 4MiB */
  maxBodyBytes?: number
  /** 时钟注入，测试用 */
  now?: () => number
}

export interface ApiError {
  code: string
  message: string
}

/** Worker 入参。两侧只能构造这些形状。 */
export interface WorkerInput {
  entry: string
  mode: 'http' | 'cron'
  request?: {
    url: string
    method: string
    headers: Record<string, string>
    body: string
  }
  context: {
    valId: string
    valName: string
    sqlitePath: string
    env: Record<string, string>
  }
}

export type WorkerOutput =
  | { type: 'response'; outcome: ExecuteOutcome }
  | { type: 'done' }
  | { type: 'failed'; error: string }
  | { type: 'log'; level: LogLevel; message: string }
