import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { OnlineCodingOptions, Val } from '../shared/contract.ts'
import { createHandler } from './http.ts'
import { ensureSqliteDir, materialize, runOnce } from './runner.ts'
import { parseSchedule, Scheduler } from './scheduler.ts'
import { ValStore } from './store.ts'

export interface RunOutcome {
  status: number
  headers: Record<string, string>
  body: string
}

export interface OnlineCoding {
  readonly store: ValStore
  /** 纯 request → response，端口由宿主决定 */
  readonly handle: (request: Request) => Promise<Response>
  /** 恢复所有启用的 cron */
  restore: () => Promise<void>
  /** 手动执行一次，http / cron 都可以 */
  run: (valId: string, request?: Request) => Promise<RunOutcome>
  /** 保存后重挂调度 */
  refreshSchedule: (valId: string) => void
  close: () => Promise<void>
}

export function createOnlineCoding(options: OnlineCodingOptions): OnlineCoding {
  const timeoutMs = options.timeoutMs ?? 10_000
  const now = options.now ?? (() => Date.now())
  // 平台库的父目录先建好，否则 sqlite 连文件都开不出来（SQLITE_CANTOPEN）。
  if (options.dbPath !== ':memory:') mkdirSync(dirname(options.dbPath), { recursive: true })
  const store = new ValStore(options.dbPath, { now, logRetention: options.logRetention })
  const scheduler = new Scheduler()

  let prepared: Promise<void> | null = null
  const prepare = (): Promise<void> => {
    prepared ??= ensureSqliteDir(options.dataDir)
    return prepared
  }

  async function execute(val: Val, request?: Request): Promise<RunOutcome> {
    await prepare()
    const revision = store.activeRevision(val.id)
    if (!revision) throw new Error(`val 没有可用版本：${val.id}`)

    const entry = await materialize(options.dataDir, val.id, revision.revision, revision.code)
    const env = store.secretsOf(val.id)

    const payload = request
      ? {
          url: request.url,
          method: request.method,
          headers: Object.fromEntries(request.headers) as Record<string, string>,
          body: request.method === 'GET' || request.method === 'HEAD' ? '' : await request.text(),
        }
      : undefined

    const result = await runOnce(
      { entry, dataDir: options.dataDir, valId: val.id, valName: val.name, env, request: payload },
      val.trigger === 'cron' ? 'cron' : 'http',
      timeoutMs,
    )

    for (const line of result.logs) {
      store.appendLog(val.id, val.revision, line.level, line.message)
    }

    if (result.outcome) {
      store.appendLog(val.id, val.revision, 'info', `执行完成 status=${result.outcome.status}`)
      return result.outcome
    }
    store.appendLog(val.id, val.revision, 'info', '定时执行完成')
    return { status: 200, headers: { 'content-type': 'application/json' }, body: '{"ok":true}' }
  }

  async function run(valId: string, request?: Request): Promise<RunOutcome> {
    const val = store.get(valId)
    if (!val) throw new Error(`val 不存在：${valId}`)
    try {
      return await execute(val, request)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      store.appendLog(valId, val.revision, 'error', message)
      throw error
    }
  }

  function refreshSchedule(valId: string): void {
    scheduler.remove(valId)
    const val = store.get(valId)
    if (!val || !val.enabled || val.trigger !== 'cron' || !val.schedule) return

    let schedule: ReturnType<typeof parseSchedule>
    try {
      schedule = parseSchedule(val.schedule)
    } catch {
      store.appendLog(valId, val.revision, 'error', `调度表达式无法解析，已停用：${val.schedule}`)
      return
    }

    scheduler.upsert(valId, schedule, async () => {
      try {
        await run(valId)
      } catch {
        // 错误已在 run 内落日志
      }
    })
  }

  const handle = createHandler({ store, options, run, refreshSchedule })

  async function restore(): Promise<void> {
    await prepare()
    for (const val of store.list()) refreshSchedule(val.id)
    scheduler.start()
  }

  return {
    store,
    handle,
    restore,
    run,
    refreshSchedule,
    async close(): Promise<void> {
      scheduler.stop()
      store.close()
    },
  }
}

export * from '../shared/contract.ts'
export { ValStore } from './store.ts'
export { parseSchedule, matchesCron } from './scheduler.ts'
export { materialize, runOnce, sqlitePathOf } from './runner.ts'
