import { describe, expect, test } from 'bun:test'
import { isPlatformError, type HttpContext, type PlatformErrorKind } from '@zjarlin/platform-http-contract/shared'
import { NOT_HANDLED } from '@zjarlin/system-api/shared'
import { type HttpPlugin } from '@zjarlin/platform-http/backend'
import { FaultAlarmController } from '../backend/controller/alarm-controller.ts'
import type { AlarmReportService } from '../backend/service/alarm-report-service.ts'

/**
 * `/iot/fault-alarm/report/**` 的 HTTP 入口契约。
 *
 * 这一层不碰数据库：`AlarmReportService` 用记录桩替换，断言的是「路由把哪个
 * 参数以什么形状交给服务，以及解析失败时给哪条 400」。SQL、时间裁剪与聚合
 * 语义由 `alarm-report.test.ts` 使用真实 SQLite 覆盖。
 *
 * 必须钉住四件事：
 * 1. 四条路径已从 reserved 变成真实路由，`routeApp` 的端点表能查到；
 * 2. 鉴权早于全部参数解析，匿名请求不会因缺参数而先报 400；
 * 3. `from` / `to` 必须是 `Instant.parse` 形状，错误文案区分参数名；
 * 4. `bucketMillis` 越 int32 仍是合法 Long，交给服务层报桶宽范围错误。
 */
const AUTHORIZED: HttpContext = {
  principal: { userId: 1, userType: 2, tenantId: 2002, permissions: [], roles: [] },
  visitTenantId: 2002,
}

interface RecordsInput {
  readonly fromMillis: number
  readonly toMillis: number
  readonly pageNo: number
  readonly pageSize: number
  readonly sortField?: string
  readonly descending?: boolean
  readonly deviceId?: string | null
  readonly levels?: readonly string[]
  readonly types?: readonly string[]
  readonly metric?: string | null
  readonly categoryId?: string | null
}

interface StatisticsInput {
  readonly fromMillis: number
  readonly toMillis: number
  readonly bucketMillis: number
  readonly deviceId?: string | null
  readonly levels?: readonly string[]
  readonly types?: readonly string[]
  readonly metric?: string | null
  readonly categoryId?: string | null
}

interface Calls {
  readonly records: RecordsInput[]
  readonly summary: StatisticsInput[]
  readonly byMetric: StatisticsInput[]
  readonly targets: { readonly metricCode: string; readonly context: HttpContext }[]
}

function recording() {
  const calls: Calls = { records: [], summary: [], byMetric: [], targets: [] }
  const reports = {
    async records(input: RecordsInput) {
      calls.records.push(input)
      return { list: [], total: '0' }
    },
    async summary(input: StatisticsInput) {
      calls.summary.push(input)
      return { total: '0', durationMillis: '0', peakBucketAt: null, peakCount: '0', buckets: [] }
    },
    async byMetric(input: StatisticsInput) {
      calls.byMetric.push(input)
      return []
    },
    async targets(metricCode: string, context: HttpContext) {
      calls.targets.push({ metricCode, context })
      return []
    },
  } as unknown as AlarmReportService
  const app = new FaultAlarmController(reports).routeApp
  return { calls, app }
}

async function call<C extends HttpContext>(
  app: HttpPlugin<C>,
  path: string,
  init: {
    readonly method?: string
    readonly context?: C
    readonly query?: string
  } = {},
): Promise<unknown> {
  const url = `http://route.test${path}${init.query === undefined ? '' : `?${init.query}`}`
  const request = new Request(url, { method: init.method ?? 'GET' })
  return app.handle({
    request,
    path,
    query: new URL(url).searchParams,
    context: init.context ?? (AUTHORIZED as C),
  })
}

async function expectValidation(pending: Promise<unknown>, message: string): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as { kind?: PlatformErrorKind }).kind).toBe('validation')
  expect((thrown as Error).message).toBe(message)
}

describe('/iot/fault-alarm/report/** 的端点表', () => {
  test('四条报表路由都已注册，不是 reserved', () => {
    const { app } = recording()
    const routes = [...app.routes].map((route) => `${route.method} ${route.path}`).sort()
    expect(routes).toEqual([
      'GET /iot/fault-alarm/report/records',
      'GET /iot/fault-alarm/report/statistics',
      'GET /iot/fault-alarm/report/statistics/by-metric',
      'GET /iot/fault-alarm/report/target',
    ])
  })

  test('同前缀下未声明的子路径仍是 NOT_HANDLED', async () => {
    const { app } = recording()
    expect(await call(app, '/iot/fault-alarm/report/missing')).toBe(NOT_HANDLED)
  })
})

