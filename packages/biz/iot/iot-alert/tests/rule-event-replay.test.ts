/**
 * 已提交事件补扫：持久派发标记、晚提交发现、失败重试与环形轮转。
 *
 * 这里用内存行集合模拟 `iot_observed_event`，只替换数据库的查询/标记写回；
 * 派发器也是记录器。实体映射、真实 SQL 与方言投影由
 * `iot-device/backend/tests/rule-event-replay-sqljs.test.ts` 用 sql.js 钉住，
 * 真实 PostgreSQL identity 晚提交由 backend-ts 的 PG 用例覆盖。
 */
import { describe, expect, test } from 'bun:test'
import type { Db, QueryPort } from '@zjarlin/grm-db/backend'
import type { RuleEventDispatchResult, RuleObservedEvent } from '../backend/service/rule-event-dispatcher.ts'
import { RuleEventReplayScanner } from '../backend/service/rule-event-replay.ts'

/** 记录每次派发收到的完整事件；返回固定结果，便于断言补扫传了什么。 */
class RecordingDispatcher {
  readonly batches: RuleObservedEvent[][] = []
  readonly results: RuleEventDispatchResult[] = []
  fail = false
  resultOverride: RuleEventDispatchResult | null = null

  async replayObserved(events: readonly RuleObservedEvent[]): Promise<RuleEventDispatchResult> {
    if (this.fail) throw new Error('派发失败')
    this.batches.push([...events])
    return this.results.shift() ?? this.resultOverride ?? {
      scanned: events.length,
      executed: events.length,
      failed: 0,
    }
  }
}

interface FakeRow extends Record<string, unknown> {
  ruleDispatchedAt: string | number | null
}

interface FakeDb {
  readonly db: Db
  readonly rows: FakeRow[]
  readonly calls: Array<{ where: unknown; limit: number }>
  readonly marks: string[]
}

/** 最小条件解释器：`isNull` / `oneOf(id)` filter 与可选的 `id > afterId` where。 */
function pendingMatches(
  filters: readonly unknown[] | undefined,
  where: unknown,
  row: FakeRow,
): boolean {
  let pending: boolean | undefined
  let ids: readonly string[] | undefined
  for (const raw of filters ?? []) {
    const filter = raw as { kind?: string; property?: string; value?: unknown }
    if (filter.kind === 'isNull' && filter.property === 'ruleDispatchedAt') {
      pending = true
      continue
    }
    if (filter.kind === 'oneOf' && filter.property === 'id' && Array.isArray(filter.value)) {
      ids = filter.value.map(String)
      continue
    }
    throw new Error(`测试桩不认识补扫 filters：${JSON.stringify(filters)}`)
  }
  if (pending === true && row.ruleDispatchedAt !== null) return false
  if (ids !== undefined && !ids.includes(String(row.id))) return false
  if (where === undefined) return true
  if (typeof where !== 'function') throw new Error('补扫的 where 不是条件构造器')
  const table = {
    id: {
      gt(value: unknown) {
        return { kind: 'gt' as const, value }
      },
    },
  }
  const predicate = (where as (target: typeof table) => unknown)(table) as
    { kind: 'gt'; value: unknown }
  if (predicate.kind !== 'gt') throw new Error(`不认识的补扫 where：${JSON.stringify(predicate)}`)
  return compareDecimalIds(String(row.id), String(predicate.value)) > 0
}

/**
 * 以「未派发标记」为权威判据的内存库。
 *
 * 读取时按 `rule_dispatched_at IS NULL` 与可选 `id > afterId` 过滤，标记写回后
 * 后续轮不再返回同一行。编号按十进制字符串比较，全程不经过 Number。
 */
