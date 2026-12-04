import { describe, expect, test } from "bun:test"

import {
  PLATFORM_ERROR_MESSAGES,
  PLATFORM_ERROR_STATUS,
  PLATFORM_SUCCESS_CODE,
  TENANT_HEADER,
  VISIT_TENANT_HEADER,
  hasAnyGrant,
  isPlatformError,
  javaDoubleText,
  jsonNumberValue,
  jsonSourceFidelityAvailable,
  parseJsonPreservingIntegers,
  parseJsonPreservingNumbers,
  parseJsonTextPreservingNumbers,
  exactIntegerTextOf,
  isExactIntegerText,
  isSuccessCode,
  platformError,
  requirePrincipal,
  userIdOf,
  visitTenantIdOf,
  type HttpContext,
  type LoginPrincipal,
} from "../shared/index.ts"

/**
 * `shared/` 是浏览器也会 import 的那一半，它的缺陷不会在编译期暴露：
 *
 * **错误码映射错** —— `conflict` 映射成 400，前端就不再弹「记录已存在」。
 * 判据表只有这一份，功能包与前端都读它，所以这里逐条钉死。
 *
 * 后端只有 REST：语义错误的状态码由 `platformError` 直接写在 `status` 上，
 * 这一层不提供任何协议级编码（过程命名、RPC 错误码表）。
 */

const principal: LoginPrincipal = {
  userId: 7,
  userType: 1,
  tenantId: 3,
  permissions: ["iot:read"],
  roles: ["operator"],
}

describe("平台错误", () => {
  test("状态码表与 Kotlin PlatformException 对齐", () => {
    expect(PLATFORM_ERROR_STATUS).toEqual({
      validation: 400,
      authentication: 401,
      authorization: 403,
      notFound: 404,
      conflict: 409,
    })
  })

  test("默认文案逐字保留（前端有按文案分支的历史）", () => {
    expect(PLATFORM_ERROR_MESSAGES.authentication).toBe("未登录")
    expect(PLATFORM_ERROR_MESSAGES.authorization).toBe("没有该操作权限")
    expect(PLATFORM_ERROR_MESSAGES.notFound).toBe("请求资源不存在")
    expect(PLATFORM_ERROR_MESSAGES.conflict).toBe("数据约束冲突")
  })

  test("platformError 带上 kind 与 status，文案可覆盖", () => {
    const conflict = platformError("conflict")
    expect(conflict.message).toBe("数据约束冲突")
    expect(conflict.kind).toBe("conflict")
    expect(conflict.status).toBe(409)

    const custom = platformError("validation", "分页范围非法")
    expect(custom.message).toBe("分页范围非法")
    expect(custom.status).toBe(400)
  })

  test("isPlatformError 只看形状（跨包跨 realm）", () => {
    expect(isPlatformError(platformError("notFound"))).toBe(true)
    // 形状对但 kind 不在表里：不是平台错误，交给 500 分支。
    expect(isPlatformError(Object.assign(new Error("x"), { kind: "teapot", status: 418 }))).toBe(false)
    expect(isPlatformError(new Error("x"))).toBe(false)
    expect(isPlatformError(null)).toBe(false)
    expect(isPlatformError("conflict")).toBe(false)
  })
})

