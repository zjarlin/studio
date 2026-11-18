import { describe, expect, test } from "bun:test"
import { TRPCError } from "@trpc/server"
import { z } from "zod"

import {
  fail,
  httpStatusOf,
  isTrpcErrorCode,
  toTrpcError,
  trpcCodeOf,
  zodMessage,
} from "../backend/errors.ts"
import { platformError, TRPC_ERROR_CODES } from "../shared/index.ts"

import { bootListening, codeOf, getCall, httpStatusOfBody, postCall } from "./harness.ts"

/**
 * 错误码映射是本包最该钉住的东西：**类型系统拦不住错误码**。
 * `code` 是字符串联合，任何值都「合法」；写错一个只会在运行时给出错误的状态码，
 * 而看上去完全正常（文案还是对的）。
 *
 * 所以这里既测纯函数，也走真实 HTTP，逐个错误种类断言「状态码 + 错误码 + 文案」三元组。
 */

describe("纯映射函数", () => {
  test("toTrpcError 保留平台错误的文案与种类", () => {
    const error = toTrpcError(platformError("conflict"))
    expect(error).toBeInstanceOf(TRPCError)
    expect(error.code).toBe("CONFLICT")
    expect(error.message).toBe("数据约束冲突")
    // `cause` 要留着：`errorFormatter` 靠它判类别，`guard` 也靠它判是否需要翻译。
    expect((error.cause as any).kind).toBe("conflict")
  })

  test("已是 TRPCError 的原样返回，不重新包装", () => {
    const original = new TRPCError({ code: "FORBIDDEN", message: "x" })
    expect(toTrpcError(original)).toBe(original)
  })

  test("未知异常一律 500，不升格成 4xx", () => {
    const error = toTrpcError(new Error("pg: password authentication failed"))
    expect(error.code).toBe("INTERNAL_SERVER_ERROR")
    // 原始 message 不写进 TRPCError.message：`errorFormatter` 会用它作为 fallback。
    expect(error.message).toBe("服务器内部错误")
    expect((error.cause as Error).message).toBe("pg: password authentication failed")
  })

  test("fail.* 的五个快捷方式映射到正确状态码", () => {
    expect(fail.invalid("x").code).toBe("BAD_REQUEST")
    expect(fail.unauthenticated().code).toBe("UNAUTHORIZED")
    expect(fail.forbidden().code).toBe("FORBIDDEN")
    expect(fail.missing().code).toBe("NOT_FOUND")
    expect(fail.conflict().code).toBe("CONFLICT")
    // 默认文案逐字对齐 Kotlin。
    expect(fail.unauthenticated().message).toBe("未登录")
    expect(fail.conflict().message).toBe("数据约束冲突")
  })

  test("trpcCodeOf 是 trpcCodeOfKind 的转调（判据只写一次）", () => {
    expect(trpcCodeOf("validation")).toBe("BAD_REQUEST")
    expect(trpcCodeOf("conflict")).toBe("CONFLICT")
  })

  test("httpStatusOf 覆盖本包用到的 7 个码", () => {
    expect(httpStatusOf("BAD_REQUEST")).toBe(400)
    expect(httpStatusOf("UNAUTHORIZED")).toBe(401)
    expect(httpStatusOf("FORBIDDEN")).toBe(403)
    expect(httpStatusOf("NOT_FOUND")).toBe(404)
    expect(httpStatusOf("CONFLICT")).toBe(409)
    expect(httpStatusOf("PRECONDITION_FAILED")).toBe(412)
    expect(httpStatusOf("INTERNAL_SERVER_ERROR")).toBe(500)
  })

  test("isTrpcErrorCode 只认声明的码", () => {
    for (const code of TRPC_ERROR_CODES) expect(isTrpcErrorCode(code)).toBe(true)
    expect(isTrpcErrorCode("TEAPOT")).toBe(false)
    expect(isTrpcErrorCode("")).toBe(false)
    expect(isTrpcErrorCode(409)).toBe(false)
  })

  test("zodMessage 取首条 issue 并带字段路径", () => {
    const schema = z.object({ pageNo: z.number().int() })
    const parsed = schema.safeParse({ pageNo: "x" })
    if (parsed.success) throw new Error("应当失败")
    const message = zodMessage({ cause: parsed.error })
    expect(message).toBeDefined()
    // 必须带字段名，否则前端只看到「expected number」不知道是哪个字段。
    expect(message!.startsWith("pageNo ")).toBe(true)
    // 绝不能把整段 JSON 塞给用户（tRPC 的默认 message 就是那个形状）。
    expect(message!).not.toContain("[{")
  })

  test("zodMessage 对非 Zod 错误返回 undefined", () => {
    expect(zodMessage(new Error("x"))).toBeUndefined()
    expect(zodMessage(undefined)).toBeUndefined()
    // 有 cause 但 issues 不是数组：仍然当作非 Zod。
    expect(zodMessage({ cause: { issues: "nope" } })).toBeUndefined()
  })
})

