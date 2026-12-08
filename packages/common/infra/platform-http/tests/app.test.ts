import { describe, expect, test } from "bun:test"
import { Elysia, type AnyElysia } from "elysia"

import type { HttpContext } from "@zjarlin/platform-http-contract/shared"

import {
  createApiApp,
  createRoutePlugin,
  ROUTE_CONTEXT,
} from "../backend/index.ts"

const AUTHORIZED: HttpContext = {
  principal: {
    userId: 11,
    userType: 1,
    tenantId: "0",
    permissions: [],
    roles: [],
  },
  visitTenantId: "0",
}

function requestWithContext(path: string): Request {
  const request = new Request(`http://localhost${path}`)
  ;(request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = AUTHORIZED
  return request
}

function probePlugin(prefix: string, path: string, payload: unknown) {
  return createRoutePlugin(
    { name: `app-probe-${prefix.slice(1).replaceAll("/", "-")}`, prefix },
    (app) => app.get(path, () => payload),
  )
}

/**
 * 运行时循环的负样本。
 *
 * 这里的签名故意收窄成基础 `Elysia`：它只能证明「循环挂载在运行时能跑」，
 * 不能把任何插件的 `~Routes` 带到返回类型上。
 */
function composeWithRuntimeLoop(plugins: AnyElysia[]): Elysia {
  let app: Elysia = new Elysia()
  for (const plugin of plugins) app = app.use(plugin)
  return app
}

describe("Elysia 单 App 组合", () => {
  test("variadic .use() 保留所有插件路由并可真实响应", async () => {
    const tunnel = probePlugin("/tunnel", "/overview", { availability: "ready" })
    const post = probePlugin("/system/post", "/page", { total: 0 })

    const app = createApiApp(
      { name: "platform-app-probe" },
      [tunnel, post],
    )

    type Routes = typeof app["~Routes"]
    const prefixes: Array<keyof Routes> = ["tunnel", "system"]
    expect(prefixes).toEqual(["tunnel", "system"])
    expect(app.routes.map((route) => route.path).sort()).toEqual([
      "/system/post/page",
      "/tunnel/overview",
    ])
    expect(typeof app.fetch).toBe("function")

    const overview = await app.handle(requestWithContext("/tunnel/overview"))
    const page = await app.handle(requestWithContext("/system/post/page"))
    expect(overview.status).toBe(200)
    expect(await overview.json()).toEqual({ availability: "ready" })
    expect(page.status).toBe(200)
    expect(await page.json()).toEqual({ total: 0 })
  })

  test("App.fetch 可直接交给 Bun.serve 托管", async () => {
    const app = createApiApp(
      { name: "platform-app-serve-probe" },
      [
        createRoutePlugin(
          { name: "platform-app-serve-route", prefix: "/probe" },
          (plugin) =>
            plugin.get("/ping", () => ({ pong: true }), {
              detail: { anonymous: true },
            }),
        ),
      ],
    )

    const server = Bun.serve({ port: 0, fetch: app.fetch })
    try {
      const response = await fetch(new URL("/probe/ping", server.url))
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ pong: true })
    } finally {
      await server.stop(true)
    }
  })

  test("每次组合都创建独立 App，不共享路由表", () => {
    const tunnel = probePlugin("/tunnel", "/overview", { ok: true })
    const first = createApiApp({ name: "platform-app-first" }, [tunnel])
    const second = createApiApp({ name: "platform-app-second" }, [tunnel])

    expect(first).not.toBe(second)
    expect(first.routes.map((route) => route.path)).toEqual(["/tunnel/overview"])
    expect(second.routes.map((route) => route.path)).toEqual(["/tunnel/overview"])
  })

  test("普通运行时循环会丢 ~Routes（负样本）", () => {
    const app = composeWithRuntimeLoop([
      probePlugin("/tunnel", "/overview", { ok: true }),
    ])
    expect(app.routes.map((route) => route.path)).toEqual(["/tunnel/overview"])

    type LoopRoutes = ReturnType<typeof composeWithRuntimeLoop>["~Routes"]
    // @ts-expect-error 运行时循环不累计插件的 ~Routes，路径键必须不存在
    const lostRoute: keyof LoopRoutes = "tunnel"
    expect(String(lostRoute)).toBe("tunnel")
  })
})
