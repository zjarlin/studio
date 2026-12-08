import { describe, expect, test } from 'bun:test'
import type { HttpContext, PlatformErrorLike } from '@zjarlin/platform-http-contract/shared'
import {
  LegacyBusinessError,
  type ContractOperationDb,
} from '@zjarlin/system-api/backend'
import {
  processPowerFaultPrediction,
  startPowerFaultPrediction,
} from '../backend/service/power-fault-prediction-operation.ts'

/** 一条预警行的假数据；列类型保持读侧交回的形状（bigint 为字符串）。 */
interface PredictionRow {
  readonly id: string
  readonly tenantId: string | null
  readonly deleted: number | null
  readonly processStatus: unknown
}

interface UpdateRecord {
  readonly model: string
  where?: Record<string, unknown>
  set?: Record<string, unknown>
}

interface PageRecord {
  readonly model: string
  readonly query: {
    readonly properties: readonly string[]
    readonly filters: readonly Record<string, unknown>[]
    readonly limit: number
  }
}

interface Recorder {
  readonly updates: UpdateRecord[]
  readonly queries: PageRecord[]
}

/** 假库：真实应用 filters（含 SQL 对 NULL 的不等于语义），并记录查询与更新。 */
function fakeDb(rows: readonly PredictionRow[]): {
  readonly db: ContractOperationDb
  readonly recorder: Recorder
} {
  const recorder: Recorder = { updates: [], queries: [] }
  const db = {
    pages(model: string) {
      return {
        async page(query: PageRecord['query']) {
          recorder.queries.push({ model, query })
          const matched = rows.filter((row) => {
            for (const filter of query.filters) {
              const property = filter['property']
              if (property === undefined) {
                return false
              }
              const actual = (row as unknown as Record<string, unknown>)[String(property)]
              if (filter['kind'] === 'notEquals') {
                // SQL 的 `NULL <> 1` 不是 TRUE：NULL 行不命中。
                if (actual === null || actual === undefined) {
                  return false
                }
                if (actual === filter['value']) {
                  return false
                }
                continue
              }
              if (filter['kind'] === 'equals') {
                // SQL 的 `NULL = <值>` 同样不命中。
                if (actual === null || actual === undefined) {
                  return false
                }
                if (String(actual) !== String(filter['value'])) {
                  return false
                }
                continue
              }
              return false
            }
            return true
          })
          const projected = matched.slice(0, query.limit).map((row) => ({
            processStatus: row.processStatus,
          }))
          return { rows: projected, total: String(matched.length) }
        },
      }
    },
    updates(model: string) {
      const entry: UpdateRecord = { model }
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

/** 造一次调用的身份；`userId = null` 表示匿名。 */
function contextOf(tenantId: string | null, userId: number | null = 1): HttpContext {
  return {
    principal: userId === null
      ? null
      : { userId, userType: 0, tenantId, permissions: [], roles: [] },
    visitTenantId: tenantId,
    accessToken: null,
  }
}

/** 取一次预期失败的异常。 */
async function rejectionOf(task: Promise<unknown>): Promise<unknown> {
  try {
    await task
  } catch (error) {
    return error
  }
  throw new Error('预期抛出错误，但操作成功返回')
}

/** 断平台错误的状态码与文案。 */
function expectPlatformError(
  error: unknown,
  kind: string,
  status: number,
  message: string,
): void {
  const platform = error as PlatformErrorLike
  expect(platform.kind).toBe(kind as PlatformErrorLike['kind'])
  expect(platform.status).toBe(status)
  expect(platform.message).toBe(message)
}

/** 断业务码与文案。 */
function expectBusinessError(error: unknown, code: number, message: string): void {
  expect(error).toBeInstanceOf(LegacyBusinessError)
  const business = error as LegacyBusinessError
  expect(business.code).toBe(code)
  expect(business.message).toBe(message)
}

const BODY_SHAPE = '请求体缺失、格式错误或 Content-Type 不受支持'
const NOT_FOUND_MESSAGE = '故障预警不存在'
const NOT_FOUND_CODE = 1_052_015_000
const MISSING_USER = '未获取到当前登录用户'

describe('startPowerFaultPrediction：成功流转与精确写入', () => {
  test('未处理状态开始处理，查询与更新都保留字符串编号和租户', async () => {
    const { db, recorder } = fakeDb([
      { id: '1', tenantId: '2002', deleted: 0, processStatus: '0' },
    ])
    await expect(startPowerFaultPrediction(db, contextOf('2002', 42), { id: '1' }))
      .resolves.toBe(true)

    expect(recorder.queries).toHaveLength(1)
    const query = recorder.queries[0]!
    expect(query.model).toBe('PowerFaultPredictionRecord')
    expect(query.query.properties).toEqual(['processStatus'])
    expect(query.query.limit).toBe(1)
    expect(query.query.filters).toEqual([
      { kind: 'equals', property: 'id', value: '1' },
      { kind: 'notEquals', property: 'deleted', value: 1 },
      { kind: 'equals', property: 'tenantId', value: '2002' },
    ])

    expect(recorder.updates).toHaveLength(1)
    const update = recorder.updates[0]!
    expect(update.model).toBe('PowerFaultPredictionRecord')
    expect(update.where).toEqual({ id: '1', tenantId: '2002' })
    const set = update.set!
    const { updateTime, ...fixed } = set
    expect(fixed).toEqual({
      processStatus: '1',
      processorId: '42',
      updater: '42',
    })
    expect(typeof updateTime).toBe('string')
    expect(updateTime).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    expect(Object.keys(set).sort()).toEqual([
      'processStatus',
      'processorId',
      'updateTime',
      'updater',
    ].sort())
    expect('processDescription' in set).toBe(false)
    expect('processTime' in set).toBe(false)
    expect('creator' in set).toBe(false)
  })

  test('19 位编号与租户不经 Number 中转', async () => {
    const id = '9223372036854775807'
    const tenantId = '9223372036854775806'
    const { db, recorder } = fakeDb([
      { id, tenantId, deleted: 0, processStatus: '0' },
    ])
    await startPowerFaultPrediction(db, contextOf(tenantId, 7), { id })

    expect(recorder.queries[0]?.query.filters).toEqual([
      { kind: 'equals', property: 'id', value: id },
      { kind: 'notEquals', property: 'deleted', value: 1 },
      { kind: 'equals', property: 'tenantId', value: tenantId },
    ])
    expect(recorder.updates[0]?.where).toEqual({ id, tenantId })
  })

  test('租户为 null 时不加租户条件，更新也仅按主键定位', async () => {
    const { db, recorder } = fakeDb([
      { id: '1', tenantId: '2002', deleted: 0, processStatus: '0' },
    ])
    await startPowerFaultPrediction(db, contextOf(null, 7), { id: '1' })

    expect(recorder.queries[0]?.query.filters).toEqual([
      { kind: 'equals', property: 'id', value: '1' },
      { kind: 'notEquals', property: 'deleted', value: 1 },
    ])
    expect(recorder.updates[0]?.where).toEqual({ id: '1' })
  })
})

describe('processPowerFaultPrediction：描述、状态与精确写入', () => {
  test('处理中完成处理，描述 trim 后落库，写入处理时间与审计列', async () => {
    const { db, recorder } = fakeDb([
      { id: '1', tenantId: '2002', deleted: 0, processStatus: '1' },
    ])
    await expect(processPowerFaultPrediction(db, contextOf('2002', 42), {
      id: '1',
      processDescription: '  现场复核完成  ',
    })).resolves.toBe(true)

    const update = recorder.updates[0]!
    expect(update.where).toEqual({ id: '1', tenantId: '2002' })
    const set = update.set!
    const { updateTime, processTime, ...fixed } = set
    expect(fixed).toEqual({
      processStatus: '2',
      processDescription: '现场复核完成',
      processorId: '42',
      updater: '42',
    })
    expect(typeof processTime).toBe('string')
    expect(typeof updateTime).toBe('string')
    expect(processTime).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    expect(updateTime).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    expect(Object.keys(set).sort()).toEqual([
      'processDescription',
      'processStatus',
      'processTime',
      'processorId',
      'updateTime',
      'updater',
    ].sort())
    expect('creator' in set).toBe(false)
  })

  test('缺失、null、空串与全空白描述都回业务 400，且早于查行', async () => {
    const bodies = [
      { id: '404' },
      { id: '404', processDescription: null },
      { id: '404', processDescription: '' },
      { id: '404', processDescription: '   ' },
    ]
    for (const body of bodies) {
      const { db, recorder } = fakeDb([])
      const error = await rejectionOf(processPowerFaultPrediction(
        db,
        contextOf('2002', 1),
        body,
      ))
      expectPlatformError(error, 'validation', 400, '处理描述不能为空')
      expect(recorder.queries).toHaveLength(0)
      expect(recorder.updates).toHaveLength(0)
    }
  })

  test('描述为对象或数组时是请求体形状 400', async () => {
    for (const value of [{}, [1]]) {
      const { db, recorder } = fakeDb([])
      const error = await rejectionOf(processPowerFaultPrediction(
        db,
        contextOf('2002'),
        { id: '1', processDescription: value },
      ))
      expectPlatformError(error, 'validation', 400, BODY_SHAPE)
      expect(recorder.queries).toHaveLength(0)
    }
  })

  test('数字与布尔描述按 Jackson 的 String.valueOf 转文本', async () => {
    const cases: readonly { readonly value: number | boolean; readonly expected: string }[] = [
      { value: 123, expected: '123' },
      { value: true, expected: 'true' },
      { value: false, expected: 'false' },
    ]
    for (const scenario of cases) {
      const { db, recorder } = fakeDb([
        { id: '1', tenantId: '2002', deleted: 0, processStatus: '1' },
      ])
      await processPowerFaultPrediction(db, contextOf('2002'), {
        id: '1',
        processDescription: scenario.value,
      })
      expect(recorder.updates[0]?.set?.['processDescription']).toBe(scenario.expected)
    }
  })

  test('超过 1000 字的描述被接受，不复制告警模块的长度上限', async () => {
    const description = '长'.repeat(1001)
    const { db, recorder } = fakeDb([
      { id: '1', tenantId: '2002', deleted: 0, processStatus: '1' },
    ])
    await processPowerFaultPrediction(db, contextOf('2002'), {
      id: '1',
      processDescription: description,
    })
    expect(recorder.updates[0]?.set?.['processDescription']).toBe(description)
  })
})

describe('请求体 id 的形状', () => {
  test('缺失、空串、非数字字符串与超出 long 范围的 id 都是请求体形状 400', async () => {
    const invalidBodies: readonly Record<string, unknown>[] = [
      {},
      { id: null },
      { id: '' },
      { id: 'abc' },
      { id: '1e3' },
      { id: '9223372036854775808' },
    ]
    for (const handler of [startPowerFaultPrediction, processPowerFaultPrediction]) {
      for (const body of invalidBodies) {
        const completeBody = handler === processPowerFaultPrediction
          ? { ...body, processDescription: '处理完成' }
          : body
        const { db, recorder } = fakeDb([])
        const error = await rejectionOf(handler(db, contextOf('2002'), completeBody))
        expectPlatformError(error, 'validation', 400, BODY_SHAPE)
        expect(recorder.queries).toHaveLength(0)
        expect(recorder.updates).toHaveLength(0)
      }
    }
  })
})

describe('状态机文案与拒绝', () => {
  const statusCases = [
    {
      status: '0',
      message: '当前状态：未处理；下一步：调用开始处理接口',
    },
    {
      status: '1',
      message: '当前状态：处理中；下一步：调用完成处理接口',
    },
    {
      status: '2',
      message: '当前状态：已处理；无需重复处理',
    },
    {
      status: '9',
      message: '当前状态：9；请先校正故障预警处理状态',
    },
    {
      status: null,
      message: '当前状态：未知；请先校正故障预警处理状态',
    },
    {
      status: '',
      message: '当前状态：；请先校正故障预警处理状态',
    },
  ] as const

  test('开始处理拒绝除 "0" 外的所有状态，文案逐字一致', async () => {
    for (const scenario of statusCases) {
      if (scenario.status === '0') {
        continue
      }
      const { db, recorder } = fakeDb([
        { id: '1', tenantId: '2002', deleted: 0, processStatus: scenario.status },
      ])
      const error = await rejectionOf(startPowerFaultPrediction(
        db,
        contextOf('2002'),
        { id: '1' },
      ))
      expectPlatformError(error, 'validation', 400, scenario.message)
      expect(recorder.updates).toHaveLength(0)
    }
  })

  test('完成处理拒绝除 "1" 外的所有状态，文案逐字一致', async () => {
    for (const scenario of statusCases) {
      if (scenario.status === '1') {
        continue
      }
      const { db, recorder } = fakeDb([
        { id: '1', tenantId: '2002', deleted: 0, processStatus: scenario.status },
      ])
      const error = await rejectionOf(processPowerFaultPrediction(
        db,
        contextOf('2002'),
        { id: '1', processDescription: '处理完成' },
      ))
      expectPlatformError(error, 'validation', 400, scenario.message)
      expect(recorder.updates).toHaveLength(0)
    }
  })
})

describe('可见性、业务码与鉴权顺序', () => {
  test('行不存在返回冻结业务码与文案', async () => {
    for (const handler of [startPowerFaultPrediction, processPowerFaultPrediction]) {
      const { db, recorder } = fakeDb([])
      const body = handler === processPowerFaultPrediction
        ? { id: '404', processDescription: '处理完成' }
        : { id: '404' }
      const error = await rejectionOf(handler(db, contextOf('2002'), body))
      expectBusinessError(error, NOT_FOUND_CODE, NOT_FOUND_MESSAGE)
      expect(recorder.updates).toHaveLength(0)
    }
  })

  test('deleted = 1 与 NULL 不可见，deleted = 2/0 可见', async () => {
    const { db, recorder } = fakeDb([
      { id: '1', tenantId: '2002', deleted: 1, processStatus: '0' },
      { id: '2', tenantId: '2002', deleted: 2, processStatus: '0' },
      { id: '3', tenantId: '2002', deleted: null, processStatus: '0' },
      { id: '4', tenantId: '2002', deleted: 0, processStatus: '0' },
    ])

    for (const id of ['1', '3']) {
      const error = await rejectionOf(startPowerFaultPrediction(
        db,
        contextOf('2002'),
        { id },
      ))
      expectBusinessError(error, NOT_FOUND_CODE, NOT_FOUND_MESSAGE)
    }
    for (const id of ['2', '4']) {
      await expect(startPowerFaultPrediction(db, contextOf('2002'), { id }))
        .resolves.toBe(true)
    }
    expect(recorder.updates.map((entry) => entry.where?.['id'])).toEqual(['2', '4'])
  })

  test('租户不匹配不可见', async () => {
    const { db } = fakeDb([
      { id: '1', tenantId: '2001', deleted: 0, processStatus: '0' },
    ])
    const error = await rejectionOf(startPowerFaultPrediction(
      db,
      contextOf('2002'),
      { id: '1' },
    ))
    expectBusinessError(error, NOT_FOUND_CODE, NOT_FOUND_MESSAGE)
  })

  test('匿名且流转条件合法时返回 403 与冻结文案', async () => {
    const startFake = fakeDb([
      { id: '1', tenantId: '2002', deleted: 0, processStatus: '0' },
    ])
    const startError = await rejectionOf(startPowerFaultPrediction(
      startFake.db,
      contextOf('2002', null),
      { id: '1' },
    ))
    expectPlatformError(startError, 'authorization', 403, MISSING_USER)
    expect(startFake.recorder.updates).toHaveLength(0)

    const processFake = fakeDb([
      { id: '1', tenantId: '2002', deleted: 0, processStatus: '1' },
    ])
    const processError = await rejectionOf(processPowerFaultPrediction(
      processFake.db,
      contextOf('2002', null),
      { id: '1', processDescription: '处理完成' },
    ))
    expectPlatformError(processError, 'authorization', 403, MISSING_USER)
    expect(processFake.recorder.updates).toHaveLength(0)
  })

  test('匿名但行不存在时，业务错误先于 403', async () => {
    const { db } = fakeDb([])
    const error = await rejectionOf(processPowerFaultPrediction(
      db,
      contextOf('2002', null),
      { id: '404', processDescription: '处理完成' },
    ))
    expectBusinessError(error, NOT_FOUND_CODE, NOT_FOUND_MESSAGE)
  })

  test('匿名但状态非法时，状态 400 先于 403', async () => {
    const { db } = fakeDb([
      { id: '1', tenantId: '2002', deleted: 0, processStatus: '2' },
    ])
    const error = await rejectionOf(startPowerFaultPrediction(
      db,
      contextOf('2002', null),
      { id: '1' },
    ))
    expectPlatformError(
      error,
      'validation',
      400,
      '当前状态：已处理；无需重复处理',
    )
  })

  test('匿名且描述为空时，描述 400 先于查行与 403', async () => {
    const { db, recorder } = fakeDb([])
    const error = await rejectionOf(processPowerFaultPrediction(
      db,
      contextOf('2002', null),
      { id: '404', processDescription: '  ' },
    ))
    expectPlatformError(error, 'validation', 400, '处理描述不能为空')
    expect(recorder.queries).toHaveLength(0)
  })
})
