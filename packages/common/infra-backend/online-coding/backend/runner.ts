import { Worker } from 'node:worker_threads'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { ExecuteOutcome, LogLevel, WorkerInput, WorkerOutput } from '../shared/contract.ts'

/** Worker 入口的解析基准：走 import.meta.url，不依赖宿主 cwd。 */
export function workerEntryUrl(): URL {
  return new URL('./worker-entry.ts', import.meta.url)
}

/** 把某个版本的用户代码落盘。同版本重复调用幂等。 */
export async function materialize(
  dataDir: string,
  valId: string,
  revision: number,
  code: string,
): Promise<string> {
  const file = join(dataDir, 'code', valId, `${revision}.ts`)
  await mkdir(join(dataDir, 'code', valId), { recursive: true })
  await Bun.write(file, code)
  return file
}

/** 每个 val 一个 SQLite 文件，位于 dataDir/vals-db/<id>.sqlite。 */
export function sqlitePathOf(dataDir: string, valId: string): string {
  return join(dataDir, 'vals-db', `${valId}.sqlite`)
}

export async function ensureSqliteDir(dataDir: string): Promise<void> {
  await mkdir(join(dataDir, 'vals-db'), { recursive: true })
}

/**
 * 在宿主侧把某个 val 的库文件准备好：建库、开 WAL、设 busy_timeout。
 * WAL 是写进库文件头的持久属性，只需成功设置一次；放在宿主做是为了避免
 * 每次执行都在 worker 里抢独占锁（并发跑同一个 val 时会 SQLITE_BUSY）。
 */
export async function initValDatabase(dataDir: string, valId: string): Promise<void> {
  await ensureSqliteDir(dataDir)
  const { Database } = await import('bun:sqlite')
  const db = new Database(sqlitePathOf(dataDir, valId), { create: true })
  try {
    db.run('PRAGMA busy_timeout = 5000')
    db.run('PRAGMA journal_mode = WAL')
  } finally {
    db.close()
  }
}

export interface RunInput {
  entry: string
  dataDir: string
  valId: string
  valName: string
  env: Record<string, string>
  request?: WorkerInput['request']
}

export interface RunResult {
  outcome: ExecuteOutcome | null
  logs: Array<{ level: LogLevel; message: string }>
}

/**
 * 启动一个 Worker 执行一次，收集日志与结果，然后销毁。
 * 超时直接 terminate —— 用户代码里的死循环不会拖住宿主。
 */
export async function runOnce(
  input: RunInput,
  mode: 'http' | 'cron',
  timeoutMs: number,
): Promise<RunResult> {
  await initValDatabase(input.dataDir, input.valId) // 建库 + WAL，worker 里不用再抢锁

  // 手动运行时没有真实请求，合成一个最小的 GET，让 http 型也能直接跑。
  const request: WorkerInput['request'] =
    input.request ??
    (mode === 'http'
      ? { url: `http://localhost/v/${input.valId}`, method: 'GET', headers: {}, body: '' }
      : undefined)

  const workerData: WorkerInput = {
    entry: input.entry,
    mode,
    request,
    context: {
      valId: input.valId,
      valName: input.valName,
      sqlitePath: sqlitePathOf(input.dataDir, input.valId),
      env: input.env,
    },
  }

  const worker = new Worker(workerEntryUrl(), { workerData })
  const logs: Array<{ level: LogLevel; message: string }> = []

  const finished = new Promise<WorkerOutput>((resolve, reject) => {
    worker.on('message', (message: WorkerOutput) => {
      if (message.type === 'log') {
        logs.push({ level: message.level, message: message.message })
        return
      }
      resolve(message)
    })
    worker.on('error', (error) => reject(error))
    worker.on('exit', (code) => {
      if (code !== 0) reject(new Error(`worker 异常退出，code=${code}`))
    })
  })

  let killed = false
  const kill = (): void => {
    if (killed) return
    killed = true
    // 忙循环里 terminate() 可能阻塞数秒才真正结束线程，不能 await 把调用方一起拖住。
    void worker.terminate().catch(() => undefined)
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      kill()
      reject(new Error(`执行超时（>${timeoutMs}ms），已终止`))
    }, timeoutMs)
  })

  try {
    const output = await Promise.race([finished, timeout])
    if (output.type === 'failed') throw new Error(output.error)
    if (output.type === 'response') return { outcome: output.outcome, logs }
    if (output.type === 'done') return { outcome: null, logs }
    throw new Error(`意外的 worker 消息：${output.type}`)
  } finally {
    if (timer) clearTimeout(timer)
    if (killed) {
      // 已经被超时 kill 过，结束动作还在后台跑，别让调用方再等。
      void worker.terminate().catch(() => undefined)
    } else {
      // 正常路径等它退出，保证库连接已释放、同一 val 的下一次执行不会撞锁。
      await worker.terminate().catch(() => undefined)
    }
  }
}
