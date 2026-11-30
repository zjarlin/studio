import { describe, expect, test } from 'bun:test'
import type { ContractOperationDb } from '@zjarlin/system-api/backend'
import { deviceStatusCount } from '../backend/service/device-status-count.ts'

/**
 * `GET /iot/home/statusCount` 的**响应形状与计数口径**（不连库）。
 *
 * 这条端点被首页每 30s 轮询一次，六个键的口径与顺序都是前端契约
 * （见 `backend/model/device-status-model.ts` 的表）。用假库而不是真库：
 * 要钉的是「哪些 filter 发出去了、结果怎么拼」，而不是 SQL 方言。
 */

/** 一次 `pages()` 调用记下的参数。 */
interface Call {
  readonly model: string
  readonly properties: readonly string[]
  readonly filters: readonly Record<string, unknown>[]
  readonly limit: number
}

/**
 * 假库：按 `filters` 里的 `(tenantId, deviceStatus)` 命中数回 `total`。
 *
 * `rows` 的每一行是 `{tenantId, deviceStatus}`；`deleted` 恒 0（本组用例不测删除，
 * 那一条由 filter 断言守）。
 */
function fakeDb(rows: readonly { tenantId: number | null; deviceStatus: string | null }[]): {
  readonly db: ContractOperationDb
  readonly calls: readonly Call[]
} {
  const calls: Call[] = []
  const db = {
    pages(model: string) {
      return {
        async page(query: {
          readonly properties: readonly string[]
          readonly filters: readonly Record<string, unknown>[]
          readonly limit: number
        }) {
          calls.push({ model, ...query })
          const matched = rows.filter((row) => {
            for (const filter of query.filters) {
              const property = filter['property']
              if (filter['kind'] === 'notEquals' && property === 'deleted') continue
              if (filter['kind'] !== 'equals') continue
              if (property === 'tenantId' && String(row.tenantId) !== String(filter['value'])) return false
              if (property === 'deviceStatus' && row.deviceStatus !== filter['value']) return false
            }
            return true
          })
          return { rows: matched.slice(0, query.limit).map(() => ({ id: '1' })), total: String(matched.length) }
        },
      }
    },
  } as unknown as ContractOperationDb
  return { db, calls }
}

/** 一个「已登录 + 租户 2002」的最小 context。 */
function contextOf(tenantId: number | null, userId: number | null = 1): never {
  return {
    principal: userId === null ? null : { userId },
    visitTenantId: tenantId,
  } as never
}

describe('deviceStatusCount：六项口径', () => {
  test('state0 是**减出来的**，六项满足 total = state0+…+state4', async () => {
    // 五种值：一个 ONLINE、一个 OFFLINE、一个 HEARTBEAT_LOST、一个 DATA_ABNORMAL、
    // 三个脏值（`on` / `online` / NULL）→ total 7、state0 3。
    const { db } = fakeDb([
      { tenantId: 2002, deviceStatus: 'ONLINE' },
      { tenantId: 2002, deviceStatus: 'OFFLINE' },
      { tenantId: 2002, deviceStatus: 'HEARTBEAT_LOST' },
      { tenantId: 2002, deviceStatus: 'DATA_ABNORMAL' },
      // ↓ 三个都该落进 state0：大小写敏感、NULL 不算任何一态。
      { tenantId: 2002, deviceStatus: 'on' },
      { tenantId: 2002, deviceStatus: 'online' },
      { tenantId: 2002, deviceStatus: null },
    ])
    const view = await deviceStatusCount(db, contextOf(2002), {})
    expect(view).toEqual({
      total: '7',
      state0: '3',
      state1: '1',
      state2: '1',
      state3: '1',
      state4: '1',
    })
    // 减法的恒等式（与故障告警那份「分项之和 ≠ total」相反的口径）。
    const sum = ['state0', 'state1', 'state2', 'state3', 'state4']
      .map((key) => Number((view as Record<string, string>)[key]))
      .reduce((a, b) => a + b, 0)
    expect(String(sum)).toBe((view as { total: string }).total)
  })

  test('**键序固定**为 total, state0..state4（不是字母序）', async () => {
    // `FaultAlarmStatisticsView` 开了 Jackson 的字母序，这一个**没开** ——
    // 两份 DTO 的口径相反，两边都照抄。字母序会给出 state0..state4, total。
    const { db } = fakeDb([])
    const view = await deviceStatusCount(db, contextOf(2002), {})
    expect(Object.keys(view as object)).toEqual([
      'total', 'state0', 'state1', 'state2', 'state3', 'state4',
    ])
  })

  test('四态是**精确大小写**等值，不做 toUpperCase 归一', async () => {
    // 若顺手归一，`on` / `online` 会从 state0 挪进 state1。
    const { db, calls } = fakeDb([
      { tenantId: 2002, deviceStatus: 'ONLINE' },
      { tenantId: 2002, deviceStatus: 'on' },
      { tenantId: 2002, deviceStatus: 'online' },
    ])
    const view = await deviceStatusCount(db, contextOf(2002), {}) as Record<string, string>
    expect(view.state1).toBe('1')
    expect(view.state0).toBe('2')
    const statuses = calls
      .map((call) => call.filters.find((f) => f['property'] === 'deviceStatus')?.['value'])
      .filter((value) => value !== undefined)
    expect(statuses).toEqual(['ONLINE', 'OFFLINE', 'HEARTBEAT_LOST', 'DATA_ABNORMAL'])
  })

  test('每次计数都带 `deleted <> 1`，且带租户（不是 `= 0`）', async () => {
    // `deleted = 2/3` 的行在真库里可见，判据必须是 `<> 1`。
    const { db, calls } = fakeDb([])
    await deviceStatusCount(db, contextOf(2002), {})
    expect(calls.length).toBe(5)
    for (const call of calls) {
      expect(call.filters).toContainEqual({ kind: 'notEquals', property: 'deleted', value: 1 })
      expect(call.filters).toContainEqual({ kind: 'equals', property: 'tenantId', value: '2002' })
      // 读的模型是本包私有的描述符名，不是 `IotDevice` / `ContractIotDevice`。
      expect(call.model).toBe('IotDeviceStatusRecord')
      // 只投影 `id`（计数不需要别的列）。
      expect(call.properties).toEqual(['id'])
      expect(call.limit).toBe(1)
    }
  })

  test('匿名访问 401（不能靠「租户为 null → 查全表」兜住）', async () => {
    const { db, calls } = fakeDb([])
    await expect(deviceStatusCount(db, contextOf(null, null), {})).rejects.toThrow('未登录或令牌已失效')
    // 401 必须发生在**发语句之前**，否则匿名请求仍然打了一轮库。
    expect(calls.length).toBe(0)
  })

  test('租户为 null 但已登录时不加租户条件（与 Jimmer 过滤器同义）', async () => {
    const { db, calls } = fakeDb([])
    await deviceStatusCount(db, contextOf(null, 1), {})
    for (const call of calls) {
      expect(call.filters.some((f) => f['property'] === 'tenantId')).toBe(false)
    }
  })
})
