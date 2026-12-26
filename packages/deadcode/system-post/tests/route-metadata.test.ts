import { afterEach, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { routeSpecsOf } from '@zjarlin/platform-http/backend'
import type { LegacyRouteSpec } from '@zjarlin/system-api/shared'
import { POST_EXCEL_ROUTE_SPECS, PostController } from '../backend/index.ts'
import { openPostSqlite, seedPostDatabase, type PostDatabase } from './support/database.ts'

/**
 * `/system/post` 的**接口文档元数据**守卫。
 *
 * 接口库「同步后端 OpenAPI」把每个 operation 变成一张卡片：`summary` 是卡片标题、
 * `tags` 是分栏。没有 `summary` 时标题回落成 `operationId`（`get_system_post_page`），
 * 运维看到的是一个英文标识符；没有 `tags` 时按路径前两段分组。
 *
 * 这条用例守的是**「补了但漏了一条」**这一类缺陷：逐条端点都有 `summary` 比
 * 「我补过岗位了」这种口头结论可靠 —— 九个 CRUD 动作 + 六个别名 + 三条 Excel
 * 一共十七条，漏一条不会有任何编译错误，只会让接口库里多一张看不懂的卡片。
 */

const opened: PostDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

async function harness(): Promise<Context> {
  const database = await openPostSqlite()
  opened.push(database)
  const { db }: { db: Db } = database
  await seedPostDatabase(db)
  const root = new Context()
  await root.plugin(InversifyBackend)
  root.di.bindInstance(GRM_DB, db)
  return root
}

/** 一条路由的文档字段；缺任何一个都当成缺陷，而不是「空字符串也算有」。 */
function metaOf(route: LegacyRouteSpec): { readonly summary: string; readonly tags: readonly string[] } {
  const summary = route.summary
  const tags = route.tags
  if (typeof summary !== 'string' || summary.trim() === '') {
    throw new Error(`${route.method} ${route.path} 没有 summary（卡片标题会回落成 operationId）`)
  }
  if (tags === undefined || tags.length === 0) {
    throw new Error(`${route.method} ${route.path} 没有 tags（分栏会回落成路径前两段）`)
  }
  return { summary, tags }
}

describe('/system/post 的文档元数据', () => {
  test('十七条端点逐条有 summary 与 tag，且分栏只有一个词', async () => {
    const root = await harness()
    const routes = routeSpecsOf(root.di.get(PostController).routeApp)
    expect(routes).toHaveLength(17)
    for (const route of routes) {
      expect(metaOf(route).tags).toEqual(['岗位'])
    }
  })

  test('summary 是「动作 + 对象」，六个 SIMPLE_LIST 别名共用同一句', async () => {
    const root = await harness()
    const routes = routeSpecsOf(root.di.get(PostController).routeApp)
    const summaryOf = (method: string, path: string): string =>
      metaOf(routes.find((route) => route.method === method && route.path === path)!).summary

    expect(summaryOf('POST', '/system/post/create')).toBe('新建岗位')
    expect(summaryOf('PUT', '/system/post/update')).toBe('修改岗位')
    expect(summaryOf('DELETE', '/system/post/delete-list')).toBe('批量删除岗位')
    expect(summaryOf('GET', '/system/post/get')).toBe('按主键查询岗位')
    expect(summaryOf('POST', '/system/post/list-by-condition')).toBe('按条件查询岗位')
    // 六个别名 + `/page` 是同一件事的不同入口（旧 Avue 页面用 `/list`、选择器用
    // `/list-all-simple`），接口库里不该出现六个叫法不同的同一张卡片。
    for (const alias of [
      '/system/post/simple-list',
      '/system/post/list',
      '/system/post/list-all',
      '/system/post/list-by-condition',
      '/system/post/list-simple',
      '/system/post/list-all-simple',
    ]) {
      expect(summaryOf('GET', alias)).toBe('查询岗位列表')
    }
  })

  test('Excel 三条的文档字段与 rawResponse / rawBody 共存（展开不是覆盖）', async () => {
    const root = await harness()
    const routes = routeSpecsOf(root.di.get(PostController).routeApp)
    const exportRoute = routes.find((route) => route.path === '/system/post/export-excel')!
    const templateRoute = routes.find((route) => route.path === '/system/post/get-import-template')!
    const importRoute = routes.find((route) => route.path === '/system/post/import')!

    expect(metaOf(exportRoute).summary).toBe('导出岗位 Excel')
    expect(metaOf(templateRoute).summary).toBe('下载岗位导入模板')
    expect(metaOf(importRoute).summary).toBe('导入岗位')
    // 丢掉这两个开关的后果不是「文档少一段」：`rawResponse` 没了文件字节会被套信封
    // （前端 `.data` 变成 `undefined`），`rawBody` 没了上传体根本不会被转发。
    expect(exportRoute.rawResponse).toBe(true)
    expect(templateRoute.rawResponse).toBe(true)
    expect(importRoute.rawBody).toBe(true)
  })

  test('声明表（POST_EXCEL_ROUTE_SPECS）与路由表读到同一个名字', async () => {
    // 同一张表在两处用：端点账（用例问「应该有哪几条」）与接口文档。两边各写一份
    // 词表就会漂移，而漂移的症状是「文档里叫导入岗位、端点账里叫 import」。
    expect(POST_EXCEL_ROUTE_SPECS.map((spec) => spec.summary)).toEqual([
      '导出岗位 Excel',
      '下载岗位导入模板',
      '导入岗位',
    ])
    expect(POST_EXCEL_ROUTE_SPECS.every((spec) => spec.tags?.length === 1)).toBe(true)
  })
})
