import { describe, expect, test } from 'bun:test'
import { DatabaseConnectionController } from '../backend/connection/database-connection-controller.ts'

/**
 * `/system/database-connection` 只有在 `DATABASE_DEPLOYMENT` 绑上时才出现在
 * OpenAPI 文档里；`api-docs.test.ts` 的夹具没有这个可选端口，看不到这三条，
 * 于是「缺 summary / tags」曾经在本地文档里静默存在（3 条 operation）。
 *
 * 这里直接看 Controller 交出的 Elysia 路由钩子，不连库、不启服务：只要三条
 * 路由都带中文标题与分栏，文档投影就不会把它们落进未分组。
 */
describe('/system/database-connection 的文档元数据', () => {
  test('GET / PUT / DELETE 都有中文 summary 与 tags', () => {
    const controller = new DatabaseConnectionController({ available: true } as never)
    const routes = controller.routeApp?.routes ?? []
    expect(routes.map((route) => `${route.method} ${route.path}`)).toEqual([
      'GET /system/database-connection',
      'PUT /system/database-connection',
      'DELETE /system/database-connection',
    ])
    for (const route of routes) {
      expect(route.hooks?.detail?.summary).toBeTruthy()
      expect(route.hooks?.detail?.tags).toEqual(['系统'])
    }
  })
})