describe('/iot/fault-alarm/report/** 的鉴权次序', () => {
  test('匿名请求先 401，不解析缺参或坏参', async () => {
    const { app } = recording()
    for (const path of [
      '/iot/fault-alarm/report/records',
      '/iot/fault-alarm/report/target',
      '/iot/fault-alarm/report/statistics',
      '/iot/fault-alarm/report/statistics/by-metric',
    ]) {
      let thrown: unknown = null
      try {
        await call(app, path, { context: {} as HttpContext })
      } catch (error) {
        thrown = error
      }
      expect(isPlatformError(thrown)).toBe(true)
      expect((thrown as { kind?: PlatformErrorKind }).kind).toBe('authentication')
      expect((thrown as Error).message).toBe('未登录或令牌已失效')
    }
  })
})

describe('/iot/fault-alarm/report/records 的参数交接', () => {
  test('缺省 window 是最近 24h，pageNo/pageSize 是 1/20，order 缺省降序', async () => {
    const { calls, app } = recording()
    const before = Date.now()
    await call(app, '/iot/fault-alarm/report/records')
    const after = Date.now()
    const input = calls.records[0]!
    expect(input.pageNo).toBe(1)
    expect(input.pageSize).toBe(20)
    expect(input.descending).toBe(true)
    expect(input.sortField).toBeUndefined()
    expect(input.toMillis).toBeGreaterThanOrEqual(before)
    expect(input.toMillis).toBeLessThanOrEqual(after)
    expect(input.fromMillis).toBe(input.toMillis - 24 * 60 * 60 * 1000)
  })

  test('from/to 带 Z 与显式偏移都接受，offset 折成 UTC 毫秒', async () => {
    const { calls, app } = recording()
    await call(app, '/iot/fault-alarm/report/records', {
      query: 'from=2026-11-30T08:00:00%2B08:00&to=2026-11-30T11:00:00%2B08:00',
    })
    expect(calls.records[0]?.fromMillis).toBe(Date.parse('2026-11-30T00:00:00Z'))
    expect(calls.records[0]?.toMillis).toBe(Date.parse('2026-11-30T03:00:00Z'))
  })

  test('无时区日期与非法时刻沿用 JVM 的未分类异常路径：500 信封', async () => {
    const { app } = recording()
    for (const query of ['from=2026-11-30', 'to=not-a-date']) {
      let thrown: unknown = null
      try {
        await call(app, '/iot/fault-alarm/report/records', { query })
      } catch (error) {
        thrown = error
      }
      expect(isPlatformError(thrown)).toBe(false)
      expect((thrown as Error | null)?.message).toBe('Instant.parse 失败')
    }
  })

  test('Instant.parse 口径：4 位年份、24:00 与 23:59:60 闰秒', async () => {
    const { calls, app } = recording()
    await call(app, '/iot/fault-alarm/report/records', {
      query: 'from=2026-11-30T23:59:60Z&to=2026-12-01T00:00:00Z',
    })
    // 闰秒归一为 23:59:59。
    expect(calls.records[0]?.fromMillis).toBe(Date.parse('2026-11-30T23:59:59Z'))
    await call(app, '/iot/fault-alarm/report/records', {
      query: 'from=2026-11-30T24:00:00Z&to=2026-12-01T03:00:00Z',
    })
    expect(calls.records[1]?.fromMillis).toBe(Date.parse('2026-12-01T00:00:00Z'))
    await call(app, '/iot/fault-alarm/report/records', {
      query: 'from=2026-11-30t00:00:00z&to=2026-11-30T03:00:00Z',
    })
    expect(calls.records[2]?.fromMillis).toBe(Date.parse('2026-11-30T00:00:00Z'))
  })

  test('Instant.parse 口径：非闰秒位置、窄偏移与非 4 位年份都拒绝', async () => {
    const { app } = recording()
    for (const from of [
      '2026-11-30T00:00:60Z',
      '2026-11-30T23:58:60Z',
      '2026-11-30T00:00:00%2B08',
      '2026-11-30T00:00:00%2B0800',
      '2026-11-30T00:00:00%2B18:01',
      '12026-11-30T00:00:00Z',
      '026-11-30T00:00:00Z',
      '2026-11-30%2000:00:00Z',
    ]) {
      let thrown: unknown = null
      try {
        await call(app, '/iot/fault-alarm/report/records', { query: `from=${from}` })
      } catch (error) {
        thrown = error
      }
      expect((thrown as Error | null)?.message).toBe('Instant.parse 失败')
    }
  })

  test('order=asc 大小写不敏感；ascending 不是升序', async () => {
    const { calls, app } = recording()
    await call(app, '/iot/fault-alarm/report/records', { query: 'order=%20ASC%20' })
    await call(app, '/iot/fault-alarm/report/records', { query: 'order=ascending' })
    expect(calls.records[0]?.descending).toBe(false)
    expect(calls.records[1]?.descending).toBe(true)
  })

  test('sort 白名单大小写不敏感，未知值回落 ALARM_TIME', async () => {
    const { calls, app } = recording()
    await call(app, '/iot/fault-alarm/report/records', { query: 'sort=level' })
    await call(app, '/iot/fault-alarm/report/records', { query: 'sort=unknown' })
    expect(calls.records[0]?.sortField).toBe('LEVEL')
    expect(calls.records[1]?.sortField).toBeUndefined()
  })

  test('筛选参数按并集语义交接；level/type 逗号分隔去空', async () => {
    const { calls, app } = recording()
    await call(app, '/iot/fault-alarm/report/records', {
      query: 'deviceId=2147483648&categoryId=7&level=CRITICAL%2C%20WARNING%2C%20&type=THRESHOLD%2C&metric=%20level%20',
    })
    expect(calls.records[0]).toMatchObject({
      deviceId: '2147483648',
      categoryId: '7',
      levels: ['CRITICAL', 'WARNING'],
      types: ['THRESHOLD'],
      metric: ' level ',
    })
  })

  test('重复参数与非法 Long 都 400', async () => {
    const { app } = recording()
    await expectValidation(
      call(app, '/iot/fault-alarm/report/records', { query: 'deviceId=1&deviceId=2' }),
      '请求参数 deviceId 格式错误',
    )
    await expectValidation(
      call(app, '/iot/fault-alarm/report/records', { query: 'categoryId=abc' }),
      '请求参数 categoryId 格式错误',
    )
  })
})

