import { describe, expect, test } from 'bun:test'
import type { ContractOperationDb } from '@zjarlin/system-api/backend'
import {
  faultAlarmStatistics,
  processFaultAlarm,
} from '../backend/service/fault-alarm-operation.ts'

/**
 * `CONTRACT:iotFaultAlarmOperation` 的两条操作 —— **入参判据与校验顺序**（不连库）。
 *
 * 判据全部来自 `:48095` 的逐条实测（矩阵见 `backend/service/fault-alarm-operation.ts`
 * 的文件头）。这里钉的是三件最容易写错的事：
 *
 * 1. **形状校验先于业务校验**（Jackson 反序列化早于 `AlarmServiceImpl` 的第一句）；
 * 2. **19 位雪花号不经 `number` 中转**（否则查的是邻近值）；
 * 3. `statistics` 的**分项之和 ≠ total**（库里大量 `process_status` 是 NULL）。
 */

/** 一条告警行的假数据。 */
interface AlarmRow {
  readonly id: string
  readonly tenantId: string | null
  readonly deleted: number | null
  readonly processStatus: string | null
}

interface Recorder {
  readonly updates: { model: string; where?: Record<string, unknown>; set?: Record<string, unknown> }[]
}

interface UserRow {
  readonly id: string
  readonly tenantId: string | null
}

/** 假库：`pages()` 按 filters 命中，`selects()` 读用户归属，`updates()` 记账。 */
function fakeDb(
  rows: readonly AlarmRow[],
  users: readonly UserRow[] = [],
): { db: ContractOperationDb; recorder: Recorder } {
  const recorder: Recorder = { updates: [] }
  const db = {
    selects(model: string, _properties: readonly string[]) {
      return {
        async whereIn(property: string, ids: readonly unknown[]) {
          if (model !== 'SystemUser' || property !== 'id') return []
          const wanted = new Set(ids.map(String))
          return users.filter((row) => wanted.has(String(row.id)))
        },
      }
    },
    pages() {
      return {
        async page(query: { readonly filters: readonly Record<string, unknown>[]; readonly limit: number }) {
          const matched = rows.filter((row) => {
            for (const filter of query.filters) {
              const property = filter['property']
              if (filter['kind'] === 'notEquals' && property === 'deleted') {
                if (row.deleted === 1) return false
                continue
              }
              if (filter['kind'] !== 'equals') continue
              if (property === 'id' && row.id !== String(filter['value'])) return false
              if (property === 'tenantId' && String(row.tenantId) !== String(filter['value'])) return false
              if (property === 'processStatus' && row.processStatus !== filter['value']) return false
            }
            return true
          })
          const projected = matched.slice(0, query.limit).map((row) => ({ processStatus: row.processStatus }))
          return { rows: projected, total: String(matched.length) }
        },
      }
    },
    updates(model: string) {
      const entry: { model: string; where?: Record<string, unknown>; set?: Record<string, unknown> } = { model }
      recorder.updates.push(entry)
      return {
        where(value: Record<string, unknown>) {
          entry.where = value
          return {
            async set(patch: Record<string, unknown>) {
              entry.set = patch
              return 1
            },
          }
        },
      }
    },
  } as unknown as ContractOperationDb
  return { db, recorder }
}

function contextOf(tenantId: string | null, userId: number | null = 1): never {
  return { principal: userId === null ? null : { userId }, visitTenantId: tenantId } as never
}

const BODY_SHAPE = '请求体缺失、格式错误或 Content-Type 不受支持'

