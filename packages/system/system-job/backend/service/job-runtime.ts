/**
 * 全局异步任务运行时。
 *
 * 职责只有四件事：
 * 1. 按 `kind` 注册 handler，创建 queued 任务并异步执行；
 * 2. 维护阶段、总进度、日志、结果与错误，形成可轮询/订阅的快照；
 * 3. 支持取消、并发上限、TTL 与生命周期事件（供操作日志使用）；
 * 4. 不绑定数据库、不绑定 HTTP、不绑定 Vue —— 存储由 `JobStore` 注入。
 *
 * 大体积输入（例如 CAD DXF）走 `saveInput`，快照里只留 `hasInput`，避免列表/轮询
 * 每次都把 MB 级内容带出来。
 */
import { randomUUID } from 'node:crypto'
import type {
  JobCreateInput,
  JobFilter,
  JobHandler,
  JobHandlerContext,
  JobLifecycle,
  JobLifecycleEvent,
  JobLog,
  JobLogLevel,
  JobMetrics,
  JobSnapshot,
  JobStage,
  JobStageDefinition,
  JobStatus,
  JobStore,
} from '../../shared/contract.ts'

const DEFAULT_TTL_MS = 60 * 60 * 1000
const DEFAULT_INPUT_TTL_MS = 30 * 60 * 1000
const MAX_LOGS = 200
const DEFAULT_CONCURRENCY = 2

export interface JobRuntimeOptions {
  concurrency?: number
  now?: () => number
  idFactory?: () => string
  defaultTtlMs?: number
  defaultInputTtlMs?: number
  onLifecycle?: (lifecycle: JobLifecycle) => void | Promise<void>
}

interface QueuedJob {
  readonly tenant: string
  readonly id: string
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(100, Math.max(0, Math.floor(value)))
}

function overallPercent(stages: readonly JobStage[]): number {
  if (stages.length === 0) return 0
  const done = stages.filter((stage) => stage.status === 'succeeded' || stage.status === 'skipped').length
  const running = stages.find((stage) => stage.status === 'running')
  const current = running ? running.percent / 100 : 0
  return Math.min(99, Math.floor(((done + current) / stages.length) * 100))
}

function stagesOf(definitions: readonly JobStageDefinition[]): JobStage[] {
  return definitions.map((definition) => ({
    key: definition.key,
    title: definition.title,
    status: 'pending',
    percent: 0,
    startedAt: null,
    finishedAt: null,
    message: null
  }))
}

function replaceStage(stages: readonly JobStage[], key: string, patch: Partial<JobStage>): JobStage[] {
  return stages.map((stage) => stage.key === key ? { ...stage, ...patch } : stage)
}

function settleStages(
  stages: readonly JobStage[],
  final: 'succeeded' | 'failed' | 'cancelled',
  now: number
): JobStage[] {
  return stages.map((stage) => {
    if (stage.status === 'succeeded' || stage.status === 'skipped' || stage.status === 'failed') return stage
    if (final === 'succeeded') {
      return { ...stage, status: 'succeeded', percent: 100, finishedAt: stage.finishedAt ?? now }
    }
    if (final === 'failed' && stage.status === 'running') {
      return { ...stage, status: 'failed', finishedAt: stage.finishedAt ?? now }
    }
    return { ...stage, status: 'skipped', finishedAt: stage.finishedAt ?? now }
  })
}

export class JobRuntime {
  private readonly handlers = new Map<string, JobHandler>()
  private readonly queue: QueuedJob[] = []
  private readonly controllers = new Map<string, AbortController>()
  private readonly listeners = new Set<(job: JobSnapshot) => void>()
  private readonly concurrency: number
  private readonly now: () => number
  private readonly idFactory: () => string
  private readonly defaultTtlMs: number
  private readonly defaultInputTtlMs: number
  private readonly onLifecycle: ((lifecycle: JobLifecycle) => void | Promise<void>) | undefined
  private active = 0
  private pumping = false

  constructor(private readonly store: JobStore, options: JobRuntimeOptions = {}) {
    this.concurrency = Math.max(1, Math.floor(options.concurrency ?? DEFAULT_CONCURRENCY))
    this.now = options.now ?? Date.now
    this.idFactory = options.idFactory ?? (() => `job-${randomUUID()}`)
    this.defaultTtlMs = options.defaultTtlMs ?? DEFAULT_TTL_MS
    this.defaultInputTtlMs = options.defaultInputTtlMs ?? DEFAULT_INPUT_TTL_MS
    this.onLifecycle = options.onLifecycle
  }

  register(handler: JobHandler): () => void {
    if (this.handlers.has(handler.kind)) throw new Error(`任务类型已注册：${handler.kind}`)
    this.handlers.set(handler.kind, handler)
    return () => {
      if (this.handlers.get(handler.kind) === handler) this.handlers.delete(handler.kind)
    }
  }

