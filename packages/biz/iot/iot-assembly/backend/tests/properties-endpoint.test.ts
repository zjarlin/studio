import { expect, test } from 'bun:test'
import { AssemblyRoutes } from '../controller/assembly-controller.ts'

/**
 * `GET/PUT /iot/{kind}/assembly/thing/properties/{key}` 的注册契约。
 *
 * 为什么要断言 `rawResponse`：这两条端点的语义是「响应体就是那个值本身」，
 * 走统一信封会把读到的 `0` / `false` / `""` 变成 `{"code":0,"data":0}`，
 * 而详情页按「拿到的就是值」渲染。丢了 `rawResponse` 的表现不是报错，
 * 而是页面上多包一层、以及 204 被改写成 200 + 空 body —— 静默走样，
 * 所以用一条断言把开关钉住。
 *
 * 为什么不去调 `handle()` 跑完整请求：那是适配器+数据库+worker 的整链，
 * 归 182 的冒烟与 `tests/*.mjs` 的集成用例；这里只需要「路由表长什么样」。
 */
const specs = (() => {
  // 七个 Service 都不参与路由表构造，只被 handler 闭包捕获。
  const routes = new AssemblyRoutes(
    null as never, null as never, null as never, null as never,
    null as never, null as never, null as never,
  )
  return [...routes.deviceRouteApp.routes, ...routes.productRouteApp.routes]
})()

const find = (method: string, path: string) =>
  specs.find((spec) => spec.method === method && spec.path === path)

test('两条单值属性端点已注册在 /thing/properties/{key} 上', () => {
  // 路径里保留参数占位符：平台层按 Elysia 的 `:key` 语法登记。
  const get = find('GET', '/iot/device/assembly/thing/properties/:key')
  const put = find('PUT', '/iot/device/assembly/thing/properties/:key')
  expect(get).toBeDefined()
  expect(put).toBeDefined()
})

test('两条端点都声明了 rawResponse：响应体是值本身，不是统一信封', () => {
  expect(find('GET', '/iot/device/assembly/thing/properties/:key')?.rawResponse).toBe(true)
  expect(find('PUT', '/iot/device/assembly/thing/properties/:key')?.rawResponse).toBe(true)
})

test('单值端点不匿名：与同组其它端点一样要求登录', () => {
  expect(find('GET', '/iot/device/assembly/thing/properties/:key')?.anonymous).toBeFalsy()
  expect(find('PUT', '/iot/device/assembly/thing/properties/:key')?.anonymous).toBeFalsy()
})