function dbOf(input: ReadonlyArray<Record<string, unknown>>): FakeDb {
  const rows: FakeRow[] = input.map((row) => ({
    ...row,
    ruleDispatchedAt: row.ruleDispatchedAt ?? null,
  })) as FakeRow[]
  const calls: Array<{ where: unknown; limit: number }> = []
  const marks: string[] = []
  const port = {
    async range(options: { filters?: readonly unknown[]; where?: unknown; limit: number }) {
      calls.push({ where: options.where, limit: options.limit })
      const candidates = rows.filter((row) => pendingMatches(options.filters, options.where, row))
      return candidates
        .sort((left, right) => compareDecimalIds(String(left.id), String(right.id)))
        .slice(0, options.limit) as never
    },
  } as unknown as QueryPort<Record<string, unknown>>
  const db = {
    dialect: () => 'sqlite' as const,
    connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
    queries: () => port,
    async query(text: string, params: readonly unknown[] = []) {
      const id = String(params[1] ?? '')
      const row = rows.find((candidate) => String(candidate.id) === id)
      if (/UPDATE iot_observed_event SET rule_dispatched_at/.test(text) && row?.ruleDispatchedAt === null) {
        row.ruleDispatchedAt = params[0] as string | number
        marks.push(id)
        return { rows: [], rowCount: 1 }
      }
      return { rows: [], rowCount: 0 }
    },
  } as unknown as Db
  return { db, rows, calls, marks }
}

const ROWS: ReadonlyArray<Record<string, unknown>> = [
  {
    id: '9007199254740993',
    deviceNodeId: '3001',
    tenantId: '7',
    interactionKey: 'alarm',
    source: 'opcua',
    sourceChannel: null,
    // `queries()` 把 `readAs: 'text'` 的时间列投影成文本：SQLite 存整数毫秒，
    // 经 `cast(... as text)` 后到这里是十进制串，不是 number。
    sourceTime: '1900000000000',
    receivedAt: '1900000000100',
    data: '{"Severity":500,"Message":"泵过载"}',
  },
  {
    id: '9007199254740994',
    deviceNodeId: '3001',
    tenantId: null,
    interactionKey: 'high-pressure',
    source: 'POLLING',
    sourceChannel: null,
    sourceTime: null,
    receivedAt: '1900000000200',
    data: '21',
  },
]

