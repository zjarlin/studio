import { describe, expect, test } from "bun:test"
import { Context } from "@deepseek-ai/cordis"

import * as httpPlugin from "../backend/index.ts"
import { bootHttp } from "./harness.ts"

/**
 * 装配顺序的断言。
 *
 * 这一组针对的是**静默缺陷**：
 * - `apply()` 里偷偷 listen → 装插件就占端口，测试无法「只装配不监听」；
 * - `listen()` 前不 `db.ready()` 也能起来 → 第一个请求打到没连上的库，报成 500；
 * - `isReady` 被写成**方法** → 装配断言永远为真（`typeof fn === "boolean"` 才是判据）
 *   —— 这是 `platform-db` 刻意把 getter 叫 `isReady`、把方法叫 `ready()` 的原因。
 */

describe("装配顺序", () => {
  test("apply 只建服务，不监听", async () => {
    const { http, fiber } = await bootHttp()
    expect(http).toBeDefined()
    expect(http!.inspect().listening).toBe(false)
    expect(http!.address).toBeUndefined()
    await fiber.dispose()
  })

  test("listen 前必须 db.isReady === true", async () => {
    const { http, fiber } = await bootHttp({ isReady: false })
    await expect(http!.listen(0)).rejects.toThrow("listen() 之前必须 await db.ready()")
    await fiber.dispose()
  })

  test("db.isReady 是方法时拒绝（否则装配断言永远为真）", async () => {
    const { http, fiber } = await bootHttp({ isReady: () => true })
    await expect(http!.listen(0)).rejects.toThrow("db.isReady 是方法而不是状态")
    await fiber.dispose()
  })

  test("没有 db 服务时插件根本起不来（static inject）", async () => {
    // `inject: ["db"]` 让 Cordis 把插件挂在「db 可用」这个条件上：
    // 没有 db 时 fiber 不会 active，服务自然也不存在。
    const { http, fiber } = await bootHttp({ withDatabase: false })
    expect(http).toBeUndefined()
    await fiber.dispose()
  })

  test("requireDatabaseReady: false 只关掉「库已就绪」这条断言，不解除 db 依赖", async () => {
    // `static inject = ["db"]` 是 Cordis 层的强依赖：db 缺席时 fiber 根本不 active，
    // 这个开关替代不了它（上面那条用例已经钉住了这一点）。
    // 它关掉的只是 `listen()` 里的就绪断言 —— 用于「本包自己不查库」的独立用例。
    const { http, fiber } = await bootHttp({ isReady: false, config: { requireDatabaseReady: false } })
    expect(http).toBeDefined()
    const address = await http!.listen(0)
    expect(address.port).toBeGreaterThan(0)
    await http!.stop()
    await fiber.dispose()
  })

  test("listen 返回真实端口，address 与 stop 幂等", async () => {
    const { http, fiber } = await bootHttp()
    const address = await http!.listen(0)
    expect(address.port).toBeGreaterThan(0)
    expect(address.url).toBe(`http://${address.hostname}:${address.port}/trpc`)
    expect(http!.inspect().listening).toBe(true)
    expect(http!.address?.port).toBe(address.port)

    await http!.stop()
    expect(http!.inspect().listening).toBe(false)
    // 卸载路径会直接调 stop()，重复调必须无害。
    await http!.stop()
    await fiber.dispose()
  })

  test("重复 listen 抛错，不静默换端口", async () => {
    const { http, fiber } = await bootHttp()
    await http!.listen(0)
    await expect(http!.listen(0)).rejects.toThrow("已经监听中")
    await http!.stop()
    await fiber.dispose()
  })
})

describe("插件卸载", () => {
  test("卸载后服务消失，路由表与上下文工厂归零", async () => {
    // 造一个独立 root，卸载后还要能读旧实例做断言。
    const root = new Context()
    root.baseUrl = import.meta.url
    await root.plugin({ name: "t/db", provide: "db", apply: (ctx: any) => ctx.provide("db", { isReady: true }) })
    const fiber = await root.plugin(httpPlugin, httpPlugin.Config.parse({}))
    const http = (root as any).http

    http.add("iot", http.router({ ping: http.procedure.query(() => 1) }))
    http.useContext("auth", () => ({ principal: null }))
    expect(http.inspect().routers).toEqual({ iot: 1 })
    expect(http.inspect().contextFactories).toEqual({ auth: 1 })

    await fiber.dispose()

    // 服务本身从 ctx 上消失（不能留下指向已卸载插件的实例）。
    expect((root as any).http).toBeUndefined()
    // 而**实例字段**必须被 disposer 清掉：重装插件时可能拿到的还是同一个对象。
    expect(http.inspect().routers).toEqual({})
    expect(http.inspect().procedures).toEqual([])
    expect(http.inspect().contextFactories).toEqual({})
  })

  test("监听中卸载会关掉端口", async () => {
    const root = new Context()
    root.baseUrl = import.meta.url
    await root.plugin({ name: "t/db", provide: "db", apply: (ctx: any) => ctx.provide("db", { isReady: true }) })
    const fiber = await root.plugin(httpPlugin, httpPlugin.Config.parse({}))
    const http = (root as any).http
    const address = await http.listen(0)

    await fiber.dispose()

    // 端口必须真的关了：还开着说明 disposer 只清了表、没停服务。
    const probe = await fetch(`http://127.0.0.1:${address.port}/trpc/x`).then(
      () => "open",
      () => "closed",
    )
    expect(probe).toBe("closed")
  })
})
