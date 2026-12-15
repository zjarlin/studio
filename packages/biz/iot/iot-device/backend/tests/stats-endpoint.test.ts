/**
 * `IotStatsController` 的四条 HTTP 端点行为。
 *
 * 走真实 `HttpPlugin.handle()`，服务用只记录入参的替身：本文件关心的不是聚合
 * SQL（那份由 `stats-service.test.ts` 在真 sql.js 上证明），而是参数在路由层
 * 被读成什么、非法值是否在进入服务前就回 validation，以及访问租户是否原样
 * 传给四个方法。
 *
 * 冻结 Kotlin `IotStatsController` 只有 dashboard / overview / message-trend /
 * device-distribution 四条；`/iot/home/statusCount` 属于另一个控制器，由同目录的
 * `home-stats-endpoint.test.ts` 单独证明，这里不应多出来。
 */
import { describe, expect, test } from 'bun:test'
import { isPlatformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { routeSpecsOf, type AnyElysia, type RouteSpec } from '@zjarlin/platform-http/backend'
import { IotStatsController } from '../controller/stats-controller.ts'
import type { DashboardStats, StatsOverview, StatsTimePoint } from '../model/stats-model.ts'
import type { IotStatsService } from '../service/stats-service.ts'
import { callRoute } from './support/route-call.ts'

const ROUTE_KEY = '/iot/stats'
const TENANT = '2080523674778288001'
const MAX_DATE_MILLIS = 8_640_000_000_000_000

const CONTEXT: HttpContext = {
  principal: { userId: 1, userType: 0, tenantId: TENANT, permissions: [], roles: [] },
  visitTenantId: TENANT,
}

const OVERVIEW: StatsOverview = {
  product: { totalCount: '0', normalCount: '0', disabledCount: '0' },
  device: {
    totalCount: '0',
    onlineCount: '0',
    offlineCount: '0',
    abnormalCount: '0',
    unknownCount: '0',
  },
  online: { currentOnlineCount: '0', yesterdayOnlineCount: '0' },
  message: { todayCount: '0', monthCount: '0' },
}

interface Call {
  readonly method: 'dashboard' | 'overview' | 'messageTrendQuery' | 'deviceDistribution'
  readonly startTime?: string | null
  readonly endTime?: string | null
  readonly tenantId?: string | null
}

function harness(): { readonly controller: IotStatsController; readonly calls: Call[] } {
  const calls: Call[] = []
  const service = {
    async dashboard(startTime: string | null, endTime: string | null, tenantId: string | null): Promise<DashboardStats> {
      calls.push({ method: 'dashboard', startTime, endTime, tenantId })
      return { ...OVERVIEW, messageTrend: [], deviceDistribution: [] }
    },
    async overview(tenantId: string | null): Promise<StatsOverview> {
      calls.push({ method: 'overview', tenantId })
      return OVERVIEW
    },
    async messageTrendQuery(
      startTime: string | null,
      endTime: string | null,
      tenantId: string | null,
    ): Promise<readonly StatsTimePoint[]> {
      calls.push({ method: 'messageTrendQuery', startTime, endTime, tenantId })
      return []
    },
    async deviceDistribution(tenantId: string | null) {
      calls.push({ method: 'deviceDistribution', tenantId })
      return []
    },
  } as unknown as IotStatsService
  return { controller: new IotStatsController(service), calls }
}

async function request(
  controller: IotStatsController,
  path: string,
  context: HttpContext = CONTEXT,
): Promise<unknown> {
  const url = `http://contract.test${ROUTE_KEY}${path}`
  return await callRoute(controller.routeApp, {
    path: url.slice('http://contract.test'.length).split('?')[0] ?? `${ROUTE_KEY}${path}`,
    query: new URL(url).searchParams.toString(),
    context,
  })
}

async function errorOf(
  controller: IotStatsController,
  path: string,
): Promise<{ readonly message: string; readonly status?: number; readonly kind?: string } | null> {
  try {
    await request(controller, path)
    return null
  } catch (error) {
    return error as { readonly message: string; readonly status?: number; readonly kind?: string }
  }
}

function byPath(routes: readonly RouteSpec[]): Map<string, RouteSpec> {
  return new Map(routes.map((route) => [`${route.method} ${route.path}`, route]))
}

describe('IotStatsController 的路由表', () => {
  test('只注册冻结控制器四条 GET，不提供 /iot/home/statusCount', () => {
    const { controller } = harness()
    expect(controller.routeKey).toBe(ROUTE_KEY)
    expect(controller.routeApp.routes.map((route) => `${route.method} ${route.path}`).sort()).toEqual([
      `GET ${ROUTE_KEY}/dashboard`,
      `GET ${ROUTE_KEY}/device-distribution`,
      `GET ${ROUTE_KEY}/message-trend`,
      `GET ${ROUTE_KEY}/overview`,
    ])
    expect((controller.routeApp as AnyElysia & { readonly reserved?: readonly unknown[] }).reserved ?? []).toEqual([])
    expect(controller.routeApp.routes.some((route) => route.path.includes('/iot/home'))).toBe(false)
  })

  test('四条都声明中文 summary 与固定的「物联网仪表盘」分栏', () => {
    const { controller } = harness()
    const routes = byPath(routeSpecsOf(controller.routeApp))
    const expected = new Map([
      [`GET ${ROUTE_KEY}/dashboard`, '查询仪表盘统计'],
      [`GET ${ROUTE_KEY}/overview`, '查询统计总览'],
      [`GET ${ROUTE_KEY}/message-trend`, '查询消息趋势'],
      [`GET ${ROUTE_KEY}/device-distribution`, '查询设备分布'],
    ])
    for (const [id, summary] of expected) {
      const route = routes.get(id)
      expect(route?.summary).toBe(summary)
      expect(route?.tags).toEqual(['物联网仪表盘'])
      expect(route?.anonymous).toBeFalsy()
    }
  })
})

describe('IotStatsController 的参数与租户传播', () => {
  test('dashboard / message-trend 原样传递起止时间与访问租户', async () => {
    const { controller, calls } = harness()
    await request(controller, '/dashboard?startTime=1000&endTime=2000')
    await request(controller, '/message-trend?startTime=%2B3000&endTime=-4000')
    expect(calls).toEqual([
      { method: 'dashboard', startTime: '1000', endTime: '2000', tenantId: TENANT },
      { method: 'messageTrendQuery', startTime: '3000', endTime: '-4000', tenantId: TENANT },
    ])
  })

  test('overview / device-distribution 传递访问租户，没有查询参数', async () => {
    const { controller, calls } = harness()
    await request(controller, '/overview')
    await request(controller, '/device-distribution')
    expect(calls).toEqual([
      { method: 'overview', tenantId: TENANT },
      { method: 'deviceDistribution', tenantId: TENANT },
    ])
  })

  test('缺省参数传 null；空串按非法值拒绝，不进入服务', async () => {
    const { controller, calls } = harness()
    await request(controller, '/dashboard')
    await request(controller, '/message-trend?endTime=2000')
    expect(calls).toEqual([
      { method: 'dashboard', startTime: null, endTime: null, tenantId: TENANT },
      { method: 'messageTrendQuery', startTime: null, endTime: '2000', tenantId: TENANT },
    ])

    const empty = await errorOf(controller, '/dashboard?startTime=&endTime=')
    expect(empty?.message).toBe('请求参数 startTime 格式错误')
    expect(empty?.kind).toBe('validation')
    expect(empty?.status).toBe(400)
    expect(calls).toHaveLength(2)
  })

  test('重复键按 URLSearchParams.get() 取第一个值', async () => {
    const { controller, calls } = harness()
    await request(controller, '/dashboard?startTime=1000&startTime=2000&endTime=3000&endTime=4000')
    expect(calls[0]).toEqual({
      method: 'dashboard',
      startTime: '1000',
      endTime: '3000',
      tenantId: TENANT,
    })
  })

  test('非整数、小数、超 int64 与超出 JS Date 范围都回参数格式错误', async () => {
    const { controller, calls } = harness()
    const invalid = [
      'abc', '1.5', '1e3', '0x10', ' 1', '1 ', '--1', '+', '-',
      '9223372036854775808', '-9223372036854775809',
      '8640000000000001', '-8640000000000001',
    ]
    for (const value of invalid) {
      const error = await errorOf(controller, `/dashboard?startTime=${encodeURIComponent(value)}`)
      expect(error?.message).toBe('请求参数 startTime 格式错误')
      expect(error?.kind).toBe('validation')
      expect(error?.status).toBe(400)
    }
    expect(calls).toEqual([])
  })

  test('Java Long 的端点值接受，前导零与正负号按 Long.parseLong 归一', async () => {
    const { controller, calls } = harness()
    await request(controller, `/dashboard?startTime=0001000&endTime=-1000`)
    await request(controller, `/dashboard?startTime=${MAX_DATE_MILLIS}&endTime=${MAX_DATE_MILLIS}`)
    expect(calls).toEqual([
      {
        method: 'dashboard',
        startTime: '1000',
        endTime: '-1000',
        tenantId: TENANT,
      },
      {
        method: 'dashboard',
        startTime: String(MAX_DATE_MILLIS),
        endTime: String(MAX_DATE_MILLIS),
        tenantId: TENANT,
      },
    ])
  })

  test('访问租户优先于主体租户；只带主体时回落到主体租户', async () => {
    const { controller, calls } = harness()
    await request(controller, '/overview', {
      principal: { userId: 1, userType: 0, tenantId: '9', permissions: [], roles: [] },
      visitTenantId: '8',
    })
    await request(controller, '/overview', {
      principal: { userId: 1, userType: 0, tenantId: '9', permissions: [], roles: [] },
    })
    expect(calls).toEqual([
      { method: 'overview', tenantId: '8' },
      { method: 'overview', tenantId: '9' },
    ])
  })

  test('参数错误是 platformError，不是普通 Error', async () => {
    const { controller } = harness()
    const error = await errorOf(controller, '/dashboard?endTime=not-a-long')
    expect(isPlatformError(error)).toBe(true)
  })
})
