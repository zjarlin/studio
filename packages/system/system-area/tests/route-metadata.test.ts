import { describe, expect, test } from 'bun:test'
import { routeSpecsOf } from '@zjarlin/platform-http/backend'
import { AreaController, type AreaApi, type AreaNode } from '../backend/index.ts'

/**
 * `/system/area` 的**接口文档元数据**判据（`summary` + `tags`）。
 *
 * ## 与 `service.test.ts` 的分工
 *
 * `service.test.ts` 里那条「路由表由实现反查」已经逐字断言了五个 `RouteSpec`
 * （含这两个文档字段）—— 它守的是「端点集合不变」。这里不重复那张表，只守两件
 * 那张表断言不了的事：
 *
 * 1. **五句话各不相同**：五个动作（看树 / 按 IP 反查 / 面包屑 / 改父节点 / 拖拽移动）
 *    各有一句，复制上一行忘改文案是这里最容易犯的错，而结果只是接口库里
 *    两张卡片同名 —— 没有任何功能症状；
 * 2. **分栏只有一个词**：`tags` 多写一个会让同一条端点在接口库里出现在两个分栏下，
 *    `toEqual` 到数组（而不是 `toContain`）才拦得住。
 *
 * 走 `AreaController` 的真构造而不是 `defineHttpPlugin` 的单路由片段：文档字段
 * 一旦被写成「只在某个 `routeKey` 下生效」的常量表，只有经过真 Controller 才看得见。
 */

/** 五个方法各回一个空结果：本文件只读路由表，handler 一次都不会被调用。 */
function stubArea(): AreaApi {
  return {
    async tree(): Promise<AreaNode[]> { return [] },
    async nameByIp(): Promise<string | null> { return null },
    async breadcrumb() { return [] },
    async changeParent() { return true },
    async move() { return true },
  } as unknown as AreaApi
}

describe('/system/area 的接口文档元数据', () => {
  test('五条端点各有独立的中文标题，分栏恒为「地区」', () => {
    const routes = routeSpecsOf(new AreaController(stubArea()).routeApp)

    expect(routes).toHaveLength(5)
    for (const route of routes) {
      const id = `${route.method} ${route.path}`
      expect(typeof route.summary).toBe('string')
      expect((route.summary ?? '').trim().length).toBeGreaterThan(0)
      expect({ id, tags: route.tags }).toEqual({ id, tags: ['地区'] })
    }
    expect(new Set(routes.map((route) => route.summary)).size).toBe(5)
  })

  test('标题是「动作 + 地区」，不含路径字面量（tree / move / get-by-ip）', () => {
    const summaries = routeSpecsOf(new AreaController(stubArea()).routeApp)
      .map((route) => route.summary ?? '')

    // 直接拼路径末段会得到「查询 tree」「按 get-by-ip 反查」——那是路径改了之后
    // 一定会出现的退化写法（`summary: route.path` 看起来很 DRY）。这里钉住
    // 「面向人的中文」这个口径。
    for (const summary of summaries) {
      expect(summary).toContain('地区')
      expect(summary).not.toMatch(/[a-z-]{3,}/)
    }
  })
})
