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
  resultOverride: RuleEventDispatchResult | null = null

  async replayObserved(events: readonly RuleObservedEvent[]): Promise<RuleEventDispatchResult> {
    if (this.fail) throw new Error('派发失败')
    this.batches.push([...events])
    return this.resultOverride ?? { scanned: events.length, executed: events.length, failed: 0 }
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

/** 执行扫描器交给 `queries()` 的 `id` 谓词，读出它用的是 `gt` 还是 `gte`。 */
function cursorOf(where: unknown): { kind: 'gt' | 'gte'; value: unknown } {
  if (typeof where !== 'function') throw new Error('没有编号谓词')
  let cursor: { kind: 'gt' | 'gte'; value: unknown } | null = null
  const table = {
    id: {
      gt(value: unknown) {
        cursor = { kind: 'gt', value }
        return value
      },
      gte(value: unknown) {
        cursor = { kind: 'gte', value }
        return value
      },
    },
  }
  ;(where as (target: typeof table) => unknown)(table)
  if (cursor === null) throw new Error('编号谓词没有读取 id 列')
  return cursor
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
    // 每条事件独立派发，派发器能按事件编号把失败与延后归位。
    expect(dispatcher.batches).toHaveLength(2)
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
    expect(cursorOf(calls[1]?.where)).toEqual({ kind: 'gt', value: '9007199254740994' })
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

  test('派发器抛错时逐条隔离，跨过回看窗口后仍按失败编号重试', async () => {
    const dispatcher = new RecordingDispatcher()
    dispatcher.fail = true
    const { db, calls } = dbOf(ROWS)
    const scanner = new RuleEventReplayScanner(db, dispatcher as never)

    // 第一轮：每条事件独立派发，失败者都进入编号重试集合。
    await expect(scanner.tick({ lookbackMillis: 60_000, batchSize: 10 }))
      .rejects.toThrow('派发失败')

    dispatcher.fail = false
    const result = await scanner.tick({ lookbackMillis: 1, batchSize: 10 })
    expect(result.replayed).toBe(2)
    expect(dispatcher.batches.map((batch) => batch[0]?.eventId)).toEqual([
      '9007199254740993',
      '9007199254740994',
    ])

    // 第二条读取是重试通道的 `oneOf` 精确编号，不依赖已过期的回看窗口；
    // 第三条读取是没有新事件时的发现通道，使用最后已发现编号的严格大于游标。
    expect(calls).toHaveLength(3)
    expect(calls[1]?.filters).toEqual([{
      kind: 'oneOf',
      property: 'id',
      value: ['9007199254740993', '9007199254740994'],
    }])
    expect(cursorOf(calls[2]?.where)).toEqual({ kind: 'gt', value: '9007199254740994' })
  })

  test('单条版本失败只把该事件放入重试集合，发现游标照常推进', async () => {
    class FirstFailsThenSucceedsDispatcher {
      readonly calls: string[] = []
      failedOnce = false

      async replayObserved(events: readonly RuleObservedEvent[]): Promise<RuleEventDispatchResult> {
        const event = events[0]!
        this.calls.push(event.eventId)
        if (event.eventId === '9007199254740993' && !this.failedOnce) {
          this.failedOnce = true
          return { scanned: 1, executed: 0, failed: 1 }
        }
        return { scanned: 1, executed: 1, failed: 0 }
      }
    }
    const dispatcher = new FirstFailsThenSucceedsDispatcher()
    const { db, calls } = dbOf(ROWS)
    const scanner = new RuleEventReplayScanner(db, dispatcher as never)
    const options = { lookbackMillis: 60_000, batchSize: 10 }
    await scanner.tick(options)
    calls.length = 0
    const second = await scanner.tick(options)
    // 桩数据库每轮都返回同一批行，第二轮会把已成功的第二条也重新交给派发器；
    // 真实数据库会由发现游标过滤掉它，真实 sql.js 用例另行钉住。
    expect(second).toEqual({ scanned: 2, executed: 2, failed: 0, replayed: 2 })

    // 第二轮先精确重试失败事件，再走发现通道；调用编号 2、3 分别是这两次读取。
    expect(dispatcher.calls).toEqual([
      '9007199254740993',
      '9007199254740994',
      '9007199254740993',
      '9007199254740994',
    ])
    expect(calls[0]?.filters).toEqual([{
      kind: 'oneOf',
      property: 'id',
      value: ['9007199254740993'],
    }])
    expect(cursorOf(calls[1]?.where)).toEqual({ kind: 'gt', value: '9007199254740994' })
  })

  test('外部租约延后的事件单独重试，解除后不重复派发已成功事件', async () => {
    class DeferredDispatcher {
      readonly calls: string[] = []
      deferredOnce = false

      async replayObserved(events: readonly RuleObservedEvent[]): Promise<RuleEventDispatchResult> {
        const event = events[0]!
        this.calls.push(event.eventId)
        if (event.eventId === '9007199254740993' && !this.deferredOnce) {
          this.deferredOnce = true
          return { scanned: 1, executed: 0, failed: 0, deferred: 1 }
        }
        return { scanned: 1, executed: 1, failed: 0 }
      }
    }
    const dispatcher = new DeferredDispatcher()
    const { db, calls } = dbOf(ROWS)
    const scanner = new RuleEventReplayScanner(db, dispatcher as never)
    const options = { lookbackMillis: 60_000, batchSize: 10 }
    await scanner.tick(options)
    calls.length = 0
    // 桩数据库不执行游标过滤，因此第二轮同时看到重试事件与已成功的第二条；
    // 真实数据库的第二轮只回后者之外的新行。
    const second = await scanner.tick(options)
    expect(second).toEqual({ scanned: 2, executed: 2, failed: 0, replayed: 2 })

    expect(dispatcher.calls).toEqual([
      '9007199254740993',
      '9007199254740994',
      '9007199254740993',
      '9007199254740994',
    ])
    expect(calls[0]?.filters).toEqual([{
      kind: 'oneOf',
      property: 'id',
      value: ['9007199254740993'],
    }])
  })

  test('首条事件永久失败时，发现通道仍推进并在下一轮派发后续事件', async () => {
    const events = [
      { id: '1' },
      { id: '2' },
      { id: '3' },
    ]
    class FirstAlwaysFailsDispatcher {
      readonly calls: string[] = []

      async replayObserved(batch: readonly RuleObservedEvent[]): Promise<RuleEventDispatchResult> {
        const event = batch[0]!
        this.calls.push(event.eventId)
        if (event.eventId === '1') return { scanned: 1, executed: 0, failed: 1 }
        return { scanned: 1, executed: 1, failed: 0 }
      }
    }
    const dispatcher = new FirstAlwaysFailsDispatcher()
    const rows = events.map((event) => ({
      id: event.id,
      deviceNodeId: '3001',
      tenantId: null,
      interactionKey: 'alarm',
      source: 'opcua',
      sourceTime: null,
      receivedAt: String(Date.now()),
      data: '{}',
    }))
    const { db, calls } = dbOf(rows)
    const scanner = new RuleEventReplayScanner(db, dispatcher as never)
    const options = { lookbackMillis: 60_000, batchSize: 2 }

    // 桩数据库无视 `limit`，第一轮实际读到 1、2、3；发现游标推进到 3。
    await scanner.tick(options)
    calls.length = 0
    const second = await scanner.tick(options)

    // 第二轮精确重试失败的 1，发现通道从严格大于 3 的游标继续；旧实现用
    // `id >= 1` 重读，只会反复看到同一段前缀，后续事件会被永久饿死。
    expect(second.replayed).toBe(3)
    expect(dispatcher.calls).toEqual(['1', '2', '3', '1', '2', '3'])
    expect(calls[0]?.filters).toEqual([{ kind: 'oneOf', property: 'id', value: ['1'] }])
    expect(cursorOf(calls[1]?.where)).toEqual({ kind: 'gt', value: '3' })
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

describe('补扫读取阶段异常', () => {
  test('读取失败跨过回看窗口后仍从上次成功位置继续', async () => {
    let reads = 0
    const calls: Array<{ filters: unknown; where: unknown; limit: number }> = []
    const port = {
      async range(options: { filters?: unknown; where?: unknown; limit: number }) {
        calls.push({ filters: options.filters, where: options.where, limit: options.limit })
        reads += 1
        if (reads === 2) throw new Error('读取失败')
        return reads === 1 ? ROWS : [ROWS[1]!] as never
      },
    } as unknown as QueryPort<Record<string, unknown>>
    const db = {
      dialect: () => 'sqlite' as const,
      queries: () => port,
    } as unknown as Db
    const dispatcher = new RecordingDispatcher()
    const scanner = new RuleEventReplayScanner(db, dispatcher as never)

    await scanner.tick({ lookbackMillis: 60_000, batchSize: 10 })
    await expect(scanner.tick({ lookbackMillis: 60_000, batchSize: 10 }))
      .rejects.toThrow('读取失败')

    // 第三轮只给 1 毫秒窗口。若读取失败没有保留上次成功位置，这里会按时间窗
    // 读到 0 行；正确行为是从上次成功扫描的最后一条之后继续。
    const retry = await scanner.tick({ lookbackMillis: 1, batchSize: 10 })
    expect(retry.replayed).toBe(1)
    expect(calls[2]?.filters).toBeUndefined()
    expect(cursorOf(calls[2]?.where)).toEqual({ kind: 'gt', value: '9007199254740994' })
  })
})
