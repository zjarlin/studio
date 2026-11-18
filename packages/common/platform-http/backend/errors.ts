import { TRPCError } from "@trpc/server"

import {
  isPlatformError,
  platformError,
  trpcCodeOfKind,
  TRPC_ERROR_CODES,
  type PlatformErrorKind,
  type PlatformTrpcErrorCode,
} from "../shared/index.ts"

/**
 * 语义错误 → tRPC 错误的**唯一**映射处。
 *
 * 为什么集中在一处：tRPC 的错误码决定 HTTP 状态码，状态码决定前端是否跳登录 / 是否提示
 * 「记录已存在」。散落在十几个 procedure 里手写 `throw new TRPCError({ code: ... })` 时，
 * 同一个 `数据约束冲突` 会在不同模块给出 400 / 409 / 500 三种结果，而类型系统拦不住
 * —— `code` 是个字符串联合，任何值都「合法」。
 */

/** 把 `platformError()` 造的错误翻成 `TRPCError`；已是 `TRPCError` 的原样返回。 */
export function toTrpcError(error: unknown): TRPCError {
  if (error instanceof TRPCError) return error
  if (isPlatformError(error)) {
    return new TRPCError({
      code: trpcCodeOf(error.kind),
      message: error.message,
      cause: error,
    })
  }
  // 未知异常一律 500：把业务异常升格成 400 会让真正的程序缺陷在监控里消失。
  return new TRPCError({
    code: "INTERNAL_SERVER_ERROR",
    message: "服务器内部错误",
    cause: error,
  })
}

/** 平台错误种类 → tRPC 错误码。判据只在 `shared/` 里写一次，这里只是转调。 */
export function trpcCodeOf(kind: PlatformErrorKind): PlatformTrpcErrorCode {
  return trpcCodeOfKind(kind)
}

/** 常用错误的构造快捷方式：业务代码只写语义，不写 tRPC 码。 */
export const fail = {
  /** 400：参数非法。逐字传 Kotlin 的文案（`分页范围非法` 等）。 */
  invalid(message: string): TRPCError {
    return toTrpcError(platformError("validation", message))
  },
  /** 401：未登录。默认文案 `未登录`。 */
  unauthenticated(message?: string): TRPCError {
    return toTrpcError(platformError("authentication", message))
  },
  /** 403：没有该操作权限。默认文案 `没有该操作权限`。 */
  forbidden(message?: string): TRPCError {
    return toTrpcError(platformError("authorization", message))
  },
  /** 404：请求资源不存在。默认文案 `请求资源不存在`。 */
  missing(message?: string): TRPCError {
    return toTrpcError(platformError("notFound", message))
  },
  /** 409：唯一/外键/非空约束。默认文案 `数据约束冲突`。 */
  conflict(message?: string): TRPCError {
    return toTrpcError(platformError("conflict", message))
  },
}

/**
 * Zod 校验失败时 `TRPCError.message` 是**整段 JSON**（`[{"expected":"number",...}]`）。
 *
 * 实测（`@trpc/server@11.28.3` + `zod@4.6.7`）：`error.cause` 是
 * `ZodError`，`issues` 在 `cause.issues` 上；直接展示 `message` 会把 JSON 塞进 toast。
 * 这里取第一个 issue 拼成人话，带上字段路径。
 */
export function zodMessage(error: unknown): string | undefined {
  const cause = (error as { cause?: unknown } | null | undefined)?.cause
  const issues = (cause as { issues?: unknown } | null | undefined)?.issues
  if (!Array.isArray(issues) || issues.length === 0) return undefined
  const first = issues[0] as { path?: unknown; message?: unknown }
  const path = Array.isArray(first.path) ? first.path.filter((item) => typeof item === "string" || typeof item === "number").join(".") : ""
  const text = typeof first.message === "string" ? first.message : "参数不合法"
  return path.length > 0 ? `${path} ${text}` : text
}

/** `TRPC_ERROR_CODES` 的运行时校验：给「自己拼错误码」的调用方一个可断言的入口。 */
export function isTrpcErrorCode(value: unknown): value is PlatformTrpcErrorCode {
  return typeof value === "string" && (TRPC_ERROR_CODES as readonly string[]).includes(value)
}

/** tRPC 错误码 → HTTP 状态码（本包只用到这 7 个，未列出的按 500）。 */
export function httpStatusOf(code: PlatformTrpcErrorCode): number {
  switch (code) {
    case "BAD_REQUEST":
      return 400
    case "UNAUTHORIZED":
      return 401
    case "FORBIDDEN":
      return 403
    case "NOT_FOUND":
      return 404
    case "CONFLICT":
      return 409
    case "PRECONDITION_FAILED":
      return 412
    default:
      return 500
  }
}