describe('processFaultAlarm：形状校验先于业务校验', () => {
  test('形状错赢过「描述为空」（Jackson 比 service 的第一句更早）', async () => {
    const { db } = fakeDb([])
    // `{"id":"abc","processDescription":"  "}` 在 JVM 上是 body shape，不是「描述不能为空」。
    await expect(processFaultAlarm(db, contextOf('2002'), { id: 'abc', processDescription: '  ' }))
      .rejects.toThrow(BODY_SHAPE)
    // `processor: {}` 同样：反序列化 DTO 时就炸。
    await expect(processFaultAlarm(db, contextOf('2002'), {
      id: '1', processDescription: '  ', processor: {},
    })).rejects.toThrow(BODY_SHAPE)
  })

  test('形状都对，才轮到「描述不能为空」与长度上限', async () => {
    const { db, recorder } = fakeDb([])
    await expect(processFaultAlarm(db, contextOf('2002'), { id: '1', processDescription: '' }))
      .rejects.toThrow('处理描述不能为空')
    await expect(processFaultAlarm(db, contextOf('2002'), { id: '1', processDescription: '  ' }))
      .rejects.toThrow('处理描述不能为空')
    await expect(processFaultAlarm(db, contextOf('2002'), {
      id: '1', processDescription: 'x'.repeat(1001),
    })).rejects.toThrow('处理描述长度不能超过 1000 个字符')
    // 三条都在业务查询之前：没有任何 update 发出。
    expect(recorder.updates.length).toBe(0)
  })

  test('描述是标量（数字/布尔）时转文本后用，不 400', async () => {
    const { db, recorder } = fakeDb([
      { id: '1', tenantId: '2002', deleted: 0, processStatus: null },
    ])
    await processFaultAlarm(db, contextOf('2002'), { id: '1', processDescription: 123 })
    expect(recorder.updates[0]?.set?.['processDescription']).toBe('123')
  })

  test('19 位雪花号按字符串查：**不经过 number**，指得回那一行', async () => {
    // 这条是核心回归：`JSON.parse` 会把 2126811930165989376 读成邻近值，
    // 于是 JVM 200 / TS 1052014000。`receiveOperationBody` 保留原文之后才对。
    const id = '2126811930165989376'
    const { db, recorder } = fakeDb([{ id, tenantId: '2002', deleted: 0, processStatus: null }])
    await processFaultAlarm(db, contextOf('2002'), { id, processDescription: 'x' })
    expect(recorder.updates.length).toBe(1)
    expect(recorder.updates[0]?.where).toEqual({ id, tenantId: '2002' })
  })

  test('行不存在 / 已处理 两条业务码', async () => {
    const { db } = fakeDb([])
    await expect(processFaultAlarm(db, contextOf('2002'), { id: '1', processDescription: 'x' }))
      .rejects.toThrow('IoT 故障告警不存在')
    const processed = fakeDb([{ id: '1', tenantId: '2002', deleted: 0, processStatus: 'PROCESSED' }])
    await expect(processFaultAlarm(processed.db, contextOf('2002'), { id: '1', processDescription: 'x' }))
      .rejects.toThrow('IoT 故障告警已处理')
    // 已处理的行也不再发 update。
    expect(processed.recorder.updates.length).toBe(0)
  })

  test('`deleted = 1` 的行当不存在（判据是 `<> 1`，不是 `= 0`）', async () => {
    // `deleted = 2/3` 在真库里存在且可见，所以不能写成 `= 0`。
    const hidden = fakeDb([{ id: '1', tenantId: '2002', deleted: 1, processStatus: null }])
    await expect(processFaultAlarm(hidden.db, contextOf('2002'), { id: '1', processDescription: 'x' }))
      .rejects.toThrow('IoT 故障告警不存在')
    const visible = fakeDb([{ id: '1', tenantId: '2002', deleted: 2, processStatus: null }])
    await processFaultAlarm(visible.db, contextOf('2002'), { id: '1', processDescription: 'x' })
    expect(visible.recorder.updates.length).toBe(1)
  })

  test('别的租户的行当不存在', async () => {
    const { db } = fakeDb([{ id: '1', tenantId: '3000', deleted: 0, processStatus: null }])
    await expect(processFaultAlarm(db, contextOf('2002'), { id: '1', processDescription: 'x' }))
      .rejects.toThrow('IoT 故障告警不存在')
  })

  test('19 位租户按十进制文本精确命中：相邻租户不串号', async () => {
    const tenantId = '9223372036854775807'
    const adjacent = '9223372036854775806'
    const { db, recorder } = fakeDb([
      { id: '1', tenantId, deleted: 0, processStatus: null },
      { id: '2', tenantId: adjacent, deleted: 0, processStatus: null },
    ])
    // `processFaultAlarm` 在「行不存在」前是同步抛出，不能用 `.rejects` 链在返回值上。
    expect(() => processFaultAlarm(db, contextOf(tenantId), { id: '2', processDescription: 'x' }))
      .toThrow('IoT 故障告警不存在')
    expect(recorder.updates.length).toBe(0)
    await processFaultAlarm(db, contextOf(tenantId), { id: '1', processDescription: 'x' })
    expect(recorder.updates.length).toBe(1)
  })

  test('落库列：状态、trim 后的描述、处理器、审计列', async () => {
    const { db, recorder } = fakeDb([{ id: '1', tenantId: '2002', deleted: 0, processStatus: null }])
    await processFaultAlarm(db, contextOf('2002', 42), { id: '1', processDescription: '  原文  ' })
    expect(recorder.updates[0]?.where).toEqual({ id: '1', tenantId: '2002' })
    const set = recorder.updates[0]?.set as Record<string, unknown>
    expect(set['processStatus']).toBe('PROCESSED')
    // 描述 trim（`processDescription.trim()`）。
    expect(set['processDescription']).toBe('原文')
    // 没给 processor 时用当前用户。
    expect(set['processorId']).toBe('42')
    expect(set['updater']).toBe('42')
    // `process_time` 与 `update_time` 都写，且 `creator` 不动（UPDATE_ONLY）。
    expect(typeof set['processTime']).toBe('string')
    expect(typeof set['updateTime']).toBe('string')
    expect('creator' in set).toBe(false)
  })

  test('给了 processor 且属于当前租户时用它的 id（不走当前用户）', async () => {
    const { db, recorder } = fakeDb(
      [{ id: '1', tenantId: '2002', deleted: 0, processStatus: null }],
      [{ id: '777', tenantId: '2002' }],
    )
    await processFaultAlarm(db, contextOf('2002', 42), {
      id: '1', processDescription: 'x', processor: { id: 777 },
    })
    expect(recorder.updates[0]?.set?.['processorId']).toBe('777')
    expect(recorder.updates[0]?.set?.['updater']).toBe('42')
  })

  test('processor 指向不存在或别的租户用户时 400，且不发 update', async () => {
    const { db, recorder } = fakeDb(
      [{ id: '1', tenantId: '2002', deleted: 0, processStatus: null }],
      [{ id: '778', tenantId: '3000' }],
    )
    await expect(processFaultAlarm(db, contextOf('2002', 42), {
      id: '1', processDescription: 'x', processor: { id: 778 },
    })).rejects.toThrow('关联的负责人不存在或不可用')
    await expect(processFaultAlarm(db, contextOf('2002', 42), {
      id: '1', processDescription: 'x', processor: { id: 779 },
    })).rejects.toThrow('关联的负责人不存在或不可用')
    expect(recorder.updates).toHaveLength(0)
  })

  test('匿名 401，且不发语句', async () => {
    const { db, recorder } = fakeDb([])
    await expect(processFaultAlarm(db, contextOf(null, null), { id: '1', processDescription: 'x' }))
      .rejects.toThrow('未登录或令牌已失效')
    expect(recorder.updates.length).toBe(0)
  })
})

