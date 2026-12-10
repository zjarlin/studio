import { describe, expect, test } from 'bun:test'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { HttpContext as ContractContext } from '@zjarlin/platform-http-contract/shared'
import { assemblyOwnerTextOf } from '../assembly-id.ts'
import { AssemblyRoutes } from '../controller/assembly-controller.ts'
import type { ComponentCatalogService } from '../service/component-catalog-service.ts'
import type { TelemetryQueryService } from '../service/telemetry-query-service.ts'
import { ktorIntOrNull, ktorLongTextOrNull, ktorTextOrNull } from '../ktor-query.ts'

/**
 * 查询参数的**绑定与校验顺序**。
 *
 * 冻结 Kotlin 的这些值来自 `val x: T? by call.queryParameters` 委托属性：委托在
 * **用到时才读**，所以「声明顺序」与「读取顺序」不是一回事。两条差异都会变成
 * 用户可见的错误文案：
 *
 * - `?limit=abc` 在绑定期是 400 `请求参数 limit 格式错误`（Ktor 的
 *   `ParameterConversionException`），不是「静默当作没传」；
 * - `?from=2026-12-01`（无时区）在 `Instant.parse` 里是 `DateTimeParseException`，
 *   不属于 `StatusPages` 的语义分支，最终是 **500** 信封；
 * - `?propertyId=` 的空白串在 `toLongOrNull()` 里失败 → 400 `资源标识不合法`，
 *   而 `?propertyId=<数字>` 合法、`null` 才是「不筛」。
 *
 * 下面每条期望都对应 `:48099`（冻结 JVM）的一次实测，表格写在
 * `docs/pending/ts-backend-migration/migration-ledger.md` 的对应轮次里。
 */

const context: ContractContext = {
  principal: { userId: 1, userType: 0, tenantId: '2002', permissions: [], roles: [] },
  visitTenantId: '2002',
}

interface TelemetryCapture {
  readonly startMillis?: number
  readonly endMillis?: number
  readonly from?: string | null
  readonly to?: string | null
  readonly pageNo?: number | null
  readonly pageSize?: number | null
  readonly propertyKey?: string | null
  readonly propertyId?: string | null
  readonly limit?: number | null
  readonly bucketMillis?: string | null
  readonly after?: string | null
  readonly component?: string | null
}

/**
 * 只实现被测端点需要的成员：其余成员在构造路由表时不会被读到，调用到的端点
 * 会抛「未被桩替换」，避免测试在无意中走到真实查询。
 */
function assemblyHarness(): {
  routes: AssemblyRoutes
  modelsCalls: Array<{ keyword: string | null; latestOnly: boolean; limit: number }>
  telemetryCalls: Array<{ method: string; query: TelemetryCapture }>
} {
  const modelsCalls: Array<{ keyword: string | null; latestOnly: boolean; limit: number }> = []
  const telemetryCalls: Array<{ method: string; query: TelemetryCapture }> = []
  const catalog = {
    async models(keyword: string | null, latestOnly: boolean, limit: number) {
      modelsCalls.push({ keyword, latestOnly, limit })
      return []
    },
  } as unknown as ComponentCatalogService
  const telemetry = {
    async history(_kind: string, _id: string, _tenant: string | null, query: TelemetryCapture) {
      telemetryCalls.push({ method: 'history', query })
      return []
    },
    async historyPage(_kind: string, _id: string, _tenant: string | null, query: TelemetryCapture) {
      telemetryCalls.push({ method: 'historyPage', query })
      return { list: [], total: 0 }
    },
    async statistics(_kind: string, _id: string, _tenant: string | null, query: TelemetryCapture) {
      telemetryCalls.push({ method: 'statistics', query })
      return []
    },
    async bucketStatistics(_kind: string, _id: string, _tenant: string | null, query: TelemetryCapture) {
      telemetryCalls.push({ method: 'bucketStatistics', query })
      return []
    },
    async events(_kind: string, _id: string, _tenant: string | null, after: string | null) {
      telemetryCalls.push({ method: 'events', query: { after } })
      return []
    },
    async preview(_kind: string, _id: string, _tenant: string | null, component: string | null) {
      telemetryCalls.push({ method: 'preview', query: { component } })
      return []
    },
  } as unknown as TelemetryQueryService
  const routes = new AssemblyRoutes(
    null as never, catalog, null as never, telemetry,
    null as never, null as never, null as never, null as never, null as never,
  )
  return { routes, modelsCalls, telemetryCalls }
}

/**
 * 走真实 `RouteApp.handle()`。语义错误在 handler 里以异常抛出（旧协议适配器把它
 * 翻成 `{code, msg}` 信封），所以这里捕异常、取 `message`。
 */
