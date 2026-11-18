/**
 * 测试用的装配助手：把「假 db + http 插件」这一套重复步骤收成一处。
 *
 * 为什么用假 db 而不是真连库：`platform-http` 对 db 的依赖只有 `isReady === true`
 * 这一条装配断言（见 `assertDatabaseReady`）。用真库会让本包的测试变成「同时测 db」，
 * 库连不上时连「路由注册对不对」都测不出来。
 */
import { Context } from "@deepseek-ai/cordis"

import * as httpPlugin from "../backend/index.ts"
import type { Http } from "../backend/index.ts"

/** 一个只提供 `isReady` 的假 db：形状对了就行，本包不碰任何 SQL。 */
function fakeDbPlugin(isReady: unknown = true) {
  return {
    name: "test/fake-db",
    provide: "db",
    apply(ctx: any) {
      ctx.provide("db", { isReady })
    },
  }
}

export interface BootOptions {
  config?: Record<string, unknown>
  /** 传 `false` 表示不装 db 服务（用来验证 `static inject = ["db"]` 的装配约束）。 */
  withDatabase?: boolean
  isReady?: unknown
}

export async function bootHttp(options: BootOptions = {}) {
  const root = new Context()
  root.baseUrl = import.meta.url
  if (options.withDatabase !== false) {
    await root.plugin(fakeDbPlugin(options.isReady ?? true))
  }
  const fiber = await root.plugin(httpPlugin, httpPlugin.Config.parse(options.config ?? {}))
  const http = (root as any).http as Http | undefined
  return { root, fiber, http }
}

export async function bootListening(options: BootOptions = {}) {
  const booted = await bootHttp(options)
  if (booted.http === undefined) throw new Error("http 服务未装配成功")
  const address = await booted.http.listen(0)
  const base = `http://127.0.0.1:${address.port}/trpc`
  return { ...booted, http: booted.http, address, base }
}

/** 发一个 GET query，返回状态码、requestId 响应头与解析后的 JSON。 */
export async function getCall(base: string, path: string, input?: unknown) {
  const query = input === undefined ? "" : `?input=${encodeURIComponent(JSON.stringify(input))}`
  const response = await fetch(`${base}/${path}${query}`)
  const text = await response.text()
  return {
    status: response.status,
    requestId: response.headers.get("x-request-id"),
    text,
    body: text.length > 0 ? JSON.parse(text) : undefined,
  }
}

/** 发一个 POST mutation（必须带 `content-type`，否则 tRPC 拒绝）。 */
export async function postCall(base: string, path: string, input: unknown = {}) {
  const response = await fetch(`${base}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  })
  const text = await response.text()
  return {
    status: response.status,
    requestId: response.headers.get("x-request-id"),
    text,
    body: text.length > 0 ? JSON.parse(text) : undefined,
  }
}

/** 从 tRPC 错误体里取 `data.code`（tRPC 的错误码字符串，例如 `CONFLICT`）。 */
export function codeOf(body: any): string | undefined {
  return body?.error?.data?.code
}

/** 从 tRPC 错误体里取 `data.httpStatus`。 */
export function httpStatusOfBody(body: any): number | undefined {
  return body?.error?.data?.httpStatus
}