  async create(input: JobCreateInput): Promise<JobSnapshot> {
    const handler = this.handlers.get(input.kind)
    if (!handler) throw new Error(`未注册任务类型：${input.kind}`)
    if (input.title.trim() === '') throw new Error('任务标题不能为空')
    const createdAt = this.now()
    const id = this.idFactory()
    const stages = stagesOf(input.stages ?? handler.stages ?? [{ key: 'run', title: '执行' }])
    const job: JobSnapshot = {
      id,
      kind: input.kind,
      title: input.title.trim(),
      owner: input.owner,
      tenant: input.tenant,
      user: input.user,
      status: 'queued',
      percent: 0,
      stage: null,
      message: '等待执行',
      createdAt,
      startedAt: null,
      finishedAt: null,
      updatedAt: createdAt,
      expiresAt: createdAt + (input.ttlMs ?? this.defaultTtlMs),
      stages,
      logs: [],
      hasInput: input.input !== undefined,
      ...(input.metadata === undefined ? {} : { metadata: input.metadata })
    }
    await this.store.save(job)
    if (input.input !== undefined) {
      await this.store.saveInput(input.tenant, id, input.input, input.inputTtlMs ?? this.defaultInputTtlMs)
    }
    this.emit(job)
    await this.lifecycle('created', job)
    this.queue.push({ tenant: input.tenant, id })
    this.pump()
    return job
  }

  async get(tenant: string, id: string): Promise<JobSnapshot | null> {
    return await this.store.get(tenant, id)
  }

  async list(tenant: string, filter: JobFilter = {}): Promise<JobSnapshot[]> {
    return await this.store.list(tenant, filter)
  }

  async metrics(tenant: string): Promise<JobMetrics> {
    const jobs = await this.store.list(tenant, { limit: 1000 })
    const byKind: Record<string, number> = {}
    const counts = { queued: 0, running: 0, succeeded: 0, failed: 0, cancelled: 0 }
    for (const job of jobs) {
      counts[job.status] += 1
      byKind[job.kind] = (byKind[job.kind] ?? 0) + 1
    }
    return { total: jobs.length, ...counts, byKind }
  }

  async cancel(tenant: string, id: string): Promise<boolean> {
    const job = await this.store.get(tenant, id)
    if (!job) return false
    if (job.status === 'succeeded' || job.status === 'failed' || job.status === 'cancelled') return false
    const queuedIndex = this.queue.findIndex((item) => item.tenant === tenant && item.id === id)
    if (queuedIndex >= 0) {
      this.queue.splice(queuedIndex, 1)
      const next: JobSnapshot = {
        ...job,
        status: 'cancelled',
        message: '已取消',
        finishedAt: this.now(),
        updatedAt: this.now(),
        stages: settleStages(job.stages, 'cancelled', this.now())
      }
      await this.store.save(next)
      this.emit(next)
      await this.lifecycle('cancelled', next)
      return true
    }
    const controller = this.controllers.get(id)
    if (!controller) return false
    controller.abort()
    return true
  }

