import { parentPort, workerData } from 'node:worker_threads'
import { pathToFileURL } from 'node:url'
import { Database } from 'bun:sqlite'
import type { SqlApi, ValContext, WorkerInput, WorkerOutput } from '../shared/contract.ts'

const channel = parentPort
if (!channel) throw new Error('worker-entry.ts 必须作为 worker thread 启动')
const port = channel

const input = workerData as WorkerInput

function send(message: WorkerOutput): void {
  port.postMessage(message)
}

/** 任意值 → 一行可读文本。避免把不可克隆对象直接 postMessage。 */
function describe(value: unknown): string {
  if (typeof value === 'string') return value
  if (value instanceof Error) return `${value.name}: ${value.message}`
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function createSql(path: string): { api: SqlApi; close: () => void } {
  const db = new Database(path, { create: true })
  // journal_mode / 建库由宿主在 runOnce 里做完；这里只等锁，不抢独占。
  db.run('PRAGMA busy_timeout = 5000')
  const api: SqlApi = {
    run: (sql, ...params) => {
      db.query(sql).run(...(params as never[]))
    },
    all: <T,>(sql: string, ...params: unknown[]) =>
      db.query(sql).all(...(params as never[])) as T[],
    get: <T,>(sql: string, ...params: unknown[]) =>
      (db.query(sql).get(...(params as never[])) ?? null) as T | null,
  }
  return { api, close: () => db.close() }
}

async function loadDefault(entry: string): Promise<unknown> {
  const module = (await import(pathToFileURL(entry).href)) as Record<string, unknown>
  return module.default ?? module
}

function buildContext(sql: SqlApi): ValContext {
  return {
    log: (...args: unknown[]) => send({ type: 'log', level: 'info', message: args.map(describe).join(' ') }),
    sql,
    env: input.context.env,
    val: { id: input.context.valId, name: input.context.valName },
  }
}

async function runHttp(sql: SqlApi): Promise<void> {
  const handler = await loadDefault(input.entry)
  if (typeof handler !== 'function') {
    throw new Error('http 型 val 必须默认导出 (request, context) => Response')
  }
  const request = input.request
  if (!request) throw new Error('缺少 request')

  const init: RequestInit = { method: request.method, headers: request.headers }
  if (request.method !== 'GET' && request.method !== 'HEAD' && request.body !== '') {
    init.body = request.body
  }
  const response = await (handler as (req: Request, ctx: ValContext) => Response | Promise<Response>)(
    new Request(request.url, init),
    buildContext(sql),
  )
  if (!(response instanceof Response)) {
    throw new Error('返回值必须是 Response')
  }
  const headers: Record<string, string> = {}
  response.headers.forEach((value, key) => {
    headers[key] = value
  })
  send({ type: 'response', outcome: { status: response.status, headers, body: await response.text() } })
}

async function runCron(sql: SqlApi): Promise<void> {
  const handler = await loadDefault(input.entry)
  if (typeof handler !== 'function') {
    throw new Error('cron 型 val 必须默认导出一个 async (context) => void 函数')
  }
  await (handler as (ctx: ValContext) => void | Promise<void>)(buildContext(sql))
  send({ type: 'done' })
}

process.on('uncaughtException', (error) => {
  send({ type: 'failed', error: describe(error) })
  process.exit(1)
})
process.on('unhandledRejection', (reason) => {
  send({ type: 'failed', error: describe(reason) })
})

const { api, close } = createSql(input.context.sqlitePath)
try {
  if (input.mode === 'http') await runHttp(api)
  else await runCron(api)
} catch (error) {
  send({ type: 'failed', error: describe(error) })
} finally {
  close()
}
