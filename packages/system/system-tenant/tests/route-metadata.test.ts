import { describe, expect, test } from 'bun:test'
import { routeSpecsOf, type AnyElysia } from '@zjarlin/platform-http/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  TenantPackageReadService,
  TenantPackageWriteService,
  TenantReadService,
  TenantSiteService,
  TenantWriteService,
  tenantPackageHttpPlugin,
  tenantHttpPlugin,
} from '../backend/index.ts'

/**
 * `/system/tenant` 与 `/system/tenant-package` 的**接口文档元数据**判据。
 *
 * ## 为什么单独一个文件
 *
 * `summary` / `tags` 只进 Elysia 的 `detail` 槽，不参与任何运行期判断：写漏一条、
 * 或者 `get-by-website` 那次「匿名 + 文档字段」的合并写错，功能用例全绿，
 * 症状只出现在生成的 OpenAPI 里（卡片标题回落到 `operationId`、
 * 「按域名解析租户」那条掉进未分组，或者更糟 —— 匿名标注被第二个 `detail`
 * 覆盖掉，于是登录页按域名找租户变成 401）。
 *
 * ## 用记录实现而不是真库
 *
 * 这里断言的全是**路由表**（`HttpPlugin.routes`），handler 一次都不会被调用；
 * 注入什么服务因此无关紧要。与 `route.test.ts` 同一套最小实现，
 * 但**不复用**它的 helper —— 那个文件的自述是「协议契约」，将来它改夹具时
 * 不该连带改这一份。
 */

/** 读侧打桩：只要求签名对得上，本文件不会调用它。 */
const READ = {
  async findSimpleList() { return [] },
  async findPage() { return { list: [], total: '0' } },
  async findListByCondition() { return [] },
  async findOne() { return null },
  async resolve() { return null },
}

/** 写侧打桩：同上。 */
const WRITE = {
  async create() { return {} },
  async upsert() { return {} },
  async update() { return 1 },
  async delete() { return true },
  async deleteList() { return true },
}

function tenant(): AnyElysia {
  return tenantHttpPlugin(
    READ as unknown as TenantReadService,
    READ as unknown as TenantSiteService,
    WRITE as unknown as TenantWriteService,
  )
}

function packages(): AnyElysia {
  return tenantPackageHttpPlugin(
    READ as unknown as TenantPackageReadService,
    WRITE as unknown as TenantPackageWriteService,
  )
}

/** 逐条断言「有中文标题 + 分栏恒为「租户」」；返回断言过的条数。 */
function expectDocumented(app: AnyElysia, expected: number): void {
  const routes = routeSpecsOf(app)
  expect(routes).toHaveLength(expected)
  for (const route of routes) {
    const id = `${route.method} ${route.path}`
    expect(typeof route.summary).toBe('string')
    expect((route.summary ?? '').trim().length).toBeGreaterThan(0)
    // 数组逐字断言：多写一个 tag 会让这条端点在接口库里同时出现在两个分栏下。
    expect({ id, tags: route.tags }).toEqual({ id, tags: ['租户'] })
  }
}

describe('/system/tenant 的接口文档元数据', () => {
  test('十五条全部有标题，分栏恒为「租户」', () => {
    expectDocumented(tenant(), 15)
  })

  test('六个别名与 page 共用同一句「查询租户列表」的措辞，不是六种叫法', () => {
    const routes = routeSpecsOf(tenant())
      .filter((route) => route.method === 'GET')
      .map((route) => `${route.path} -> ${route.summary}`)

    // 六个别名在 Kotlin 里是 `SIMPLE_LIST_PATHS.forEach` 里的同一个 lambda，
    // 接口库里因此该是六张同标题的卡片（点开路径不同）。逐条编一句
    // 「查询租户列表（别名 list-all-simple）」只会让人以为它们是六件事。
    for (const alias of ['simple-list', 'list', 'list-all', 'list-by-condition', 'list-simple', 'list-all-simple']) {
      expect(routes).toContain(`/system/tenant/${alias} -> 查询租户列表`)
    }
  })

  test('get-by-website 的匿名标注与文档字段在同一份 detail 里（丢掉它会变成 401）', () => {
    const route = routeSpecsOf(tenant()).find(
      (route) => route.method === 'GET' && route.path === '/system/tenant/get-by-website',
    )
    // 三个键一起断言：`anonymous` 是这条端点**唯一**的鉴权真相，
    // 而 `summary` / `tags` 是新加的文档字段 —— 三者必须同时存在，
    // 因为 Elysia 的 `detail` 是单槽，写两份对象会整个替换。
    expect(route).toEqual({
      method: 'GET',
      path: '/system/tenant/get-by-website',
      anonymous: true,
      summary: '按域名解析租户',
      tags: ['租户'],
    })
  })
})

describe('/system/tenant-package 的接口文档元数据', () => {
  test('十四条全部有标题，分栏同样是「租户」（两个资源同一屏的两张 tab）', () => {
    expectDocumented(packages(), 14)
  })

  test('标题里的对象是「租户套餐」而不是路径末段 tenant-package', () => {
    const page = routeSpecsOf(packages()).find(
      (route) => route.method === 'GET' && route.path === '/system/tenant-package/page',
    )
    expect(page?.summary).toBe('分页查询租户套餐')
  })

  test('两条 routeKey 的标题不串味：租户的标题里不出现「套餐」', () => {
    const summaries = routeSpecsOf(tenant()).map((route) => route.summary ?? '')

    // 复制 `tenantHttpPlugin` 改成 `tenantPackageHttpPlugin` 时最容易忘的就是
    // 把 `TENANT_META` 换掉 —— 编译通过、功能正确，只有接口库里十六条标题
    // 写着「租户」。这条断言是那个错误唯一会红的地方。
    for (const summary of summaries) {
      expect(summary).not.toContain('套餐')
    }
  })
})
