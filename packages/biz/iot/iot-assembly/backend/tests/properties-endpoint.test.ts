import { expect, test } from 'bun:test'
import { AssemblyRoutes, actionOutputOf } from '../controller/assembly-controller.ts'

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

test('/thing/** 三条子资源端点都已注册', () => {
  // 路径里保留参数占位符：平台层按 Elysia 的 `:key` 语法登记。
  expect(find('GET', '/iot/device/assembly/thing/properties/:key')).toBeDefined()
  expect(find('PUT', '/iot/device/assembly/thing/properties/:key')).toBeDefined()
  expect(find('POST', '/iot/device/assembly/thing/actions/:key')).toBeDefined()
})

test('三条端点都声明了 rawResponse：响应体是值本身，不是统一信封', () => {
  expect(find('GET', '/iot/device/assembly/thing/properties/:key')?.rawResponse).toBe(true)
  expect(find('PUT', '/iot/device/assembly/thing/properties/:key')?.rawResponse).toBe(true)
  expect(find('POST', '/iot/device/assembly/thing/actions/:key')?.rawResponse).toBe(true)
})

test('三条端点都不匿名：与同组其它端点一样要求登录', () => {
  expect(find('GET', '/iot/device/assembly/thing/properties/:key')?.anonymous).toBeFalsy()
  expect(find('PUT', '/iot/device/assembly/thing/properties/:key')?.anonymous).toBeFalsy()
  expect(find('POST', '/iot/device/assembly/thing/actions/:key')?.anonymous).toBeFalsy()
})

/**
 * 动作输出体的三条选取规则（Kotlin `ActionResult.outputs` 的等价物）。
 *
 * 这些边界值得单测，因为它们的失效方式都是「不报错、只是少了一层/多了一层」：
 * 一个输出被包成数组、零输出被当成 `[]`、结果形状不认识时抛错 —— 前端按
 * 「拿到的是值本身」渲染，任何一种都会让按钮显示错内容。
 */
test('动作输出：一个输出就返回那个值本身', () => {
  expect(actionOutputOf({ outputs: [42] })).toBe(42)
  // 0 / false / "" 都是合法输出，不能被 `if (!value)` 吃掉。
  expect(actionOutputOf({ outputs: [0] })).toBe(0)
  expect(actionOutputOf({ outputs: [false] })).toBe(false)
  expect(actionOutputOf({ outputs: [''] })).toBe('')
})

test('动作输出：多个输出返回数组，顺序原样保留', () => {
  expect(actionOutputOf({ outputs: [1, 'two', null] })).toEqual([1, 'two', null])
})

test('动作输出：没有输出是 null，不是空数组也不是抛错', () => {
  expect(actionOutputOf({ outputs: [] })).toBeNull()
  expect(actionOutputOf({})).toBeNull()
  expect(actionOutputOf(null)).toBeNull()
  // 形状不认识的 result（采集侧写了别的列）同样当「没有输出」，不能让整条调用 500。
  expect(actionOutputOf('raw-text')).toBeNull()
  expect(actionOutputOf({ outputs: 'not-an-array' })).toBeNull()
})