describe("HttpContext（每次 HTTP 调用的身份载体）", () => {
  test("visitTenantIdOf 优先 visitTenantId，其次主体租户，都没有得到 null", () => {
    expect(visitTenantIdOf({ principal, visitTenantId: 9 })).toBe(9)
    expect(visitTenantIdOf({ principal })).toBe(3)
    expect(visitTenantIdOf({ principal: null })).toBeNull()
    expect(visitTenantIdOf({})).toBeNull()
    // `??` 把 null 当「没给」，回落到主体租户；要跨到「无租户」得显式写 0 之类，
    // 这一条钉住语义，避免以后有人改成 `||` 或 `in` 判断把 0 也当缺省。
    expect(visitTenantIdOf({ principal, visitTenantId: null })).toBe(3)
    expect(visitTenantIdOf({ principal, visitTenantId: 0 })).toBe(0)
  })

  test("userIdOf 未登录是 null", () => {
    expect(userIdOf({ principal })).toBe(7)
    expect(userIdOf({})).toBeNull()
    expect(userIdOf({ principal: null })).toBeNull()
  })

  test("requirePrincipal 未登录抛平台 401", () => {
    expect(requirePrincipal({ principal })).toBe(principal)
    try {
      requirePrincipal({})
      throw new Error("应当抛错")
    } catch (error) {
      expect(isPlatformError(error)).toBe(true)
      expect((error as any).kind).toBe("authentication")
      expect((error as any).message).toBe("未登录")
    }
  })

  test("hasAnyGrant 是并集判断，required 为空即通过", () => {
    expect(hasAnyGrant(principal, [])).toBe(true)
    expect(hasAnyGrant(principal, ["iot:read"])).toBe(true)
    // 角色也算：平台权限模型里 roles 与 permissions 同权。
    expect(hasAnyGrant(principal, ["operator"])).toBe(true)
    expect(hasAnyGrant(principal, ["iot:write", "operator"])).toBe(true)
    expect(hasAnyGrant(principal, ["iot:write", "admin"])).toBe(false)
  })

  test("HttpContext 是普通对象，跨 JSON 边界不丢字段", () => {
    const context: HttpContext = { principal, visitTenantId: 3, accessToken: "t" }
    const roundTripped = JSON.parse(JSON.stringify(context)) as HttpContext
    expect(roundTripped).toEqual(context)
  })

  test("成功码是平台那一个值：0 与 '0' 算成功，200 不算", () => {
    // 这条钉的是**协议值**，不是实现细节：仓里曾经有一处实现判 `code === 200`
    // （从另一个后端抄来的），它会把每个正常响应当成业务错误。谁再改这个值，
    // 浏览器策略层、进程内传输、配置中心的读取会同时失效。
    expect(PLATFORM_SUCCESS_CODE).toBe(0)
    expect(isSuccessCode(0)).toBe(true)
    // 旧 JVM 网关有把 code 序列化成字符串的路径，已发布的前端产物按宽松相等比对。
    expect(isSuccessCode("0")).toBe(true)
    expect(isSuccessCode(200)).toBe(false)
    expect(isSuccessCode("200")).toBe(false)
    expect(isSuccessCode(undefined)).toBe(false)
    expect(isSuccessCode(null)).toBe(false)
    // 业务码（非平台码，HTTP 仍 200）一律算失败：1 是 JVM 的通用失败码。
    expect(isSuccessCode(1)).toBe(false)
  })

  test("租户请求头名是线协议的字面值，不能改", () => {
    // 改名是一次协议变更：Kotlin 侧与已发布的前端产物都按这两个字符串收发。
    // 出站与入站两侧现在都从这里取，改这个值会让两侧**一起**静默落到默认租户。
    expect(TENANT_HEADER).toBe("tenant-id")
    expect(VISIT_TENANT_HEADER).toBe("visit-tenant-id")
  })
})

/**
 * JSON 数字保真：**协议形状**，不是某个功能包的私事。
 *
 * 这组断言钉的是 `wt_tele_probe` 上实测出来的 JVM 写出口径（同一份库、两边对拍），
 * 每一条都对应一处曾经把值写错的形状：
 *
 * - 19 位整数经 `JSON.parse` 会被舍到**附近另一个数**（值错，不是格式差异）；
 * - 小数在 JVM 侧一律过 `Double` 再按 `Double.toString()` 写，所以 `1.50` 变 `1.5`、
 *   `100.000` 变 `100.0`、`0.0000001` 变 `1.0E-7`，而「原文照搬」这三条全错；
 * - 反过来，**能原样当 `number` 用**的数字绝不能包成标记：标记是不透明对象，
 *   会让 `code === 0`、`toEqual({head:[0,255,16]})` 这类判据静默失效。
 */
