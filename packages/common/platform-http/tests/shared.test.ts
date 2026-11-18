import { describe, expect, test } from "bun:test"

import {
  HTTP_ENDPOINT,
  PLATFORM_ERROR_MESSAGES,
  PLATFORM_ERROR_STATUS,
  PROCEDURE_SEPARATOR,
  hasAnyGrant,
  isPlatformError,
  isProcedureName,
  isProcedureSegment,
  platformError,
  procedureName,
  procedureNameStartsWith,
  procedureSegments,
  requirePrincipal,
  trpcCodeOfKind,
  trpcCodeOfStatus,
  userIdOf,
  visitTenantIdOf,
  type CallContext,
  type LoginPrincipal,
} from "../shared/index.ts"

/**
 * `shared/` 是浏览器也会 import 的那一半，它的两类缺陷都不会在编译期暴露：
 *
 * 1. **错误码映射错**：`conflict` 映射成 400，前端就不再弹「记录已存在」；
 * 2. **拼名字的规则与 tRPC 不一致**：多拼一个点或少一个点，运行时是 404，
 *    症状看起来像「没数据」「没权限」，跟拼写完全无关。
 *
 * 所以这里既断言映射表，也逐条钉死拼名字的边界（空段、前后缀、非法字符）。
 */

const principal: LoginPrincipal = {
  userId: 7,
  userType: 1,
  tenantId: 3,
  permissions: ["iot:read"],
  roles: ["operator"],
}

describe("procedure 命名", () => {
  test("默认端点与分隔符是和客户端约定的一部分", () => {
    expect(HTTP_ENDPOINT).toBe("/trpc")
    expect(PROCEDURE_SEPARATOR).toBe(".")
  })

  test("procedureName 拼段并丢掉空段", () => {
    expect(procedureName("iot", "assembly", "latest")).toBe("iot.assembly.latest")
    expect(procedureName("iot", "", "latest")).toBe("iot.latest")
    expect(procedureName("iot", false, null, undefined, "latest")).toBe("iot.latest")
    expect(procedureName()).toBe("")
  })

  test("procedureSegments 把空名拆成空数组，不是 [\"\"]", () => {
    expect(procedureSegments("")).toEqual([])
    expect(procedureSegments("a.b")).toEqual(["a", "b"])
  })

  test("procedureNameStartsWith 按整段比较，不做字符串前缀", () => {
    expect(procedureNameStartsWith("iot.a.b", "iot.a")).toBe(true)
    expect(procedureNameStartsWith("iot.a", "iot.a")).toBe(true)
    expect(procedureNameStartsWith("iot.a.b", "")).toBe(true)
    // 关键负样本：`iot.ab` 不能被当成 `iot.a` 的子路径。
    expect(procedureNameStartsWith("iot.ab", "iot.a")).toBe(false)
    expect(procedureNameStartsWith("iot.ab.c", "iot.a")).toBe(false)
  })

  test("段合法性：中文允许，斜杠与空白不允许", () => {
    expect(isProcedureSegment("latest")).toBe(true)
    expect(isProcedureSegment("iot-assembly_2")).toBe(true)
    expect(isProcedureSegment("设备")).toBe(true)
    expect(isProcedureSegment("")).toBe(false)
    expect(isProcedureSegment("a/b")).toBe(false)
    expect(isProcedureSegment("a b")).toBe(false)
    expect(isProcedureSegment(1)).toBe(false)
  })

  test("整名合法性逐段校验", () => {
    expect(isProcedureName("iot.assembly.latest")).toBe(true)
    expect(isProcedureName("iot..latest")).toBe(false)
    expect(isProcedureName(".iot")).toBe(false)
    expect(isProcedureName("iot.")).toBe(false)
    expect(isProcedureName("")).toBe(false)
    expect(isProcedureName(undefined)).toBe(false)
  })
})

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

  test("trpcCodeOfStatus 覆盖全部业务状态码与 5xx", () => {
    expect(trpcCodeOfStatus(400)).toBe("BAD_REQUEST")
    expect(trpcCodeOfStatus(401)).toBe("UNAUTHORIZED")
    expect(trpcCodeOfStatus(403)).toBe("FORBIDDEN")
    expect(trpcCodeOfStatus(404)).toBe("NOT_FOUND")
    expect(trpcCodeOfStatus(409)).toBe("CONFLICT")
    expect(trpcCodeOfStatus(412)).toBe("PRECONDITION_FAILED")
    expect(trpcCodeOfStatus(500)).toBe("INTERNAL_SERVER_ERROR")
    expect(trpcCodeOfStatus(503)).toBe("INTERNAL_SERVER_ERROR")
    // 未列出的 4xx 落到 BAD_REQUEST，不能变成 500（否则客户端不会提示「参数不对」）。
    expect(trpcCodeOfStatus(418)).toBe("BAD_REQUEST")
  })

  test("trpcCodeOfKind 与状态码表一致", () => {
    expect(trpcCodeOfKind("validation")).toBe("BAD_REQUEST")
    expect(trpcCodeOfKind("authentication")).toBe("UNAUTHORIZED")
    expect(trpcCodeOfKind("authorization")).toBe("FORBIDDEN")
    expect(trpcCodeOfKind("notFound")).toBe("NOT_FOUND")
    expect(trpcCodeOfKind("conflict")).toBe("CONFLICT")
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

describe("调用上下文", () => {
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

  test("CallContext 是普通对象，跨 JSON 边界不丢字段", () => {
    const context: CallContext = { principal, visitTenantId: 3, accessToken: "t" }
    const roundTripped = JSON.parse(JSON.stringify(context)) as CallContext
    expect(roundTripped).toEqual(context)
  })
})