describe('/iot/fault-alarm/report/target 的参数交接', () => {
  test('缺 metricCode 是 400；显式空串交给服务返回空数组', async () => {
    const { calls, app } = recording()
    await expectValidation(
      call(app, '/iot/fault-alarm/report/target'),
      '请求参数 metricCode 不能为空',
    )
    await call(app, '/iot/fault-alarm/report/target', { query: 'metricCode=' })
    expect(calls.targets).toHaveLength(1)
    expect(calls.targets[0]?.metricCode).toBe('')
    expect(calls.targets[0]?.context).toBe(AUTHORIZED as never)
  })

  test('metricCode 原样交给服务，不做 trim', async () => {
    const { calls, app } = recording()
    await call(app, '/iot/fault-alarm/report/target', { query: 'metricCode=%20level%20' })
    expect(calls.targets[0]?.metricCode).toBe(' level ')
  })
})

describe('/iot/fault-alarm/report/statistics 的参数交接', () => {
  test('桶宽缺省 1h，显式越 int32 仍是合法 Long 并交给服务', async () => {
    const { calls, app } = recording()
    await call(app, '/iot/fault-alarm/report/statistics')
    await call(app, '/iot/fault-alarm/report/statistics/by-metric', { query: 'bucketMillis=2147483648' })
    expect(calls.summary[0]?.bucketMillis).toBe(60 * 60 * 1000)
    // controller 把超出服务上限的值窄化，让服务层报「统计桶宽须在 1 分钟至 24 小时之间」，
    // 而不是在参数解析阶段报格式错误。
    expect(calls.byMetric[0]?.bucketMillis).toBeGreaterThan(24 * 60 * 60 * 1000)
  })

  test('非法 bucketMillis 仍按 Long 格式错误拒绝', async () => {
    const { app } = recording()
    await expectValidation(
      call(app, '/iot/fault-alarm/report/statistics', { query: 'bucketMillis=1.0' }),
      '请求参数 bucketMillis 格式错误',
    )
  })
})
