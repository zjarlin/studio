import { describe, expect, test } from "bun:test"

import {
  PLATFORM_ERROR_MESSAGES,
  PLATFORM_ERROR_STATUS,
  PLATFORM_SUCCESS_CODE,
  SCADA_PROJECT_HEADER,
  TENANT_HEADER,
  VISIT_TENANT_HEADER,
  canonicalTenantId,
  hasAnyGrant,
  isPlatformError,
  isSuccessCode,
  platformError,
  requirePrincipal,
  userIdOf,
  visitTenantIdOf,
  type HttpContext,
  type LoginPrincipal,
} from "../shared/index.ts"

/**
 * 这一半是浏览器也会 import 的契约，缺陷不会在编译期暴露：
 *
 * **错误码映射错** —— `conflict` 映射成 400，前端就不再弹「记录已存在」。
 * 判据表只有这一份，功能包与前端都读它，所以这里逐条钉死。
 *
 * 后端只有 REST：语义错误的状态码由 `platformError` 直接写在 `status` 上，
 * 这一层不提供任何协议级编码（过程命名、RPC 错误码表）。
 *
 * 数字保真与编解码的用例在 `@zjarlin/platform-wire` 的 `tests/` 里。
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

  test("租户号统一成 bigint 规范文本，visitTenantIdOf 不再交出前导零", () => {
    expect(canonicalTenantId("02002")).toBe("2002")
    expect(canonicalTenantId("-0001")).toBe("-1")
    expect(canonicalTenantId("000")).toBe("0")
    expect(canonicalTenantId("9223372036854775807")).toBe("9223372036854775807")
    expect(canonicalTenantId(" 2002 ")).toBe("2002")
    expect(canonicalTenantId(2002)).toBe("2002")
    expect(canonicalTenantId("")).toBeNull()
    expect(canonicalTenantId(null)).toBeNull()
    expect(canonicalTenantId(undefined)).toBeNull()
    expect(() => canonicalTenantId("2x")).toThrow("租户编号必须是十进制整数")
    expect(() => canonicalTenantId("9223372036854775808")).toThrow("租户编号超出 bigint 范围")
    expect(() => canonicalTenantId(Number.MAX_SAFE_INTEGER + 1)).toThrow("必须以十进制字符串传入")

    expect(visitTenantIdOf({ principal: { ...principal, tenantId: "02002" } })).toBe("2002")
    expect(visitTenantIdOf({ visitTenantId: "0009" })).toBe("9")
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

  test("SCADA 工程头名是线协议的字面值，不能改", () => {
    expect(SCADA_PROJECT_HEADER).toBe("scada-project-id")
  })
})