describe("JSON 数字保真", () => {
  test("整数 token 按原文保留（Long / BigInteger 都是精确的）", () => {
    expect(jsonSourceFidelityAvailable()).toBe(true)
    expect(JSON.stringify(parseJsonPreservingNumbers("9223372036854775807")))
      .toBe("9223372036854775807")
    expect(JSON.stringify(parseJsonPreservingNumbers("-9223372036854775808")))
      .toBe("-9223372036854775808")
    expect(JSON.stringify(parseJsonPreservingNumbers("123456789012345678901234567890")))
      .toBe("123456789012345678901234567890")
  })

  test("小数按 Double.toString() 写，不是原文：1.50 → 1.5、100.000 → 100.0", () => {
    expect(JSON.stringify(parseJsonPreservingNumbers("1.50"))).toBe("1.5")
    expect(JSON.stringify(parseJsonPreservingNumbers("2.5000"))).toBe("2.5")
    expect(JSON.stringify(parseJsonPreservingNumbers("100.000"))).toBe("100.0")
    expect(JSON.stringify(parseJsonPreservingNumbers("20.0"))).toBe("20.0")
    expect(JSON.stringify(parseJsonPreservingNumbers("1.2345678901234567890123")))
      .toBe("1.2345678901234567")
  })

  test("科学计数法：JDK 用大写 E、尾数必带小数位", () => {
    expect(javaDoubleText(1e-7)).toBe("1.0E-7")
    expect(javaDoubleText(1e-6)).toBe("1.0E-6")
    expect(javaDoubleText(1e7)).toBe("1.0E7")
    expect(javaDoubleText(0.0009999)).toBe("9.999E-4")
    expect(javaDoubleText(1e6)).toBe("1000000.0")
    expect(javaDoubleText(0.001)).toBe("0.001")
  })

  test("能原样往返的数字**不**打标记：判据与断言照常", () => {
    const parsed = parseJsonPreservingNumbers('{"code":0,"status":404,"head":[0,255,16],"ratio":2.5}') as Record<string, unknown>
    expect(parsed.code).toBe(0)
    expect(parsed.status).toBe(404)
    expect(parsed.head).toEqual([0, 255, 16])
    expect(parsed.ratio).toBe(2.5)
  })

  test("jsonNumberValue 从标记里取回数值（判据用）", () => {
    const marked = JSON.parse('{"rawJSON":"404"}') as object
    expect(jsonNumberValue(marked)).toBe(404)
    expect(jsonNumberValue(404)).toBe(404)
    expect(jsonNumberValue("404")).toBeUndefined()
    expect(jsonNumberValue(null)).toBeUndefined()
  })

  test("parseJsonTextPreservingNumbers 对非 JSON 正文宽容：回原串、空串给 null", () => {
    expect(parseJsonTextPreservingNumbers("ok")).toBe("ok")
    expect(parseJsonTextPreservingNumbers("")).toBeNull()
    expect(JSON.stringify(parseJsonTextPreservingNumbers('{"v":9223372036854775807}')))
      .toBe('{"v":9223372036854775807}')
  })

/**
 * 请求侧的**反方向**：`JSON.parse` 把 19 位整数读成邻近值，于是
 * `{"id":8120000000000000123}` 指向**另一行**（`create` 落下另一行、
 * `upsert` 把别的行改了、`list-by-condition` 查错行）。
 *
 * 判据放在最上游（三条接收通道），下游读取器用 `exactIntegerTextOf` 取原文。
 * 这一组钉的是**判据本身**：红就说明标记没产生，或产物的 `toJSON` / `toString`
 * 不再与原文字面量同形 —— 两种退化都会让落库值与被查的主键各偏一半。
 */
describe("请求体整数保真（parseJsonPreservingIntegers）", () => {
  test("19 位整数换成标记，且 JSON.stringify 还原成数字字面量（不是字符串）", () => {
    expect(jsonSourceFidelityAvailable()).toBe(true)
    const parsed = parseJsonPreservingIntegers('{"id":8120000000000000123}') as Record<string, unknown>
    // 关键：**不是** `"8120000000000000123"`。落 jsonb 列、回包都靠这一点。
    expect(JSON.stringify(parsed)).toBe('{"id":8120000000000000123}')
    expect(typeof parsed.id).toBe("object")
    expect(isExactIntegerText(parsed.id)).toBe(true)
    expect(exactIntegerTextOf(parsed.id)).toBe("8120000000000000123")
  })

  test("安全整数、小数、布尔、字符串都原样（标记只给「经 number 会变」的整数 token）", () => {
    const parsed = parseJsonPreservingIntegers(
      '{"a":0,"b":9007199254740991,"c":1.5,"d":"8120000000000000123","e":true,"f":null,"g":-1}',
    ) as Record<string, unknown>
    expect(parsed.a).toBe(0)
    expect(parsed.b).toBe(9007199254740991)
    expect(parsed.c).toBe(1.5)
    // 字符串形态**不**变标记：那是调用方明确发的字符串，落库就该校验成字符串。
    expect(parsed.d).toBe("8120000000000000123")
    expect(parsed.e).toBe(true)
    expect(parsed.f).toBeNull()
    expect(parsed.g).toBe(-1)
    for (const key of ["a", "b", "c", "d", "e", "f", "g"]) {
      expect(exactIntegerTextOf(parsed[key])).toBeUndefined()
    }
  })

  test("负数、超出 int64 的 21 位整数也保真（判据不按位宽收窄）", () => {
    // 位宽检查是**读取器**的事（`legacyBodyLong` 报 400）；解析层只管原文。
    const parsed = parseJsonPreservingIntegers(
      '{"a":-9223372036854775808,"b":123456789012345678901}',
    ) as Record<string, unknown>
    expect(JSON.stringify(parsed))
      .toBe('{"a":-9223372036854775808,"b":123456789012345678901}')
    expect(exactIntegerTextOf(parsed.a)).toBe("-9223372036854775808")
    expect(exactIntegerTextOf(parsed.b)).toBe("123456789012345678901")
  })

  test("嵌套对象与数组元素同样保真（雪花号会出现在任何一层）", () => {
    const parsed = parseJsonPreservingIntegers(
      '{"config":{"big":2121000000000000009},"ids":[8120000000000000123,1],"rows":[{"id":8120000000000000124}]}',
    ) as Record<string, unknown>
    expect(JSON.stringify(parsed)).toBe(
      '{"config":{"big":2121000000000000009},"ids":[8120000000000000123,1],"rows":[{"id":8120000000000000124}]}',
    )
    const config = parsed.config as Record<string, unknown>
    expect(exactIntegerTextOf(config.big)).toBe("2121000000000000009")
    expect(exactIntegerTextOf((parsed.ids as unknown[])[0])).toBe("8120000000000000123")
    expect(exactIntegerTextOf((parsed.ids as unknown[])[1])).toBeUndefined()
    expect(exactIntegerTextOf(((parsed.rows as unknown[])[0] as Record<string, unknown>).id))
      .toBe("8120000000000000124")
  })

  test("标记对 `Object.keys` 不可见 —— 否则「未知键静默跳过」的读侧会凭空多一个键", () => {
    const parsed = parseJsonPreservingIntegers('{"config":{"big":8120000000000000123}}') as Record<string, unknown>
    const config = parsed.config as Record<string, unknown>
    expect(Object.keys(config)).toEqual(["big"])
    expect(Object.entries(config).map(([key]) => key)).toEqual(["big"])
    // `structuredClone` 之类的深拷贝按「可枚举自有键」走，标记会退化成 `{}`。
    // 这不是缺陷（请求体在同一进程内不拷贝），但值得钉住：它决定了「不要在
    // 解析之后 clone 请求体」这条纪律。写成断言是为了让下一个人一眼看到。
    expect(JSON.stringify(structuredClone(config))).toBe('{"big":{}}')
  })

  test("`exactIntegerTextOf` 只认标记：普通 number 一律 undefined", () => {
    // 这条是踩过的坑：早先它对 `112.9` 也给 `"112.9"`，于是
    // `coerceIntegerText` 在整数分支里 `BigInt("112.9")` 当场抛。
    expect(exactIntegerTextOf(112.9)).toBeUndefined()
    expect(exactIntegerTextOf(112)).toBeUndefined()
    expect(exactIntegerTextOf("8120000000000000123")).toBeUndefined()
    expect(exactIntegerTextOf(null)).toBeUndefined()
    expect(exactIntegerTextOf(undefined)).toBeUndefined()
  })

  test("坏 JSON 抛（接收通道据此回 400，不是静默给空对象）", () => {
    expect(() => parseJsonPreservingIntegers("{oops")).toThrow()
    expect(() => parseJsonPreservingIntegers("")).toThrow()
  })
})
})
