import { describe, expect, test } from 'bun:test'
import { failureEnvelope, jsonResponse, successEnvelope } from '../backend/envelope.ts'

/**
 * 旧协议信封的**键序**。
 *
 * 键序是 JVM 逐字对拍的一部分：前端虽然按 JSON 解析、不在意顺序，但迁移判据是
 * 「同一请求两端（JVM / TS）同结果」，而验收脚本比的是字符串字面量。顺序反了以后
 * 每一条对拍都会掉进「仅信封键序」这个偏差桶（台账里曾记到 70 / 78 / 117 / 230 条），
 * 真正的 `data` 分叉被掩盖在里面看不出来。
 *
 * Kotlin `CommonResult` 的序列化顺序是 `code → msg → data`；182 实测的响应体逐字是
 * `{"code":0,"msg":"","data":0}`（`Content-Length: 28`，见
 * `backend-ts/tests/contracts/post.test.ts` 的 `/system/post/import` 用例）。
 *
 * 断言直接落在 `JSON.stringify` 的输出上而不是 `toEqual`：后者只看键值集合，
 * 顺序改了照样绿 —— 这正是当初漏掉它的原因。
 */
describe('旧协议信封键序：code → msg → data', () => {
  test('成功信封逐字等于 JVM', () => {
    expect(JSON.stringify(successEnvelope(0))).toBe('{"code":0,"msg":"","data":0}')
  })

  test('失败信封逐字等于 JVM', () => {
    expect(JSON.stringify(failureEnvelope(400, 'x'))).toBe('{"code":400,"msg":"x","data":null}')
  })

  test('键序与 `data` 的形状无关（对象 / 数组 / null 都不重排）', () => {
    expect(JSON.stringify(successEnvelope({ b: 1, a: 2 }))).toBe(
      '{"code":0,"msg":"","data":{"b":1,"a":2}}',
    )
    expect(JSON.stringify(successEnvelope(null))).toBe('{"code":0,"msg":"","data":null}')
    expect(JSON.stringify(failureEnvelope(401, '未登录或令牌已失效'))).toBe(
      '{"code":401,"msg":"未登录或令牌已失效","data":null}',
    )
  })

  test('成功信封仍是 28 字节（与 182 实测的 `Content-Length` 同长）', () => {
    expect(Buffer.byteLength(JSON.stringify(successEnvelope(0)), 'utf8')).toBe(28)
  })
})

/**
 * `jsonResponse` 自带的 `content-length`。
 *
 * ## 为什么这个头必须由生产者写
 *
 * 适配器（`legacy-app.ts`）把 `HEAD` 按 Ktor `AutoHeadResponse` 的形状处理：跑一遍
 * `GET` 的处理器，**把正文丢掉**、再 `new Response(null, { headers })` 交出去。
 * 到了那一步，运行时已经不知道原来的长度了 —— 实测（真 `Bun.serve` + 裸 socket
 * 看线上字节）`body: null` 会发 `Content-Length: 0`，而正文存在时运行时会按真实
 * 字节算（哪怕调用方给了一个不匹配的值也会被改对）。
 *
 * 于是修前对外是这样的：
 *
 * | 请求 | JVM | 本仓（修前） |
 * | --- | --- | --- |
 * | `GET  /system/dept/list` | `Content-Length: 6165` | `6165` |
 * | `HEAD /system/dept/list` | `Content-Length: 6165` | `0` |
 *
 * `0` 会被 `HttpURLConnection` / Go `http.Client` / 浏览器读成「这个资源是空的」。
 *
 * ## 为什么断言落在 `headers.get` 而不是线上字节
 *
 * 这一层能验的是「生产者有没有写这个头」，而 `body: null` 与线上字节那两步发生在
 * 运行时里（`Bun.serve`），包内用例拿不到 socket。线上那一段的证据记在台账里，
 * 由 `backend-ts/audit-*.tmp.ts` 这类真服务脚本对拍（本轮 9 条端点 × GET/HEAD
 * 逐条与 JVM 一致）。
 */
describe('jsonResponse 的 content-length：HEAD 的长度只有生产者知道', () => {
  test('写的是**字节**数，不是 UTF-16 码元数', () => {
    const response = jsonResponse(successEnvelope('中文'))
    const body = '{"code":0,"msg":"","data":"中文"}'
    // `JSON.stringify` 里那两个字各占 3 字节，所以字节数 = 码元数 + 4。
    expect(body.length).toBe(Buffer.byteLength(body, 'utf8') - 4)
    expect(response.headers.get('content-length')).toBe(String(Buffer.byteLength(body, 'utf8')))
  })

  test('每种信封形状的长度都与正文逐字节相当', () => {
    const values = [
      successEnvelope(0),
      successEnvelope(null),
      successEnvelope([]),
      successEnvelope({ id: 1, name: '配电柜' }),
      failureEnvelope(404, '请求地址不存在'),
      failureEnvelope(401, '未登录或令牌已失效'),
    ]
    for (const value of values) {
      const response = jsonResponse(value)
      expect(response.headers.get('content-length'))
        .toBe(String(Buffer.byteLength(JSON.stringify(value), 'utf8')))
    }
  })

  test('HTTP 状态码不影响长度（404 信封也带）', () => {
    const response = jsonResponse(failureEnvelope(404, '请求地址不存在'), 404)
    expect(response.status).toBe(404)
    expect(response.headers.get('content-length')).toBe(
      String(Buffer.byteLength(JSON.stringify(failureEnvelope(404, '请求地址不存在')), 'utf8')),
    )
  })

  test('长度与实际读出的字节数一致（不是「算完就丢」）', async () => {
    const response = jsonResponse(successEnvelope({ 名称: '玻璃产线低压受总' }))
    const text = await response.text()
    expect(Number(response.headers.get('content-length'))).toBe(Buffer.byteLength(text, 'utf8'))
  })
})