async function thrownBy(path: string, method: 'GET' | 'POST' = 'GET'): Promise<string | null> {
  return (await errorOf(path, method))?.message ?? null
}

/**
 * 返回 handler 抛出的错误本体：`Instant.parse` 那两支要判「是不是**普通** `Error`」
 * —— 普通 `Error` 由适配器归一成 500 信封，`platformError('validation', …)` 是 400。
 */
async function errorOf(
  path: string,
  method: 'GET' | 'POST' = 'GET',
  harness = assemblyHarness(),
): Promise<(Error & { kind?: string }) | null> {
  const url = `http://contract.test/iot/device${path}`
  try {
    await harness.routes.deviceRouteApp.handle({
      request: new Request(url, { method }),
      path: new URL(url).pathname,
      query: new URL(url).searchParams,
      context,
    })
  } catch (error) {
    return error instanceof Error ? error as Error & { kind?: string } : new Error(String(error))
  }
  return null
}

const messageOf = thrownBy

describe('ktor-query：Ktor 查询参数委托', () => {
  test('ktorTextOrNull：缺席是 null，空串是空串，重复键是 400', () => {
    expect(ktorTextOrNull(new URLSearchParams(''), 'keyword')).toBeNull()
    expect(ktorTextOrNull(new URLSearchParams('keyword='), 'keyword')).toBe('')
    expect(ktorTextOrNull(new URLSearchParams('keyword=%20x%20'), 'keyword')).toBe(' x ')
    expect(() => ktorTextOrNull(new URLSearchParams('keyword=a&keyword=b'), 'keyword'))
      .toThrow('请求参数 keyword 格式错误')
  })

  test('ktorIntOrNull：空串 / 小数 / 科学计数 / 越 int32 都是 400', () => {
    expect(ktorIntOrNull(new URLSearchParams(''), 'limit')).toBeNull()
    expect(ktorIntOrNull(new URLSearchParams('limit=-2147483648'), 'limit')).toBe(-2147483648)
    expect(ktorIntOrNull(new URLSearchParams('limit=2147483647'), 'limit')).toBe(2147483647)
    for (const text of ['', 'abc', '1.5', '1e3', '2147483648', ' 1', '1 ', '0x10']) {
      expect(() => ktorIntOrNull(new URLSearchParams(`limit=${encodeURIComponent(text)}`), 'limit'), text)
        .toThrow('请求参数 limit 格式错误')
    }
  })

  test('ktorLongTextOrNull：返回十进制字符串，越 int64 是 400', () => {
    expect(ktorLongTextOrNull(new URLSearchParams('bucketMillis=9223372036854775807'), 'bucketMillis'))
      .toBe('9223372036854775807')
    expect(ktorLongTextOrNull(new URLSearchParams('bucketMillis=%2B5'), 'bucketMillis')).toBe('5')
    expect(() => ktorLongTextOrNull(new URLSearchParams('bucketMillis=9223372036854775808'), 'bucketMillis'))
      .toThrow('请求参数 bucketMillis 格式错误')
  })
})

describe('GET /assembly/models 的绑定顺序', () => {
  test('keyword 先于 latestOnly 先于 limit（Kotlin 的读取顺序）', async () => {
    // 实测：三个都重复 → keyword；keyword 重复 + limit 非法仍是 keyword。
    expect(await messageOf('/assembly/models?id=1&keyword=a&keyword=b&limit=abc&latestOnly=1&latestOnly=1'))
      .toBe('请求参数 keyword 格式错误')
    expect(await messageOf('/assembly/models?id=1&limit=abc&latestOnly=1&latestOnly=1'))
      .toBe('请求参数 latestOnly 格式错误')
    expect(await messageOf('/assembly/models?id=1&limit=abc&latestOnly=a'))
      .toBe('请求参数 limit 格式错误')
  })
})

describe('GET /assembly/history 的绑定顺序', () => {
  test('to / from 绑定先于 limit；Instant.parse 先于条数范围', async () => {
    // 实测：`?to=a&to=b` → 请求参数 to；`?from=a&from=b` → 请求参数 from。
    expect(await messageOf('/assembly/history?id=1&to=a&to=b&from=a&from=b&limit=abc'))
      .toBe('请求参数 to 格式错误')
    expect(await messageOf('/assembly/history?id=1&from=a&from=b&limit=abc'))
      .toBe('请求参数 from 格式错误')
    // `?from=2026-12-01`（无时区）在 JVM 是 500 信封：`DateTimeParseException` 不是
    // `StatusPages` 的语义分支。这里判「普通 Error（无 kind）」—— 适配器据此走
    // 未知异常那一支；若它被写成 `platformError('validation', …)`，就成了 400。
    // 适配器把未知异常标成 `kind: 'unknown'`（→ 500 信封），语义错误是
    // `kind: 'validation'`（→ 400）。这里两类都判清。
    const bare = await errorOf('/assembly/history?id=1&from=2026-12-01')
    expect(bare?.kind).toBe('unknown')
    expect(bare?.message).toBe('Instant.parse 失败')
    // 范围合法时，`limit=abc` 才是绑定错误；`limit=0` 是服务层范围错误。
    expect(await messageOf('/assembly/history?id=1&limit=abc&from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z'))
      .toBe('请求参数 limit 格式错误')
    // 条数范围在服务层（桩替不到），由 `assembly-read-sqljs.test.ts` 的真夹具覆盖。
  })
})

