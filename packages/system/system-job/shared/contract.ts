/** 全局异步任务的协议形状：状态、阶段、日志、结果与可观测快照。 */

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
export type JobStageStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'skipped'
export type JobLogLevel = 'info' | 'warn' | 'error'

export interface JobStage {
  readonly key: string
  readonly title: string
  readonly status: JobStageStatus
  /** 当前阶段内部进度 0–100；阶段完成即 100。 */
  readonly percent: number
  readonly startedAt: number | null
  readonly finishedAt: number | null
  readonly message: string | null
}

export interface JobLog {
  readonly at: number
  readonly level: JobLogLevel
  readonly message: string
  readonly data?: unknown
}

export interface JobError {
  readonly code: string
  readonly message: string
}

export interface JobSnapshot {
  readonly id: string
  readonly kind: string
  readonly title: string
  /** 任务归属的插件/模块 id，用于操作日志分类。 */
  readonly owner: string
  readonly tenant: string
  readonly user: string
  readonly status: JobStatus
  /** 总进度 0–100；成功恒为 100。 */
  readonly percent: number
  readonly stage: string | null
  readonly message: string | null
  readonly createdAt: number
  readonly startedAt: number | null
  readonly finishedAt: number | null
  readonly updatedAt: number
  readonly expiresAt: number
  readonly stages: readonly JobStage[]
  readonly logs: readonly JobLog[]
  readonly result?: unknown
  readonly error?: JobError
  readonly hasInput: boolean
  readonly metadata?: Readonly<Record<string, unknown>>
}

export interface JobCreateInput {
  readonly kind: string
  readonly title: string
  readonly owner: string
  readonly tenant: string
  readonly user: string
  /** 大体积输入（例如 DXF 文本）单独存放，不进快照。 */
  readonly input?: string
  readonly metadata?: Readonly<Record<string, unknown>>
  /** 覆盖 handler 声明的阶段。 */
  readonly stages?: readonly JobStageDefinition[]
  readonly ttlMs?: number
  readonly inputTtlMs?: number
}

export interface JobStageDefinition {
  readonly key: string
  readonly title: string
}

export interface JobFilter {
  readonly status?: JobStatus
  readonly kind?: string
  readonly limit?: number
}

export interface JobMetrics {
  readonly total: number
  readonly queued: number
  readonly running: number
  readonly succeeded: number
  readonly failed: number
  readonly cancelled: number
  readonly byKind: Readonly<Record<string, number>>
}

export interface JobHandlerContext {
  readonly jobId: string
  readonly tenant: string
  readonly user: string
  readonly input: string | null
  readonly signal: AbortSignal
  /** 标记阶段进入并上报阶段内进度；完成后调用 `done`。 */
  progress(stageKey: string, percent: number, message?: string): Promise<void>
  done(stageKey: string, message?: string): Promise<void>
  log(level: JobLogLevel, message: string, data?: unknown): Promise<void>
}

export interface JobHandler {
  readonly kind: string
  readonly title?: string
  readonly stages?: readonly JobStageDefinition[]
  run(input: string | null, context: JobHandlerContext): Promise<unknown>
}

export interface JobStore {
  save(job: JobSnapshot): Promise<void>
  get(tenant: string, id: string): Promise<JobSnapshot | null>
  list(tenant: string, filter?: JobFilter): Promise<JobSnapshot[]>
  delete(tenant: string, id: string): Promise<void>
  saveInput(tenant: string, id: string, input: string, ttlMs: number): Promise<void>
  getInput(tenant: string, id: string): Promise<string | null>
}

export type JobLifecycleEvent = 'created' | 'started' | 'succeeded' | 'failed' | 'cancelled'

export interface JobLifecycle {
  readonly event: JobLifecycleEvent
  readonly job: JobSnapshot
}