describe('faultAlarmStatistics：分项之和 ≠ total', () => {
  test('NULL / 空串的 process_status 只计入 total', async () => {
    // 真库实测 180 = 0 + 0 + 30 + 150 个 NULL —— 这个不等式是**正确**行为。
    const { db } = fakeDb([
      { id: '1', tenantId: '2002', deleted: 0, processStatus: 'PENDING' },
      { id: '2', tenantId: '2002', deleted: 0, processStatus: 'PROCESSING' },
      { id: '3', tenantId: '2002', deleted: 0, processStatus: 'PROCESSED' },
      { id: '4', tenantId: '2002', deleted: 0, processStatus: null },
      { id: '5', tenantId: '2002', deleted: 0, processStatus: '' },
      { id: '6', tenantId: '2002', deleted: 0, processStatus: 'nonsense' },
    ])
    const view = await faultAlarmStatistics(db, contextOf('2002'), {}) as Record<string, string>
    expect(view).toEqual({
      pendingCount: '1',
      processedCount: '1',
      processingCount: '1',
      totalCount: '6',
    })
    // 不等式：三项之和 3 ≠ total 6。
    expect(Number(view['pendingCount']) + Number(view['processedCount']) + Number(view['processingCount']))
      .not.toBe(Number(view['totalCount']))
  })

  test('**键序是字母序**（Jackson 开了 SORT_PROPERTIES_ALPHABETICALLY）', async () => {
    // 与 `DeviceStatusCountView` 的声明序**相反**，两边都照抄。
    const { db } = fakeDb([])
    const view = await faultAlarmStatistics(db, contextOf('2002'), {})
    expect(Object.keys(view as object))
      .toEqual(['pendingCount', 'processedCount', 'processingCount', 'totalCount'])
  })

  test('`deleted = 2/3` 的行计入（判据 `<> 1`）', async () => {
    const { db } = fakeDb([
      { id: '1', tenantId: '2002', deleted: 2, processStatus: 'PROCESSED' },
      { id: '2', tenantId: '2002', deleted: 3, processStatus: 'PROCESSED' },
      { id: '3', tenantId: '2002', deleted: 1, processStatus: 'PROCESSED' },
    ])
    const view = await faultAlarmStatistics(db, contextOf('2002'), {}) as Record<string, string>
    expect(view['processedCount']).toBe('2')
    expect(view['totalCount']).toBe('2')
  })

  test('别的租户的行不计入', async () => {
    const { db } = fakeDb([
      { id: '1', tenantId: '2002', deleted: 0, processStatus: 'PROCESSED' },
      { id: '2', tenantId: '3000', deleted: 0, processStatus: 'PROCESSED' },
    ])
    const view = await faultAlarmStatistics(db, contextOf('2002'), {}) as Record<string, string>
    expect(view['processedCount']).toBe('1')
    expect(view['totalCount']).toBe('1')
  })

  test('19 位租户统计：相邻租户的行不计入', async () => {
    const tenantId = '9223372036854775807'
    const adjacent = '9223372036854775806'
    const { db } = fakeDb([
      { id: '1', tenantId, deleted: 0, processStatus: 'PROCESSED' },
      { id: '2', tenantId: adjacent, deleted: 0, processStatus: 'PROCESSED' },
      { id: '3', tenantId, deleted: 0, processStatus: 'PENDING' },
    ])
    const view = await faultAlarmStatistics(db, contextOf(tenantId), {}) as Record<string, string>
    expect(view).toEqual({
      pendingCount: '1',
      processedCount: '1',
      processingCount: '0',
      totalCount: '2',
    })
  })

  test('匿名 401（这条端点在契约里是 authenticated: true）', async () => {
    const { db } = fakeDb([])
    await expect(faultAlarmStatistics(db, contextOf(null, null), {}))
      .rejects.toThrow('未登录或令牌已失效')
  })
})