describe('GET /assembly/statistics/buckets 的绑定顺序', () => {
  test('无 propertyId 时不绑定 bucketMillis（presence 检查先于 Long 转换）', async () => {
    // 实测：`?bucketMillis=abc`（无 propertyId）→ propertyId 不能为空。
    // 路由层若先绑 bucketMillis，会先报「请求参数 bucketMillis 格式错误」；
    // 这里用桩断言「没绑」：交给 service 的是 null。
    const { routes, telemetryCalls } = assemblyHarness()
    const url = 'http://contract.test/iot/device/assembly/statistics/buckets?id=1&bucketMillis=abc'
    await routes.deviceRouteApp.handle({
      request: new Request(url),
      path: new URL(url).pathname,
      query: new URL(url).searchParams,
      context,
    })
    expect(telemetryCalls[0]?.query).toMatchObject({ propertyId: null, bucketMillis: null })
    // 实测：`?from=bad&propertyId=a&propertyId=b` → 500（Instant.parse 在绑定之前求值）。
    const bare = await errorOf('/assembly/statistics/buckets?id=1&from=bad&propertyId=a&propertyId=b')
    expect(bare?.kind).toBe('unknown')
    expect(bare?.message).toBe('Instant.parse 失败')
    // 实测：`?propertyId=abc&bucketMillis=abc` → 参数格式错误（绑定在 service 调用时）。
    expect(await messageOf('/assembly/statistics/buckets?id=1&propertyId=abc&bucketMillis=abc'))
      .toBe('请求参数 bucketMillis 格式错误')
    // 范围/桶宽/nodeId 的顺序在服务层，桩替不到；那三条断言在
    // `assembly-read-sqljs.test.ts` 的「statistics/buckets 校验顺序」里跑真夹具。
  })
})

describe('GET /assembly/events 的游标绑定', () => {
  test('重复键是 400 参数格式错误，且先于资产解析', async () => {
    expect(await messageOf('/assembly/events?id=abc&after=1&after=2'))
      .toBe('请求参数 after 格式错误')
  })

  test('单值原样传给服务层（空串不是缺失）', async () => {
    const { routes, telemetryCalls } = assemblyHarness()
    const url = 'http://contract.test/iot/device/assembly/events?id=1&after='
    await routes.deviceRouteApp.handle({
      request: new Request(url),
      path: '/iot/device/assembly/events',
      query: new URL(url).searchParams,
      context,
    })
    expect(telemetryCalls[0]).toEqual({ method: 'events', query: { after: '' } })
  })
})

describe('POST /assembly/read 的 component', () => {
  test('component 原样传入（不 trim），空白串与 ` core ` 都保留', async () => {
    for (const value of ['', ' core ', '\t']) {
      const { routes, telemetryCalls } = assemblyHarness()
      const url = `http://contract.test/iot/device/assembly/read?id=1&component=${encodeURIComponent(value)}`
      await routes.deviceRouteApp.handle({
        request: new Request(url, { method: 'POST' }),
        path: '/iot/device/assembly/read',
        query: new URL(url).searchParams,
        context,
      })
      expect(telemetryCalls[0]).toEqual({ method: 'preview', query: { component: value } })
    }
  })
})

describe('assemblyOwnerTextOf 与参数绑定的先后', () => {
  test('缺 id / 重复 id 是绑定错误；空串留给 service 的数值判据', () => {
    expect(() => assemblyOwnerTextOf(new URLSearchParams(''))).toThrow('请求参数 id 不能为空')
    expect(() => assemblyOwnerTextOf(new URLSearchParams('id=1&id=2'))).toThrow('请求参数 id 格式错误')
    expect(assemblyOwnerTextOf(new URLSearchParams('id='))).toBe('')
  })
})

// 让 `HttpContext` 的类型参数被真正用到：上面的 harness 只依赖平台契约的上下文形状。
export type _Context = HttpContext
