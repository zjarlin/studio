/**
 * 进程内调度器。支持两类写法：
 *   - 标准五段 cron：`0 9-17 * * 1-5`、步长写法（斜杠 + 数字）
 *   - 别名与间隔：`@hourly` / `@daily` / `@every 90`（秒）
 *
 * 不用 `Bun.cron`：它注册到 OS 调度器（launchd / crontab），进程挂了还会继续触发，
 * 对「平台里的一条 val」来说边界太宽。这里要的是宿主活着才跑。
 */

const ALIASES: Record<string, string> = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
}

export type Schedule =
  | { kind: 'cron'; expression: string }
  | { kind: 'interval'; seconds: number }

/** 解析为一个规范化调度。无法解析时抛错，由调用方转成 400。 */
export function parseSchedule(input: string): Schedule {
  const text = input.trim()
  if (text === '') throw new Error('调度表达式不能为空')

  const aliased = ALIASES[text.toLowerCase()]
  if (aliased) return { kind: 'cron', expression: aliased }

  const every = /^@every\s+(\d+)$/i.exec(text)
  if (every) {
    const seconds = Number(every[1])
    if (!Number.isFinite(seconds) || seconds < 5) throw new Error('@every 的秒数不能小于 5')
    return { kind: 'interval', seconds }
  }

  const fields = text.split(/\s+/)
  if (fields.length !== 5) throw new Error(`非法调度：${input}（需要五段 cron 或 @every 秒数）`)
  for (const field of fields) assertField(field, input)
  return { kind: 'cron', expression: fields.join(' ') }
}

function assertField(field: string, original: string): void {
  if (!/^(\*|\d+|\d+-\d+|\*\/\d+|\d+(,\d+)*)$/.test(field)) {
    throw new Error(`非法调度：${original}（字段 ${field} 不合法）`)
  }
}

export function matchesCron(expression: string, at: Date): boolean {
  const fields = expression.split(/\s+/)
  if (fields.length !== 5) return false
  const values = [at.getMinutes(), at.getHours(), at.getDate(), at.getMonth() + 1, at.getDay()]
  return fields.every((field, index) => {
    const value = values[index]
    if (value === undefined) return false
    return field.split(',').some((part) => matchPart(part, value))
  })
}

function matchPart(part: string, value: number): boolean {
  if (part === '*') return true
  const step = /^\*\/(\d+)$/.exec(part)
  if (step) {
    const size = Number(step[1])
    return size > 0 && value % size === 0
  }
  const range = /^(\d+)-(\d+)$/.exec(part)
  if (range) {
    const from = Number(range[1])
    const to = Number(range[2])
    return value >= from && value <= to
  }
  return Number(part) === value
}

interface Job {
  schedule: Schedule
  run: () => void | Promise<void>
  /** interval 型上次触发时间 */
  lastFired: number
}

export class Scheduler {
  readonly #jobs = new Map<string, Job>()
  #tick: ReturnType<typeof setInterval> | undefined

  upsert(key: string, schedule: Schedule, run: () => void | Promise<void>): void {
    this.#jobs.set(key, { schedule, run, lastFired: 0 })
  }

  remove(key: string): void {
    this.#jobs.delete(key)
  }

  clear(): void {
    this.#jobs.clear()
  }

  /**
   * 每秒扫一次：cron 按「分钟」去重，interval 按上次触发时间算差。
   * 不能用 60s 的定时器——`@every 5` 会被拖成一分钟一次。
   */
  start(): void {
    if (this.#tick) return
    this.#tick = setInterval(() => this.tickNow(), 1_000)
  }

  stop(): void {
    if (this.#tick) clearInterval(this.#tick)
    this.#tick = undefined
  }

  /** 立刻检查一次。测试与手动触发用。 */
  tickNow(at = new Date(), nowMs = Date.now()): void {
    const minute = Math.floor(nowMs / 60_000)
    for (const job of this.#jobs.values()) {
      const due =
        job.schedule.kind === 'cron'
          ? matchesCron(job.schedule.expression, at) && Math.floor(job.lastFired / 60_000) !== minute
          : nowMs - job.lastFired >= job.schedule.seconds * 1000
      if (!due) continue
      job.lastFired = nowMs
      // 同步调用（而不是丢 microtask），让「触发」在 tick 返回前就发生，测试和日志顺序都可预期。
      try {
        const result = job.run()
        if (result && typeof (result as Promise<void>).catch === 'function') {
          void (result as Promise<void>).catch(() => undefined)
        }
      } catch {
        // 单个 job 抛错不该打断整轮 tick
      }
    }
  }
}