describe('已提交事件补扫（持久派发标记）', () => {
  test('按未派发标记读取，编号与租户保持十进制文本，data 解析为对象', async () => {
    const dispatcher = new RecordingDispatcher()
    const fake = dbOf([
      ...ROWS,
      { ...ROWS[1]!, id: '9007199254740995', ruleDispatchedAt: 1 },
    ])
    const scanner = new RuleEventReplayScanner(fake.db, dispatcher as never)

    const result = await scanner.tick({ lookbackMillis: 60_000, batchSize: 10 })

    expect(result).toEqual({ scanned: 2, executed: 2, failed: 0, replayed: 2 })
    expect(dispatcher.batches.flat()).toEqual([
      {
        eventId: '9007199254740993',
        nodeId: '3001',
        deviceId: '',
        tenantId: '7',
        key: 'alarm',
        source: 'opcua',
        sourceTimeMillis: 1_900_000_000_000,
        receivedAtMillis: 1_900_000_000_100,
        data: { Severity: 500, Message: '泵过载' },
      },
      {
        eventId: '9007199254740994',
        nodeId: '3001',
        deviceId: '',
        tenantId: null,
        key: 'high-pressure',
        source: 'POLLING',
        sourceTimeMillis: null,
        receivedAtMillis: 1_900_000_000_200,
        data: 21,
      },
    ])
    expect(fake.marks).toEqual(['9007199254740993', '9007199254740994'])
    // 首轮从最小编号开始，未派发条件走结构化 filter，不需要 ID 下界谓词。
    expect(fake.calls[0]?.where).toBeUndefined()
  })

  test('首轮只看到较大编号，较小晚提交编号下一轮仍被发现', async () => {
    const fake = dbOf([ROWS[1]!])
    const dispatcher = new RecordingDispatcher()
    const scanner = new RuleEventReplayScanner(fake.db, dispatcher as never)
    const options = { lookbackMillis: 1, batchSize: 10 }

    await scanner.tick(options)
    // identity 101 先提交、100 后提交：持久标记让第二轮重新查询未派发集合。
    fake.rows.push({ ...ROWS[0]!, ruleDispatchedAt: null })
    const second = await scanner.tick(options)

    expect(second.replayed).toBe(1)
    expect(dispatcher.batches.flat().map((event) => event.eventId))
      .toEqual(['9007199254740994', '9007199254740993'])
  })

  test('新扫描器实例不靠进程内游标，仍从数据库发现未派发事件', async () => {
    const fake = dbOf(ROWS)
    const first = new RecordingDispatcher()
    await new RuleEventReplayScanner(fake.db, first as never)
      .tick({ lookbackMillis: 1, batchSize: 10 })
    fake.rows.push({ ...ROWS[0]!, id: '9007199254740992', ruleDispatchedAt: null })

    const second = new RecordingDispatcher()
    const result = await new RuleEventReplayScanner(fake.db, second as never)
      .tick({ lookbackMillis: 1, batchSize: 10 })

    expect(result.replayed).toBe(1)
    expect(second.batches.flat().map((event) => event.eventId)).toEqual(['9007199254740992'])
  })

  test('来源主题从数据库行进入派发事件，空值保持旧事件形状', async () => {
    const fake = dbOf([
      { ...ROWS[0]!, sourceChannel: 'plant/pump-1/alarm' },
      ROWS[1]!,
    ])
    const dispatcher = new RecordingDispatcher()
    const scanner = new RuleEventReplayScanner(fake.db, dispatcher as never)

    await scanner.tick({ lookbackMillis: 1, batchSize: 10 })

    const [withChannel, withoutChannel] = dispatcher.batches.flat()
    expect(withChannel).toMatchObject({ sourceChannel: 'plant/pump-1/alarm' })
    expect(withoutChannel).not.toHaveProperty('sourceChannel')
  })

  test('零命中也是完整评估并写标记，不永久留在补扫池', async () => {
    const fake = dbOf([ROWS[0]!])
    const dispatcher = new RecordingDispatcher()
    // 事件已读取，但当前没有匹配任何 EVENT 规则版本。
    dispatcher.results.push({ scanned: 0, executed: 0, failed: 0 })
    const scanner = new RuleEventReplayScanner(fake.db, dispatcher as never)
    const options = { lookbackMillis: 1, batchSize: 10 }

    const first = await scanner.tick(options)
    expect(first).toEqual({ scanned: 0, executed: 0, failed: 0, replayed: 1 })
    expect(fake.marks).toEqual([String(ROWS[0]!.id)])
    expect(fake.rows[0]?.ruleDispatchedAt).not.toBeNull()

    // 后续新发布的规则不会追溯执行这条已经结束的历史事件。
    const second = await scanner.tick(options)
    expect(second).toEqual({ scanned: 0, executed: 0, failed: 0, replayed: 0 })
    expect(dispatcher.batches).toHaveLength(1)
  })

  test('成功后才标记，第二轮不再返回已派发行', async () => {
    const fake = dbOf(ROWS)
    const dispatcher = new RecordingDispatcher()
    const scanner = new RuleEventReplayScanner(fake.db, dispatcher as never)
    const options = { lookbackMillis: 1, batchSize: 10 }

    await scanner.tick(options)
    const second = await scanner.tick(options)

    expect(second).toEqual({ scanned: 0, executed: 0, failed: 0, replayed: 0 })
    expect(fake.marks).toEqual(['9007199254740993', '9007199254740994'])
    expect(fake.rows.every((row) => row.ruleDispatchedAt !== null)).toBe(true)
  })

  test('失败与 deferred 不写标记，下一轮跨过窗口继续重试', async () => {
    const fake = dbOf(ROWS)
    const dispatcher = new RecordingDispatcher()
    dispatcher.results.push(
      { scanned: 1, executed: 0, failed: 1 },
      { scanned: 1, executed: 0, failed: 0, deferred: 1 },
    )
    const scanner = new RuleEventReplayScanner(fake.db, dispatcher as never)

    const first = await scanner.tick({ lookbackMillis: 1, batchSize: 10 })
    expect(first).toEqual({ scanned: 2, executed: 0, failed: 1, replayed: 2, deferred: 1 })
    expect(fake.marks).toEqual([])

    const retry = await scanner.tick({ lookbackMillis: 1, batchSize: 10 })
    expect(retry).toEqual({ scanned: 2, executed: 2, failed: 0, replayed: 2 })
    expect(fake.marks).toEqual(['9007199254740993', '9007199254740994'])
  })

  test('本地失败项已被其它实例完成时，重试通道不再派发之后发布的新规则', async () => {
    const fake = dbOf([ROWS[0]!])
    const dispatcher = new RecordingDispatcher()
    dispatcher.resultOverride = { scanned: 1, executed: 0, failed: 1 }
    const scanner = new RuleEventReplayScanner(fake.db, dispatcher as never)
    const options = { lookbackMillis: 1, batchSize: 10 }

    const first = await scanner.tick(options)
    expect(first.replayed).toBe(1)
    expect(dispatcher.batches).toHaveLength(1)

    // 另一个实例在 A 的下一轮之前成功派发；随后发布的新规则只能影响之后的事件。
    fake.rows[0]!.ruleDispatchedAt = 1
    dispatcher.resultOverride = { scanned: 1, executed: 1, failed: 0 }
    const second = await scanner.tick(options)

    expect(second).toEqual({ scanned: 0, executed: 0, failed: 0, replayed: 0 })
    expect(dispatcher.batches).toHaveLength(1)
    const pendingIds = (scanner as unknown as { pendingEventIds: Set<string> }).pendingEventIds
    expect(pendingIds.has(String(ROWS[0]!.id))).toBe(false)
  })

  test('首条永久失败时环形游标仍发现后续事件', async () => {
    const fake = dbOf([
      { ...ROWS[0]!, id: '1' },
      { ...ROWS[0]!, id: '2' },
      { ...ROWS[0]!, id: '3' },
    ])
    class FirstAlwaysFailsDispatcher {
      readonly calls: string[] = []
      async replayObserved(batch: readonly RuleObservedEvent[]): Promise<RuleEventDispatchResult> {
        const event = batch[0]!
        this.calls.push(event.eventId)
        return event.eventId === '1'
          ? { scanned: 1, executed: 0, failed: 1 }
          : { scanned: 1, executed: 1, failed: 0 }
      }
    }
    const dispatcher = new FirstAlwaysFailsDispatcher()
    const scanner = new RuleEventReplayScanner(fake.db, dispatcher as never)
    const options = { lookbackMillis: 1, batchSize: 1 }

    await scanner.tick(options)
    await scanner.tick(options)
    await scanner.tick(options)

    expect(dispatcher.calls).toContain('2')
    expect(dispatcher.calls).toContain('3')
    expect(fake.marks).toEqual(['2', '3'])
  })

  test('持续失败只保留容量上界内的热重试编号，淘汰后仍可从数据库重新发现', async () => {
    const fake = dbOf(
      Array.from({ length: 6 }, (_, index) => ({
        ...ROWS[0]!,
        id: String(10 + index),
        interactionKey: `always-fails-${index}`,
      })),
    )
    const dispatcher = new RecordingDispatcher()
    dispatcher.resultOverride = { scanned: 1, executed: 0, failed: 1 }
    const scanner = new RuleEventReplayScanner(fake.db, dispatcher as never)
    const options = { lookbackMillis: 1, batchSize: 2, retryCacheSize: 2 }
    const pendingIds = (scanner as unknown as { pendingEventIds: Set<string> }).pendingEventIds

    for (let index = 0; index < 8; index += 1) {
      await scanner.tick(options)
      expect(pendingIds.size).toBeLessThanOrEqual(2)
    }

    const calls = dispatcher.batches.flat().map((event) => event.eventId)
    // 被淘汰编号只离开热缓存；它仍是 NULL，后续发现轮必须再次派发。
    expect(new Set(calls)).toEqual(new Set(['10', '11', '12', '13', '14', '15']))
    expect(fake.marks).toEqual([])
    expect(fake.rows.every((row) => row.ruleDispatchedAt === null)).toBe(true)
  })

  test('持续满批达到上限后强制回绕，晚提交的小编号不会被新流量永久越过', async () => {
    const fake = dbOf(
      Array.from({ length: 18 }, (_, index) => ({
        ...ROWS[0]!,
        id: String(100 + index),
        interactionKey: `event-${index}`,
      })),
    )
    const dispatcher = new RecordingDispatcher()
    const scanner = new RuleEventReplayScanner(fake.db, dispatcher as never)
    const options = { lookbackMillis: 1, batchSize: 1 }

    await scanner.tick(options)
    // 游标已经越过 5，但高编号仍在持续提供满批，正常向后读取不会回到 5。
    fake.rows.push({ ...ROWS[0]!, id: '5', interactionKey: 'late-commit', ruleDispatchedAt: null })
    for (let index = 0; index < 20; index += 1) {
      await scanner.tick(options)
      // 保持每一个后续轮次都是满批，复现“新流量永远跟得上游标”的饿死条件。
      fake.rows.push({
        ...ROWS[0]!,
        id: String(200 + index),
        interactionKey: `continuous-${index}`,
        ruleDispatchedAt: null,
      })
    }

    const calls = dispatcher.batches.flat().map((event) => event.eventId)
    // 第 16 个满批后游标必须回绕，晚到的编号 5 应当被派发且只派发一次。
    expect(calls).toContain('5')
    expect(calls.filter((eventId) => eventId === '5')).toHaveLength(1)
    expect(fake.marks).toContain('5')
  })

  test('非法批次与回看时长显式失败', async () => {
    const fake = dbOf([])
    const scanner = new RuleEventReplayScanner(fake.db, new RecordingDispatcher() as never)
    await expect(scanner.tick({ lookbackMillis: 60_000, batchSize: 0 }))
      .rejects.toThrow('补扫批次必须是正整数')
    await expect(scanner.tick({ lookbackMillis: 0, batchSize: 10 }))
      .rejects.toThrow('补扫回看时长必须是正整数')
    await expect(scanner.tick({ lookbackMillis: 60_000, batchSize: 10, retryCacheSize: 9 }))
      .rejects.toThrow('补扫重试缓存上限必须是不小于批次的正整数')
  })
})

