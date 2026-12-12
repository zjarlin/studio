import { describe, expect, test } from "bun:test"
import { Elysia } from "elysia"

import type { HttpContext } from "@zjarlin/platform-http-contract/shared"

import {
  createRoutePlugin,
  ROUTE_CONTEXT,
} from "../backend/index.ts"

const AUTHORIZED: HttpContext = {
  principal: {
    userId: 7,
    userType: 1,
    tenantId: "0",
    permissions: [],
    roles: [],
  },
  visitTenantId: "0",
}

function requestWithContext(path: string, context: HttpContext | null = AUTHORIZED): Request {
  const request = new Request(`http://localhost${path}`)
  if (context === null) return request
  ;(request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = context
  return request
}

describe("Elysia 插件工厂", () => {
  test("插件可由宿主 .use() 后响应，且 ~Routes 保留完整路径", async () => {
    const plugin = createRoutePlugin(
      { name: "platform-plugin-probe", prefix: "/probe" },
      (app) => app.get("/ping", ({ context }) => ({ userId: context.principal?.userId ?? null })),
    )

    type Routes = typeof plugin["~Routes"]
    type ProbeRoutes = Routes["probe"]
    const routeKeys: Array<keyof ProbeRoutes> = ["ping"]
    expect(routeKeys).toEqual(["ping"])

    const host = new Elysia().use(plugin)
    const response = await host.handle(requestWithContext("/probe/ping"))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ userId: 7 })
  })

  test("没有平台上下文时仍由鉴权切面返回 401", async () => {
    const plugin = createRoutePlugin(
      { name: "platform-plugin-auth-probe", prefix: "/secure" },
      (app) => app.get("/private", () => ({ secret: true })),
    )
    const host = new Elysia().use(plugin)

    const response = await host.handle(requestWithContext("/secure/private", null))

    expect(response.status).toBe(401)
    expect(await response.json()).toMatchObject({
      message: "未登录或令牌已失效",
      kind: "authentication",
    })
  })

  test("两个插件拥有独立实例与路由表", async () => {
    const alpha = createRoutePlugin(
      { name: "platform-plugin-alpha", prefix: "/alpha" },
      (app) => app.get("/only", () => ({ owner: "alpha" })),
    )
    const beta = createRoutePlugin(
      { name: "platform-plugin-beta", prefix: "/beta" },
      (app) => app.get("/only", () => ({ owner: "beta" })),
    )

    const host = new Elysia().use(alpha).use(beta)

    expect(alpha.routes.map((route) => route.path)).toEqual(["/alpha/only"])
    expect(beta.routes.map((route) => route.path)).toEqual(["/beta/only"])
    expect(host.routes.map((route) => route.path).sort()).toEqual(["/alpha/only", "/beta/only"])

    const alphaResponse = await host.handle(requestWithContext("/alpha/only"))
    const betaResponse = await host.handle(requestWithContext("/beta/only"))
    expect(await alphaResponse.json()).toEqual({ owner: "alpha" })
    expect(await betaResponse.json()).toEqual({ owner: "beta" })
  })

  test("组合后的宿主对未注册路径保留原生 404", async () => {
    const plugin = createRoutePlugin(
      { name: "platform-plugin-404-probe", prefix: "/known" },
      (app) => app.get("/ping", () => ({ ok: true })),
    )
    const host = new Elysia().use(plugin)

    const response = await host.handle(requestWithContext("/known/missing"))

    expect(response.status).toBe(404)
  })

  test("前缀不是绝对路径时立刻失败", () => {
    expect(() =>
      createRoutePlugin({ name: "platform-plugin-invalid", prefix: "invalid" }, (app) => app),
    ).toThrow('platform-http: routeKey 必须是以 / 开头的非空绝对路径')
  })
})
