import { describe, expect, test } from 'bun:test'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { AssemblyRoutes } from '../controller/assembly-controller.ts'
import type { ComponentCatalogService } from '../service/component-catalog-service.ts'
import { callRoute } from './support/route-call.ts'

/**
 * `GET /iot/{kind}/assembly/models` 的查询参数解析。
 *
 * 冻结 Kotlin `IotAssemblyController.kt` 在这一条路由上用 `toFlag()`：
 * `true` / `1` / `yes` / `on`（先 trim、大小写不敏感）为真，其余为假。同一份
 * Kotlin 里 `/iot/component/models` 写的是 `latestOnly == "true"`，两条路由的
 * 宽松度不同，所以这里只钉装配这一条，避免把组件库一并放宽成另一种语义。
 *
 * 走真实 `HttpPlugin.handle()` 而不是只读 `RouteSpec`：解析发生在 handler 里，
 * 路由表本身看不到这次转换的结果。
 */

interface Captured {
  keyword: string | null
  latestOnly: boolean
  limit: number
}

/** 只实现被测端点需要的 `models()`；其余成员在构造路由表时不会被碰到。 */
function harness(): { routes: AssemblyRoutes; captured: Captured[] } {
  const captured: Captured[] = []
  const catalog = {
    async models(keyword: string | null, latestOnly: boolean, limit: number) {
      captured.push({ keyword, latestOnly, limit })
      return []
    },
  } as unknown as ComponentCatalogService
  const routes = new AssemblyRoutes(
    null as never, catalog, null as never, null as never,
    null as never, null as never, null as never, null as never, null as never,
  )
  return { routes, captured }
}

const context: HttpContext = {
  principal: { userId: 1, userType: 0, tenantId: '2002', permissions: [], roles: [] },
  visitTenantId: '2002',
}

async function search(query: string): Promise<Captured | undefined> {
  const { routes, captured } = harness()
  const url = `http://contract.test/iot/device/assembly/models${query}`
  await callRoute(routes.deviceHttpPlugin, {
    path: '/iot/device/assembly/models',
    query: new URL(url).searchParams.toString(),
    context,
  })
  return captured[0]
}

describe('GET /iot/device/assembly/models 的 latestOnly', () => {
  test('Kotlin toFlag()：true / 1 / yes / on 都为真，大小写与空白不敏感', async () => {
    for (const value of ['true', 'TRUE', '1', 'yes', 'YES', 'on', ' true ', 'On']) {
      const captured = await search(`?latestOnly=${encodeURIComponent(value)}`)
      expect(captured?.latestOnly, `latestOnly=${value}`).toBe(true)
    }
  })

  test('其余值一律为假：缺省、false、0、空串与未知值', async () => {
    for (const value of [null, 'false', '0', '', 'no', 'off', '2', 'tru e']) {
      const captured = await search(value === null ? '' : `?latestOnly=${encodeURIComponent(value)}`)
      expect(captured?.latestOnly, `latestOnly=${String(value)}`).toBe(false)
    }
  })

  test('关键词与上限原样传入，缺省上限仍是 1000', async () => {
    expect(await search('?latestOnly=on&keyword=%20pump%20&limit=50')).toEqual(
      { keyword: ' pump ', latestOnly: true, limit: 50 },
    )
    expect(await search('')).toEqual({ keyword: null, latestOnly: false, limit: 1000 })
  })
})
