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
  jsonTokenText,
  parseJsonPreservingIntegers,
  parseJsonPreservingNumbers,
  parseJsonTextPreservingNumbers,
  exactIntegerTextAt,
  stringifyJsonPreservingIntegers,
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
  tenantId: "3",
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
    expect(visitTenantIdOf({ principal, visitTenantId: "9" })).toBe("9")
    expect(visitTenantIdOf({ principal })).toBe("3")
    expect(visitTenantIdOf({ principal: null })).toBeNull()
    expect(visitTenantIdOf({})).toBeNull()
    // `??` 把 null 当「没给」，回落到主体租户；要跨到「无租户」得显式写 0 之类，
    // 这一条钉住语义，避免以后有人改成 `||` 或 `in` 判断把 0 也当缺省。
    expect(visitTenantIdOf({ principal, visitTenantId: null })).toBe("3")
    expect(visitTenantIdOf({ principal, visitTenantId: "0" })).toBe("0")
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
    const context: HttpContext = { principal, visitTenantId: "3", accessToken: "t" }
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

  test("jsonTokenText 取原文 token；真对象 `{rawJSON:\"9\"}` 不被误认", () => {
    const marked = parseJsonPreservingNumbers("2121000000000000009")
    // 标记的原型是 `null`：`String()` / `Number()` 会抛 `TypeError: No default value`，
    // 所以取原文只能走这一个函数。
    expect(jsonTokenText(marked)).toBe("2121000000000000009")
    // 普通 `number` / 字符串 / `null` 都不是标记。
    expect(jsonTokenText(9)).toBeUndefined()
    expect(jsonTokenText("2121000000000000009")).toBeUndefined()
    expect(jsonTokenText(null)).toBeUndefined()
    // 真库里存成 `{"rawJSON":"9"}` 的文档（原型是 `Object.prototype`）**不是**标记：
    // 认错会把用户数据当框架元信息。
    expect(jsonTokenText(JSON.parse('{"rawJSON":"9"}'))).toBeUndefined()
    expect(jsonTokenText(parseJsonPreservingNumbers('{"rawJSON":"9"}'))).toBeUndefined()
    // 保真解析出来的容器与普通数字同样不是标记（只有「写法不同」的那一档才是）。
    expect(jsonTokenText(parseJsonPreservingNumbers('{"a":1}'))).toBeUndefined()
    expect(jsonTokenText(parseJsonPreservingNumbers("1"))).toBeUndefined()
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
})

/**
 * 请求侧的**反方向**：`JSON.parse` 把 19 位整数读成邻近值，于是
 * `{"id":8120000000000000123}` 指向**另一行**（`create` 落下另一行、
 * `upsert` 把别的行改了、`list-by-condition` 查错行）。
 *
 * ## 判据：解析结果**形状不变**，原文记在旁边（旁表）
 *
 * 上一版（提交 `7e7ddfc3`）把 19 位整数换成不透明标记对象，被同一份库的对拍
 * 实测推翻：全仓 207 处 `typeof x === 'object'` 判的是「对象进文本列 → 400」
 * 这类**协议形状**，标记对它们一律呈现为「对象」，于是
 * `{"name":8120000000000000123}` 在 JVM 上 200、在 TS 上 400。
 *
 * 所以这里是旁表：`parseJsonPreservingIntegers` 的输出与 `JSON.parse` **完全同形**
 * （19 位整数仍是舍过的 `number`），原文用 `(父容器, 槽位)` 取。
 *
 * 这一组钉三件事，红任何一条都说明数据损坏会回来：
 *
 * 1. **形状不变**（否则 207 处判据会翻，症状在别的列上）；
 * 2. **原文取得到**（否则主键指向另一行）；
 * 3. **保真序列化**（`jsonb` 列靠它，`JSON.stringify` 看不到旁表）。
 */