describe("HTTP：错误码与文案（默认 procedure 已预置 guard）", () => {
  /** 每个错误种类一格：状态码、tRPC 码、文案三样都要对。 */
  const cases = [
    { name: "validation", kind: "validation", message: "分页范围非法", status: 400, code: "BAD_REQUEST" },
    { name: "authentication", kind: "authentication", message: "未登录", status: 401, code: "UNAUTHORIZED" },
    { name: "authorization", kind: "authorization", message: "没有该操作权限", status: 403, code: "FORBIDDEN" },
    { name: "notFound", kind: "notFound", message: "请求资源不存在", status: 404, code: "NOT_FOUND" },
    { name: "conflict", kind: "conflict", message: "数据约束冲突", status: 409, code: "CONFLICT" },
  ] as const

  test("五种语义错误翻译成对应状态码与逐字文案", async () => {
    const { http, base, fiber } = await bootListening()
    const procedures: Record<string, any> = {}
    for (const item of cases) {
      procedures[item.name] = http.procedure.mutation(() => {
        throw platformError(item.kind, item.message)
      })
    }
    http.add("probe", http.router(procedures))

    for (const item of cases) {
      const result = await postCall(base, `probe.${item.name}`)
      expect(result.status).toBe(item.status)
      expect(codeOf(result.body)).toBe(item.code)
      expect(result.body.error.message).toBe(item.message)
      expect(httpStatusOfBody(result.body)).toBe(item.status)
    }
    await fiber.dispose()
  })

  test("未知异常是 500，且**不泄漏**原始 message", async () => {
    const { http, base, fiber } = await bootListening()
    http.add("probe", http.router({
      boom: http.procedure.query(() => {
        throw new Error("connect ECONNREFUSED postgres://user:pw@10.0.0.1:5432/db")
      }),
    }))

    const result = await getCall(base, "probe.boom")
    expect(result.status).toBe(500)
    expect(codeOf(result.body)).toBe("INTERNAL_SERVER_ERROR")
    // 关键：连接串、密码、内网地址一个都不能出现在响应里。
    const text = result.text
    expect(text).not.toContain("ECONNREFUSED")
    expect(text).not.toContain("postgres://")
    expect(text).not.toContain("10.0.0.1")
    expect(text).not.toContain("user:pw")
    // 固定文案带 requestId，用户报障时能对上服务端日志。
    expect(result.body.error.message).toMatch(/^请求失败（requestId: .+）$/)
    expect(result.body.error.data.requestId).toBeString()
    await fiber.dispose()
  })

  test("默认 procedure 不写 .use(guard) 也能翻译（这才是默认值该有的行为）", async () => {
    // 这一条是**回归护栏**：`http.procedure` 忘记预置 guard 时，
    // 下面的断言会拿到 500 —— 也就是「文案对、状态码错」那种最难查的组合。
    const { http, base, fiber } = await bootListening()
    http.add("probe", http.router({
      create: http.procedure.mutation(() => {
        throw platformError("conflict")
      }),
    }))
    const result = await postCall(base, "probe.create")
    expect(result.status).toBe(409)
    expect(codeOf(result.body)).toBe("CONFLICT")
    await fiber.dispose()
  })

  test("Zod 校验失败是 400，文案取首条 issue", async () => {
    const { http, base, fiber } = await bootListening()
    http.add("probe", http.router({
      page: http.procedure
        .input(z.object({ pageNo: z.number().int().min(1) }))
        .query(({ input }) => input.pageNo),
    }))

    const bad = await getCall(base, "probe.page", { pageNo: 0 })
    expect(bad.status).toBe(400)
    expect(codeOf(bad.body)).toBe("BAD_REQUEST")
    expect(bad.body.error.message.startsWith("pageNo ")).toBe(true)

    const good = await getCall(base, "probe.page", { pageNo: 2 })
    expect(good.status).toBe(200)
    expect(good.body.result.data).toBe(2)
    await fiber.dispose()
  })

  // 这条用例是在**空注册表**上跑的，曾经红过两次，别删也别「简化」：
  // 1) 空表若用 `mergeRouters()` 起底，reducer 零参数不跑，`defaultFormatter` 胜出，
  //    自定义 formatter 被静默丢弃 → 这里拿到 undefined（其余路径一切正常，极难联想）。
  //    正确写法是 `router({})`，见 `Http.currentRouter`。
  // 2) formatter 的 `ctx` 在 404 分支里是有的（实测），所以「ctx 为空」不是原因。
  test("未注册路径是 404，且带 requestId", async () => {
    const { base, fiber } = await bootListening()
    const result = await getCall(base, "nope.nothing")
    expect(result.status).toBe(404)
    expect(codeOf(result.body)).toBe("NOT_FOUND")
    expect(result.body.error.data.requestId).toBeString()
    await fiber.dispose()
  })

  test("空 router 上任何路径都是 404，不崩", async () => {
    const { base, fiber } = await bootListening()
    for (const path of ["x", "a.b.c", "iot.assembly.latest"]) {
      expect((await getCall(base, path)).status).toBe(404)
    }
    await fiber.dispose()
  })

  test("每个响应都带 x-request-id，且与响应体里的一致", async () => {
    const { http, base, fiber } = await bootListening()
    http.add("probe", http.router({ ok: http.procedure.query(() => 1) }))

    const ok = await getCall(base, "probe.ok")
    expect(ok.requestId).toBeString()
    expect(ok.requestId!.length).toBeGreaterThan(0)

    const failed = await postCall(base, "probe.missing")
    expect(failed.requestId).toBeString()
    // 错误响应体的 requestId 必须是同一个追踪号（两个不同的号等于没法对日志）。
    expect(failed.body.error.data.requestId).toBe(failed.requestId)
    await fiber.dispose()
  })

  test("端点前缀不匹配直接 404（挂错路径是显式失败）", async () => {
    const { address, fiber } = await bootListening()
    const response = await fetch(`http://127.0.0.1:${address.port}/other/probe.ok`)
    expect(response.status).toBe(404)
    await fiber.dispose()
  })
})

describe("方法语义", () => {
  test("query 的 POST 请求被拒（405），不会被当 mutation 执行", async () => {
    const { http, base, fiber } = await bootListening()
    let executed = 0
    http.add("probe", http.router({
      read: http.procedure.query(() => {
        executed += 1
        return 1
      }),
    }))

    const result = await postCall(base, "probe.read")
    expect(result.status).toBe(405)
    expect(executed).toBe(0)
    await fiber.dispose()
  })
})