  subscribe(listener: (job: JobSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private pump(): void {
    if (this.pumping) return
    this.pumping = true
    try {
      while (this.active < this.concurrency && this.queue.length > 0) {
        const next = this.queue.shift()!
        this.active += 1
        void this.run(next).finally(() => {
          this.active -= 1
          this.pump()
        })
      }
    } finally {
      this.pumping = false
    }
  }

  private async run(queued: QueuedJob): Promise<void> {
    const job = await this.store.get(queued.tenant, queued.id)
    if (!job || job.status !== 'queued') return
    const handler = this.handlers.get(job.kind)
    if (!handler) {
      await this.fail(job, { code: 'HANDLER_MISSING', message: `未注册任务类型：${job.kind}` })
      return
    }
    const controller = new AbortController()
    this.controllers.set(job.id, controller)
    let current = await this.start(job)
    try {
      const input = job.hasInput ? await this.store.getInput(job.tenant, job.id) : null
      const context = this.contextOf(current, input, controller, (next) => {
        current = next
      })
      const result = await handler.run(input, context)
      await this.succeed(current, result)
    } catch (error) {
      if (controller.signal.aborted) {
        const cancelled: JobSnapshot = {
          ...current,
          status: 'cancelled',
          message: '已取消',
          finishedAt: this.now(),
          updatedAt: this.now(),
          stages: settleStages(current.stages, 'cancelled', this.now())
        }
        await this.store.save(cancelled)
        this.emit(cancelled)
        await this.lifecycle('cancelled', cancelled)
      } else {
        await this.fail(current, {
          code: 'JOB_FAILED',
          message: error instanceof Error ? error.message : String(error)
        })
      }
    } finally {
      this.controllers.delete(job.id)
    }
  }

  private async start(job: JobSnapshot): Promise<JobSnapshot> {
    const now = this.now()
    const stages = job.stages.map((stage, index) => index === 0
      ? { ...stage, status: 'running' as const, startedAt: now }
      : stage)
    const next: JobSnapshot = {
      ...job,
      status: 'running',
      stage: stages[0]?.key ?? null,
      message: stages[0]?.title ?? '执行中',
      startedAt: now,
      updatedAt: now,
      stages
    }
    await this.store.save(next)
    this.emit(next)
    await this.lifecycle('started', next)
    return next
  }

  private async succeed(job: JobSnapshot, result: unknown): Promise<void> {
    const now = this.now()
    const next: JobSnapshot = {
      ...job,
      status: 'succeeded',
      percent: 100,
      stage: null,
      message: '已完成',
      finishedAt: now,
      updatedAt: now,
      stages: settleStages(job.stages, 'succeeded', now),
      ...(result === undefined ? {} : { result })
    }
    await this.store.save(next)
    this.emit(next)
    await this.lifecycle('succeeded', next)
  }

  private async fail(job: JobSnapshot, error: { code: string; message: string }): Promise<void> {
    const now = this.now()
    const next: JobSnapshot = {
      ...job,
      status: 'failed',
      message: error.message,
      finishedAt: now,
      updatedAt: now,
      stages: settleStages(job.stages, 'failed', now),
      error
    }
    await this.store.save(next)
    this.emit(next)
    await this.lifecycle('failed', next)
  }

  private contextOf(
    initial: JobSnapshot,
    input: string | null,
    controller: AbortController,
    replace: (job: JobSnapshot) => void
  ): JobHandlerContext {
    let current = initial
    const update = async (mutate: (job: JobSnapshot) => JobSnapshot): Promise<void> => {
      current = mutate(current)
      replace(current)
      await this.store.save(current)
      this.emit(current)
    }
    const progress = async (stageKey: string, percent: number, message?: string): Promise<void> => {
      const index = current.stages.findIndex((stage) => stage.key === stageKey)
      if (index < 0) throw new Error(`未知任务阶段：${stageKey}`)
      const now = this.now()
      const nextStages = current.stages.map((stage, stageIndex) => {
        if (stageIndex < index && stage.status !== 'succeeded' && stage.status !== 'skipped') {
          return { ...stage, status: 'succeeded' as const, percent: 100, finishedAt: stage.finishedAt ?? now }
        }
        if (stageIndex === index) {
          return {
            ...stage,
            status: 'running' as const,
            percent: clampPercent(percent),
            startedAt: stage.startedAt ?? now,
            ...(message === undefined ? {} : { message })
          }
        }
        return stage
      })
      await update((job) => ({
        ...job,
        stage: stageKey,
        percent: overallPercent(nextStages),
        message: message ?? job.message,
        updatedAt: now,
        stages: nextStages
      }))
    }
    const done = async (stageKey: string, message?: string): Promise<void> => {
      await progress(stageKey, 100, message)
      const now = this.now()
      const nextStages = replaceStage(current.stages, stageKey, {
        status: 'succeeded',
        percent: 100,
        finishedAt: now,
        ...(message === undefined ? {} : { message })
      })
      await update((job) => ({
        ...job,
        percent: overallPercent(nextStages),
        updatedAt: now,
        stages: nextStages
      }))
    }
    const log = async (level: JobLogLevel, message: string, data?: unknown): Promise<void> => {
      const entry: JobLog = {
        at: this.now(),
        level,
        message,
        ...(data === undefined ? {} : { data })
      }
      await update((job) => ({
        ...job,
        updatedAt: entry.at,
        logs: [...job.logs, entry].slice(-MAX_LOGS)
      }))
    }
    return {
      jobId: initial.id,
      tenant: initial.tenant,
      user: initial.user,
      input,
      signal: controller.signal,
      progress,
      done,
      log
    }
  }

  private emit(job: JobSnapshot): void {
    for (const listener of this.listeners) {
      try {
        listener(job)
      } catch (error) {
        console.warn('任务订阅回调失败', error)
      }
    }
  }

  private async lifecycle(event: JobLifecycleEvent, job: JobSnapshot): Promise<void> {
    if (!this.onLifecycle) return
    try {
      await this.onLifecycle({ event, job })
    } catch (error) {
      console.warn('任务生命周期回调失败', error)
    }
  }
}

export function activeStatus(status: JobStatus): boolean {
  return status === 'queued' || status === 'running'
}