describe("请求体整数保真（parseJsonPreservingIntegers）", () => {
  test("形状与朴素 `JSON.parse` 逐键相同：19 位整数仍是舍过的 number", () => {
    const parsed = parseJsonPreservingIntegers('{"id":8120000000000000123}') as Record<string, unknown>
    // 形状必须与朴素解析一致 —— 这是「207 处容器判据不会翻」的全部依据。
    expect(parsed.id).toBe(8120000000000000000)
    expect(typeof parsed.id).toBe("number")
    expect(Object.keys(parsed)).toEqual(["id"])
    // 原文只有通过 (父容器, 槽位) 才拿得到。
    expect(exactIntegerTextAt(parsed, "id")).toBe("8120000000000000123")
  })

  test("安全整数、小数、布尔、字符串都不记原文（判据只认不安全整数 token）", () => {
    const parsed = parseJsonPreservingIntegers(
      '{"a":0,"b":9007199254740991,"c":1.5,"d":"8120000000000000123","e":true,"f":null,"g":-1}',
    ) as Record<string, unknown>
    expect(parsed.a).toBe(0)
    expect(parsed.b).toBe(9007199254740991)
    expect(parsed.c).toBe(1.5)
    expect(parsed.d).toBe("8120000000000000123")
    expect(parsed.e).toBe(true)
    expect(parsed.f).toBeNull()
    expect(parsed.g).toBe(-1)
    for (const key of ["a", "b", "c", "d", "e", "f", "g"]) {
      expect(exactIntegerTextAt(parsed, key)).toBeUndefined()
    }
  })

  test("负数、超出 int64 的 21 位整数也保真（判据不按位宽收窄）", () => {
    // 位宽检查是**读取器**的事（`legacyBodyLong` 报 400）；解析层只管原文。
    const parsed = parseJsonPreservingIntegers(
      '{"a":-9223372036854775808,"b":123456789012345678901}',
    ) as Record<string, unknown>
    expect(exactIntegerTextAt(parsed, "a")).toBe("-9223372036854775808")
    expect(exactIntegerTextAt(parsed, "b")).toBe("123456789012345678901")
  })

  test("嵌套对象与数组元素按 (父容器, 槽位) 各自保真", () => {
    const parsed = parseJsonPreservingIntegers(
      '{"config":{"big":2121000000000000009},"ids":[8120000000000000123,1],"rows":[{"id":8120000000000000124}]}',
    ) as Record<string, unknown>
    const config = parsed.config as Record<string, unknown>
    const ids = parsed.ids as unknown[]
    const rows = parsed.rows as Record<string, unknown>[]
    expect(exactIntegerTextAt(config, "big")).toBe("2121000000000000009")
    expect(exactIntegerTextAt(ids, 0)).toBe("8120000000000000123")
    expect(exactIntegerTextAt(ids, 1)).toBeUndefined()
    expect(exactIntegerTextAt(rows[0], "id")).toBe("8120000000000000124")
  })

  test("相邻两个舍成同一个 number 的槽位各记各的（槽位是 reviver 的 key，不是 indexOf）", () => {
    // 这两个字面量经 `number` 中转后**可能**是同一个值。用 `indexOf` 取槽位时，
    // 后一个会被记到下标 0 上，`ids[1]` 就永远查不到原文 —— 那是「同树歧义」，
    // 数据损坏而不是 400。用 reviver 给的 key 就没有这个面。
    const parsed = parseJsonPreservingIntegers(
      '{"ids":[8120000000000000123,8120000000000000123]}',
    ) as Record<string, unknown>
    const ids = parsed.ids as unknown[]
    expect(exactIntegerTextAt(ids, 0)).toBe("8120000000000000123")
    expect(exactIntegerTextAt(ids, 1)).toBe("8120000000000000123")
    const mixed = parseJsonPreservingIntegers(
      '{"ids":[8120000000000000128,8120000000000000129]}',
    ) as Record<string, unknown>
    const mixedIds = mixed.ids as unknown[]
    if (mixedIds[0] === mixedIds[1]) {
      // 舍成同一个 `number` 的情形：两个槽位仍各有各的原文。
      expect(exactIntegerTextAt(mixedIds, 0)).toBe("8120000000000000128")
      expect(exactIntegerTextAt(mixedIds, 1)).toBe("8120000000000000129")
    }
  })

  test("保真序列化：jsonb 列落库时 19 位整数还原成数字字面量（不是字符串）", () => {
    const parsed = parseJsonPreservingIntegers(
      '{"config":{"big":2121000000000000009,"n":1,"s":"2121000000000000009","arr":[8120000000000000123]}}',
    )
    expect(stringifyJsonPreservingIntegers(parsed)).toBe(
      '{"config":{"big":2121000000000000009,"n":1,"s":"2121000000000000009","arr":[8120000000000000123]}}',
    )
    // 对照组：朴素 `JSON.stringify` 在这条路上会静默损坏。
    expect(JSON.stringify(parsed)).toContain('"big":2121000000000000000')
  })

  test("`exactIntegerTextAt` 只认旁表：非容器、未知槽位、裸值一律 undefined", () => {
    const parsed = parseJsonPreservingIntegers('{"a":8120000000000000123}') as Record<string, unknown>
    const a = parsed.a
    // 裸值没有「父容器」，查不到 —— 这是有意**没有**「按值反查」入口的理由：
    // 那张全局表会跨请求污染，也会在同树里歧义（相邻两个 id 舍到同一个 number）。
    expect(exactIntegerTextAt(a, "a")).toBeUndefined()
    expect(exactIntegerTextAt(null, "a")).toBeUndefined()
    expect(exactIntegerTextAt(undefined, "a")).toBeUndefined()
    expect(exactIntegerTextAt(parsed, "b")).toBeUndefined()
    // 不同请求的两棵树互不相干。
    const other = parseJsonPreservingIntegers('{"a":8120000000000000999}') as Record<string, unknown>
    expect(exactIntegerTextAt(other, "a")).toBe("8120000000000000999")
    expect(exactIntegerTextAt(parsed, "a")).toBe("8120000000000000123")
  })

  test("坏 JSON 抛（接收通道据此回 400，不是静默给空对象）", () => {
    expect(() => parseJsonPreservingIntegers("{oops")).toThrow()
    expect(() => parseJsonPreservingIntegers("")).toThrow()
  })
})
