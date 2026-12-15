/**
 * `IotHomeStatsController` 的唯一端点：`GET /iot/home/statusCount`。
 *
 * 走真实 `HttpPlugin.handle()`，服务用只记录租户的替身。这里证明三件事：
 * 路径与 Kotlin `getMapping("/statusCount")` 逐字一致、路由只认 GET 与访问租户、
 * 文档元数据不会回落到 operationId。设备状态的聚合口径与真库行为由
 * `stats-service.test.ts` 的 SQLite 用例证明。
 */
import { describe, expect, test } from 'bun:test'
import { routeSpecsOf } from '@zjarlin/platform-http/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { IotHomeStatsController } from '../controller/home-stats-controller.ts'
import type { DeviceStatusCount } from '../model/stats-model.ts'
import type { IotStatsService } from '../service/stats-service.ts'
import { callRoute } from './support/route-call.ts'

const ROUTE_KEY = '/iot/home'
const TENANT = '2080523674778288001'

const CONTEXT: HttpContext = {
  principal: { userId: 1, userType: 0, tenantId: TENANT, permissions: [], roles: [] },
  visitTenantId: TENANT,
}

const COUNT: DeviceStatusCount = {
  total: '6',
  state0: '1',
  state1: '2',
  state2: '3',
  state3: '0',
  state4: '0',
}

function harness(): {
  readonly controller: IotHomeStatsController
  readonly tenants: (string | null)[]
} {
  const tenants: (string | null)[] = []
  const service = {
    async deviceStatusCount(tenantId: string | null): Promise<DeviceStatusCount> {
      tenants.push(tenantId)
      return COUNT
    },
  } as unknown as IotStatsService
  return { controller: new IotHomeStatsController(service), tenants }
}

async function request(
  controller: IotHomeStatsController,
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

describe('IotHomeStatsController 的路由表', () => {
  test('只注册冻结控制器的一条 GET /statusCount', () => {
    const { controller } = harness()
    expect(controller.routeKey).toBe(ROUTE_KEY)
    expect(controller.routeApp.routes.map((route) => `${route.method} ${route.path}`)).toEqual([
      `GET ${ROUTE_KEY}/statusCount`,
    ])
  })

  test('声明中文标题与固定的「物联网首页」分栏，且不是匿名路由', () => {
    const { controller } = harness()
    const route = routeSpecsOf(controller.routeApp)[0]
    expect(route?.summary).toBe('查询设备状态数量')
    expect(route?.tags).toEqual(['物联网首页'])
    expect(route?.anonymous).toBeFalsy()
  })
})

describe('IotHomeStatsController 的租户传播', () => {
  test('原样返回六个十进制计数', async () => {
    const { controller, tenants } = harness()
    expect(await request(controller, '/statusCount')).toEqual(COUNT)
    expect(tenants).toEqual([TENANT])
  })

  test('访问租户优先于主体租户；只带主体时回落到主体租户', async () => {
    const { controller, tenants } = harness()
    await request(controller, '/statusCount', {
      principal: { userId: 1, userType: 0, tenantId: '9', permissions: [], roles: [] },
      visitTenantId: '8',
    })
    await request(controller, '/statusCount', {
      principal: { userId: 1, userType: 0, tenantId: '9', permissions: [], roles: [] },
    })
    expect(tenants).toEqual(['8', '9'])
  })
})
