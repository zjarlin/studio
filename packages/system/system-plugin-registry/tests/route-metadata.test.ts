import { describe, expect, test } from 'bun:test'
import { routeSpecsOf, type RouteSpec } from '@zjarlin/platform-http/backend'
import { PluginRegistryController } from '../backend/controller/plugin-registry-controller.ts'
import type { PluginRegistryService } from '../backend/service/plugin-registry-service.ts'

/**
 * `/system/runtime-plugin` 四条端点的**文档元数据**守卫。
 *
 * ## 为什么单独守这份
 *
 * `summary` 是接口库卡片的标题，`tags` 是它分栏的依据。缺了都不会报错：
 * 卡片标题回落到 `operationId`（`get_system_runtime_plugin`），分栏回落到路径前缀
 * —— 页面照常打得开，只有「卡片叫什么、归哪一栏」悄悄变了。
 *
 * ## 为什么桩传 `{}` 就够
 *
 * `defineRoutes()` 只在构造期**登记** handler，不调用任何服务；`app.routes` 读的是
 * 注册表本身。所以这里不需要真库，也不需要 `PluginRegistryService` 的真实现
 * —— 这条用例要证明的是「声明出来的四个 `detail` 长什么样」，不是服务行为
 * （服务行为由 `model.test.ts` 与宿主契约用例守）。
 *
 * ## `DELETE` 与 `POST /remove` 必须区分
 *
 * 两条都是「删一个条目」，但一条读查询串、一条收请求体。标题必须能分辨，
 * 否则接口库里会出现两张同名卡片，调用方无从选择。
 */

/**
 * 四条端点的路由声明。
 *
 * 返回类型写 `readonly RouteSpec[]`，不写 `ReturnType<PluginRegistryController['routeApp']>['routes']`：
 * `ReturnType<T>` 只接受函数类型，而 `routeApp` 是属性 —— 它会退化成 `any`，于是下面
 * 每个 `route` 参数都是隐式 `any`，`route.tags` / `route.rawBody` 写错字段名也照样绿。
 * `RouteSpec` 是这份形状的唯一真源，直接用它。
 *
 * 从 2026-12-07 起 `routeApp` 是 `createRoutePlugin()` 产出的 **Elysia 实例**，
 * 不再是带 `routes: RouteSpec[]` 的 `HttpPlugin`：声明出来的 `detail` 落在
 * `app.routes[i].hooks.detail`。直接读 `app.routes` 会拿到 Elysia 的原始路由对象，
 * `summary` / `tags` 全是 `undefined`，看起来像「元数据没写」。
 * `routeSpecsOf()` 是这层投影的唯一入口（宿主建插件时也用它）。
 */
function routesOf(): readonly RouteSpec[] {
  const controller = new PluginRegistryController({} as unknown as PluginRegistryService)
  return routeSpecsOf(controller.routeApp)
}

describe('/system/runtime-plugin 的文档元数据', () => {
  test('注册表与制品端点，路径与方法逐条对齐', () => {
    expect(routesOf().map((route) => `${route.method} ${route.path}`)).toEqual([
      'GET /system/runtime-plugin/catalog',
      'GET /system/runtime-plugin/frontend',
      'POST /system/runtime-plugin/installation',
      'GET /system/runtime-plugin',
      'PUT /system/runtime-plugin',
      'DELETE /system/runtime-plugin',
      'POST /system/runtime-plugin/remove',
    ])
  })

  test('四条都有非空中文 summary，且不是路径 / operationId 风格', () => {
    for (const route of routesOf()) {
      const where = `${route.method} ${route.path}`
      const summary = route.summary
      // 先断言存在再收窄：`expect(typeof …).toBe('string')` 不会为 TS 收窄类型，
      // 后面只能写 `summary!` —— 那会把「漏写标题」压成运行时 TypeError。
      if (summary === undefined) throw new Error(`${where} 缺少 summary`)
      expect(summary.trim().length).toBeGreaterThan(0)
      // 下划线是「没写标题、回落成了 operationId」的特征（`get_system_runtime_plugin`）。
      // 不判 `/`：中文标题里「安装 / 启用 / 排序」这种并列用法带空格斜杠是正常的，
      // 真要拦的是**路径字面量**，那由下面的 `/system/` 检查来做。
      expect(summary).not.toContain('_')
      expect(summary).not.toContain('/system/')
      expect(summary).not.toMatch(/[a-z]+_[a-z]+/)
    }
  })

  test('四条同属一个栏目：接口库里不散成两个抽屉', () => {
    for (const route of routesOf()) {
      expect(route.tags).toEqual(['插件注册表'])
    }
  })

  test('两条删除的标题两两不同（查询串 vs 请求体）', () => {
    const routes = routesOf()
    expect(new Set(routes.map((route) => route.summary)).size).toBe(7)
    const deleteRoute = routes.find((route) => route.method === 'DELETE')
    const removeRoute = routes.find((route) => route.method === 'POST')
    // 存在性必须先断言：`find` 落空时下一句会拿 `undefined` 与字符串比，
    // `not.toBe` 照样通过 —— 「路由没了」会被读成「标题不同」。
    expect(deleteRoute).toBeDefined()
    expect(removeRoute).toBeDefined()
    expect(deleteRoute?.summary).not.toBe(removeRoute?.summary)
  })

  test('文档字段没有挤掉行为开关：四条都不收 rawBody、不回 rawResponse', () => {
    for (const route of routesOf()) {
      // 四条都是 JSON 信封端点。挂上 `detail` 时若误写了 `rawBody`/`rawResponse`，
      // 请求体不会按 JSON 解析、响应也不会套信封 —— 而路由表测试恰好不会发现。
      expect({ path: route.path, rawBody: route.rawBody }).toEqual({ path: route.path, rawBody: undefined })
      expect({ path: route.path, rawResponse: route.rawResponse }).toEqual({ path: route.path, rawResponse: undefined })
    }
  })
})
