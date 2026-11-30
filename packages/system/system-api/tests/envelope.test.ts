import { describe, expect, test } from 'bun:test'
import { failureEnvelope, successEnvelope } from '../backend/envelope.ts'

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
