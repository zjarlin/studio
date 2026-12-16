import { expect, test } from 'bun:test'
import { routeSpecsOf } from '@zjarlin/platform-http/backend'
import { exactIntegerTextAt, jsonTokenText } from '@zjarlin/json-kit/shared'
import { rawJsonNumber } from '../../shared/json-token.ts'
import {
  AssemblyRoutes,
  actionOf,
  actionOutputOf,
  jsonResponse,
  operationInputOf,
  propertyOf,
  receiveAnyJson,
  receiveIndexedBody,
} from '../controller/assembly-controller.ts'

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
    null as never, null as never, null as never, null as never, null as never,
  )
  return [...routeSpecsOf(routes.deviceHttpPlugin), ...routeSpecsOf(routes.productHttpPlugin)]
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


/**
 * 那三条 `rawResponse` 端点回的是**裸 JSON**，`content-length` 得由生产者写。
 *
 * ## 为什么这条必须在这里钉住
 *
 * 适配器（`system-api` 的 `legacy-app.ts`）处理 `HEAD` 的方式是：跑一遍 `GET` 的
 * 处理器、把正文丢掉、再 `new Response(null, { headers })` 交出去 —— 与 Ktor 的
 * `AutoHeadResponse` 同形。那之后运行时**量不到长度**：实测 `Bun.serve` 在
 * `body: null` 上一律发 `Content-Length: 0`。
 *
 * 于是修前 `HEAD /iot/device/assembly/thing/properties/<key>` 对客户端说
 * 「这个属性的值是 0 字节」，而 `GET` 有内容。**探测型客户端**（前端的
 * 「先 HEAD 看一下有没有值」、CDN、健康检查）都会据此判成空。
 *
 * ## 为什么断言 `jsonResponse` 而不是整条路由
 *
 * 这一层拿不到真 socket，而 `body: null` → 线上 `0` 那一步发生在运行时里。
 * 这里能钉的是「生产者写了这个头、且值等于正文的**字节**数」；线上那一段由
 * 台账里的 `backend-ts/audit-*.tmp.ts` 真服务对拍记录（本轮 9 条端点 × GET/HEAD
 * 逐条与 JVM 一致）。
 */
test('裸露 JSON 响应自带 content-length：HEAD 的长度只有生产者知道', () => {
  // 中文必须走**字节**：`"配电柜"` 是 3 个码元、9 个字节。
  const value = { key: '配电柜', quality: 'OK' }
  const text = JSON.stringify(value)
  expect(text.length).toBeLessThan(Buffer.byteLength(text, 'utf8'))

  const response = jsonResponse(value)
  expect(response.headers.get('content-length')).toBe(String(Buffer.byteLength(text, 'utf8')))
  expect(response.headers.get('content-type')).toBe('application/json')
})

test('合法但「假值」的读到值也带正确长度（0 / false / "" 不能被当成空响应）', async () => {
  for (const value of [0, false, '', null, [], {}]) {
    const text = JSON.stringify(value ?? null)
    const response = jsonResponse(value)
    expect(response.headers.get('content-length')).toBe(String(Buffer.byteLength(text, 'utf8')))
    // 长度与实际字节数一致，不是「算完就丢」。
    expect(Number(response.headers.get('content-length')))
      .toBe(Buffer.byteLength(await response.text(), 'utf8'))
  }
})

test('裸 JSON 响应遇到 bigint 与保真数字标记时按协议写出，不抛序列化异常', async () => {
  const response = jsonResponse({
    big: 9223372036854775807n,
    exact: rawJsonNumber('9223372036854775807'),
  })

  expect(await response.text()).toBe('{"big":"9223372036854775807","exact":9223372036854775807}')
})

test('Thing 任意 JSON 请求体保留裸 19 位整数原文', () => {
  const value = receiveAnyJson('9223372036854775807', 'application/json')
  expect(jsonTokenText(value)).toBe('9223372036854775807')
})

test('批量写/调用与动作常量保留裸 19 位整数原文', () => {
  const operationBody = receiveIndexedBody(
    '{"requestKey":"r1","expectedRevision":"1","key":"level","value":9223372036854775807}',
    'application/json',
  )
  const operation = operationInputOf(operationBody.body)
  expect(jsonTokenText(operation.value)).toBe('9223372036854775807')

  const actionBody = receiveIndexedBody(
    '{"actions":[{"key":"run","steps":[{"kind":"WRITE","value":9223372036854775807}]}]}',
    'application/json',
  )
  const action = actionOf((actionBody.body.actions as readonly unknown[])[0], actionBody.origin)
  expect(jsonTokenText(action.steps?.[0]?.value)).toBe('9223372036854775807')
})

test('点位 parameters 的原对象身份保留，内部 19 位整数仍可写回原文', () => {
  const { body, origin } = receiveIndexedBody(
    '{"properties":[{"key":"level","connectionId":"c1","parameters":{"threshold":9223372036854775807}}]}',
    'application/json',
  )
  const property = propertyOf((body.properties as readonly unknown[])[0], origin)

  expect(exactIntegerTextAt(property.parameters, 'threshold')).toBe('9223372036854775807')
})