describe('补扫读取阶段异常', () => {
  test('读取失败不丢未派发状态，下一轮仍从数据库发现', async () => {
    const fake = dbOf(ROWS)
    const originalQueries = fake.db.queries
    let reads = 0
    const failing = {
      ...fake.db,
      queries: (...args: Parameters<Db['queries']>) => {
        const port = originalQueries(...args)
        if (reads++ === 0) throw new Error('读取失败')
        return port
      },
    } as Db
    const dispatcher = new RecordingDispatcher()
    const scanner = new RuleEventReplayScanner(failing, dispatcher as never)

    await expect(scanner.tick({ lookbackMillis: 1, batchSize: 10 })).rejects.toThrow('读取失败')
    const recovered = await scanner.tick({ lookbackMillis: 1, batchSize: 10 })
    expect(recovered.replayed).toBe(2)
  })
})

describe('补扫关闭等待在途轮次', () => {
  test('在途读取失败时，并发 dispose 均正常完成且错误仍上报一次', async () => {
    const fake = dbOf(ROWS)
    const originalQueries = fake.db.queries
    let rejectRead: ((error: Error) => void) | undefined
    const blocked = {
      ...fake.db,
      queries: (...args: Parameters<Db['queries']>) => {
        const port = originalQueries(...args)
        return {
          ...port,
          range: async (...rangeArgs: Parameters<typeof port.range>) => {
            await new Promise<never>((_resolve, reject) => {
              rejectRead = reject
            })
            return await port.range(...rangeArgs)
          },
        }
      },
    } as Db
    const errors: unknown[] = []
    const scanner = new RuleEventReplayScanner(blocked, new RecordingDispatcher() as never)

    scanner.start({ lookbackMillis: 1, batchSize: 10 }, 60_000, (error) => errors.push(error))
    const firstDispose = scanner.dispose()
    const secondDispose = scanner.dispose()
    rejectRead?.(new Error('在途读取失败'))

    await expect(firstDispose).resolves.toBeUndefined()
    await expect(secondDispose).resolves.toBeUndefined()
    expect(errors).toHaveLength(1)
    expect((errors[0] as Error).message).toBe('在途读取失败')
  })
})

/** 十进制编号比较：测试桩按与生产相同的规则排序。 */
function compareDecimalIds(left: string, right: string): number {
  if (left.length !== right.length) return left.length - right.length
  if (left === right) return 0
  return left < right ? -1 : 1
}
