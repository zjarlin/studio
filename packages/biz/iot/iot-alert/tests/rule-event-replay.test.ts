/**
 * 已提交事件补扫：读取判据、时间归一、游标推进与不重复读取。
 *
 * 这里用一个 `queries()` 桩只替换数据库，派发器也是记录器；真实实体映射与
 * SQLite 方言投影由 `iot-device/backend/tests/rule-event-replay-sqljs.test.ts`
 * 用真 `sql.js` 钉住。规则执行本身由 `rule-event-dispatcher.test.ts` 与
 * 真实 PostgreSQL 用例覆盖。
 */
import { describe, expect, test } from 'bun:test'
import type { Db, QueryPort } from '@zjarlin/grm-db/backend'
import type { RuleEventDispatchResult, RuleObservedEvent } from '../backend/service/rule-event-dispatcher.ts'
import { RuleEventReplayScanner } from '../backend/service/rule-event-replay.ts'

/** 记录每次派发收到的完整事件；返回固定结果，便于断言补扫传了什么。 */
class RecordingDispatcher {
  readonly batches: RuleObservedEvent[][] = []
  fail = false
  failedResult: RuleEventDispatchResult | null = null

  async replayObserved(events: readonly RuleObservedEvent[]): Promise<RuleEventDispatchResult> {
    if (this.fail) throw new Error('派发失败')
    this.batches.push([...events])
    return this.failedResult ?? { scanned: events.length, executed: events.length, failed: 0 }
  }
}

/**
 * 最小 `queries()` 桩：只认本补扫用到的模型与判据。
 *
 * 真实 `queries()` 会把 `data` 的 JSONB/TEXT 与 bigint 投影处理掉；这里必须
 * 让用例看到「原始行形状」，才能确认 `eventOf()` 自己做了时间归一与 JSON 保真。
 * 因此桩直接返回与迁移一致的列名，而不是伪造已构造好的 `RuleObservedEvent`。
 */
function dbOf(rows: ReadonlyArray<Record<string, unknown>>): {
  db: Db
  calls: Array<{ filters: unknown; where: unknown; limit: number }>
} {
  const calls: Array<{ filters: unknown; where: unknown; limit: number }> = []
  const port = {
    async range(options: { filters?: unknown; where?: unknown; limit: number }) {
      calls.push({
        filters: options.filters,
        where: options.where,
        limit: options.limit,
      })
      return rows as never
    },
  } as unknown as QueryPort<Record<string, unknown>>
  const db = {
    dialect: () => 'sqlite' as const,
    queries: () => port,
  } as unknown as Db
  return { db, calls }
}

const ROWS: ReadonlyArray<Record<string, unknown>> = [
  {
    id: '9007199254740993',
    deviceNodeId: '3001',
    tenantId: '7',
    interactionKey: 'alarm',
    source: 'opcua',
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
    sourceTime: null,
    receivedAt: '1900000000200',
    data: '21',
  },
]

describe('已提交事件补扫', () => {
  test('按窗口读取事件，编号与租户保持十进制文本，data 解析为对象', async () => {
    const dispatcher = new RecordingDispatcher()
    const { db } = dbOf(ROWS)
    const scanner = new RuleEventReplayScanner(db, dispatcher as never)

    const result = await scanner.tick({ lookbackMillis: 60_000, batchSize: 10 })

    expect(result).toEqual({ scanned: 2, executed: 2, failed: 0, replayed: 2 })
    expect(dispatcher.batches).toHaveLength(1)
    expect(dispatcher.batches[0]).toEqual([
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
    // 首轮必须同时带时间窗与批次上限；顺序按事件编号升序。
    expect(dispatcher.batches[0]?.[0]?.eventId).toBe('9007199254740993')
  })

  test('第二轮改用事件编号游标，不再重复按时间窗读取', async () => {
    const dispatcher = new RecordingDispatcher()
    const { db, calls } = dbOf(ROWS)
    const scanner = new RuleEventReplayScanner(db, dispatcher as never)

    await scanner.tick({ lookbackMillis: 60_000, batchSize: 10 })
    await scanner.tick({ lookbackMillis: 60_000, batchSize: 10 })

    expect(calls).toHaveLength(2)
    expect(calls[0]?.filters).toEqual([
      { kind: 'gte', property: 'receivedAt', value: expect.any(Number) },
    ])
    // 第二轮必须没有 `filters`，改用 `where` 构造的 `id > cursor`。
    expect(calls[1]?.filters).toBeUndefined()
    expect(calls[1]?.where).toEqual(expect.any(Function))
    expect(calls[1]?.limit).toBe(10)
  })

  test('空结果不调用派发器', async () => {
    const dispatcher = new RecordingDispatcher()
    const { db } = dbOf([])
    const scanner = new RuleEventReplayScanner(db, dispatcher as never)

    expect(await scanner.tick({ lookbackMillis: 60_000, batchSize: 10 }))
      .toEqual({ scanned: 0, executed: 0, failed: 0, replayed: 0 })
    expect(dispatcher.batches).toHaveLength(0)
  })

  test('派发器失败时不推进游标，下一轮仍从同一批重试', async () => {
    const dispatcher = new RecordingDispatcher()
    dispatcher.fail = true
    const { db } = dbOf(ROWS)
    const scanner = new RuleEventReplayScanner(db, dispatcher as never)

    await expect(scanner.tick({ lookbackMillis: 60_000, batchSize: 10 }))
      .rejects.toThrow('派发失败')

    dispatcher.fail = false
    const result = await scanner.tick({ lookbackMillis: 60_000, batchSize: 10 })
    expect(result.replayed).toBe(2)
    expect(dispatcher.batches[0]?.map((event) => event.eventId))
      .toEqual(['9007199254740993', '9007199254740994'])
  })

  test('单条版本失败时游标不推进，下一轮仍重扫同一批', async () => {
    const dispatcher = new RecordingDispatcher()
    dispatcher.failedResult = { scanned: 1, executed: 0, failed: 1 }
    const { db, calls } = dbOf(ROWS)
    const scanner = new RuleEventReplayScanner(db, dispatcher as never)

    const first = await scanner.tick({ lookbackMillis: 60_000, batchSize: 10 })
    expect(first.failed).toBe(1)
    const second = await scanner.tick({ lookbackMillis: 60_000, batchSize: 10 })

    // 第二轮仍按时间窗读，而不是按已推进的 id 游标。
    expect(calls).toHaveLength(2)
    expect(calls[1]?.filters).toEqual([
      { kind: 'gte', property: 'receivedAt', value: expect.any(Number) },
    ])
    expect(second.replayed).toBe(2)
  })

  test('非法批次与回看时长显式失败', async () => {
    const { db } = dbOf([])
    const scanner = new RuleEventReplayScanner(db, new RecordingDispatcher() as never)
    await expect(scanner.tick({ lookbackMillis: 60_000, batchSize: 0 }))
      .rejects.toThrow('补扫批次必须是正整数')
    await expect(scanner.tick({ lookbackMillis: 0, batchSize: 10 }))
      .rejects.toThrow('补扫回看时长必须是正整数')
  })
})
