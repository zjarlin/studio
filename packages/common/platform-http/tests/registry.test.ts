import { describe, expect, test } from "bun:test"

import { bootHttp } from "./harness.ts"

/**
 * 路由注册表。
 *
 * 四条纪律的验收：
 * 1. **注册名就是路径首段**：`add("iot", r({ a }))` 暴露 `iot.a`，
 *    不同注册名必然落在不同命名空间，跨功能不会互相撞名；
 * 2. **同名是栈**，不是「单值 + previous 快照」：快照式回退会让后注册者的 disposer
 *    把已卸载的前一个复活，且再没人回收（静默泄漏，`inspect()` 也看不出来）；
 * 3. **重复过程名在登记时抛错**：tRPC 的 `mergeRouters` 只给 `Duplicate key: x`，
 *    没有「谁和谁撞了」，等 HTTP 侧 500 才发现；
 * 4. **非法段拦在登记侧**：内存 router 能注册 `a b`，经 URL 序列化变成 `%20` → 404。
 */

describe("路由注册", () => {
  test("注册后 process 名可读，未注册时为空", async () => {
    const { http, fiber } = await bootHttp()
    expect(http!.procedureNames()).toEqual([])
    expect(http!.inspect().routers).toEqual({})

    http!.add("iot", http!.router({
      latest: http!.procedure.query(() => 1),
      history: http!.procedure.query(() => 2),
    }))
    // 注册名 "iot" 是路径首段，不是标签。
    expect(http!.procedureNames()).toEqual(["iot.history", "iot.latest"])
    expect(http!.inspect().routers).toEqual({ iot: 1 })
    await fiber.dispose()
  })

  test("嵌套 router 展开成点号全路径", async () => {
    const { http, fiber } = await bootHttp()
    const inner = http!.router({ latest: http!.procedure.query(() => 1) })
    const outer = http!.router({ assembly: inner, ping: http!.procedure.query(() => 0) })
    http!.add("iot", outer)
    expect(http!.procedureNames()).toEqual(["iot.assembly.latest", "iot.ping"])
    await fiber.dispose()
  })

  test("退订函数只摘自己，且重复调用幂等", async () => {
    const { http, fiber } = await bootHttp()
    const offFirst = http!.add("a", http!.router({ one: http!.procedure.query(() => 1) }))
    http!.add("b", http!.router({ two: http!.procedure.query(() => 2) }))
    expect(http!.inspect().routers).toEqual({ a: 1, b: 1 })

    offFirst()
    expect(http!.inspect().routers).toEqual({ b: 1 })
    // 幂等：再摘一次不能把别人摘掉，也不能把 a 的记录留下。
    offFirst()
    expect(http!.inspect().routers).toEqual({ b: 1 })
    await fiber.dispose()
  })

  test("同名注册是栈：生效的是栈顶，卸载栈顶退回前一个", async () => {
    const { http, fiber } = await bootHttp()
    http!.add("iot", http!.router({ v1: http!.procedure.query(() => "v1") }))
    const offV2 = http!.add("iot", http!.router({ v2: http!.procedure.query(() => "v2") }))

    expect(http!.inspect().routers).toEqual({ iot: 2 })
    expect(http!.procedureNames()).toEqual(["iot.v2"])

    offV2()
    // **关键**：栈顶卸载之后前一个必须重新可见（这是「栈」而不是「删整条」）。
    expect(http!.inspect().routers).toEqual({ iot: 1 })
    expect(http!.procedureNames()).toEqual(["iot.v1"])
    await fiber.dispose()
  })

  test("同名空间内的过程名不能重复（不是 tRPC 的 Duplicate key）", async () => {
    const { http, fiber } = await bootHttp()
    // 注册名即命名空间：同一名字下再来一个同名过程才是冲突。
    http!.add("iot", http!.router({ ping: http!.procedure.query(() => 1) }))
    expect(() =>
      http!.add("iot", http!.router({ ping: http!.procedure.query(() => 2) })),
    ).toThrow(/已由 "iot" 注册/)
    // 失败不能留下半截登记。
    expect(http!.inspect().routers).toEqual({ iot: 1 })
    expect(http!.procedureNames()).toEqual(["iot.ping"])
    await fiber.dispose()
  })

  test("不同注册名各自成命名空间，同名过程互不冲突", async () => {
    const { http, fiber } = await bootHttp()
    // 「按功能分模块」的核心诉求：两家功能各有一个 latest 必须能共存。
    http!.add("assembly", http!.router({ latest: http!.procedure.query(() => 1) }))
    http!.add("device", http!.router({ latest: http!.procedure.query(() => 2) }))
    expect(http!.procedureNames()).toEqual(["assembly.latest", "device.latest"])
    await fiber.dispose()
  })

  test("注册名非法（含 / 或空白）在登记侧抛错，不留下半截登记", async () => {
    const { http, fiber } = await bootHttp()
    for (const bad of ["a/b", "a b", ""]) {
      expect(() => http!.add(bad, http!.router({ x: http!.procedure.query(() => 1) }))).toThrow(/路径段/)
    }
    expect(http!.inspect().routers).toEqual({})
    await fiber.dispose()
  })

  test("RouteRegistry 本身仍拦同级路径重叠（绕过 Http 的调用方也不能造出两个入口）", async () => {
    // `Http.add` 的命名空间让「不同注册名必不同首段」，所以跨命名空间重叠不可能发生。
    // 但 `RouteRegistry` 是对外导出的，直接用它拼 router 时仍必须被拦下 ——
    // 否则同一个过程名会有两个实现，谁生效取决于合并顺序。
    const { http, fiber } = await bootHttp()
    const registry = http!.routeRegistry
    registry.add("a", http!.router({ x: http!.procedure.query(() => 1) }))
    expect(() => registry.add("b", http!.router({ x: http!.procedure.query(() => 2) }))).toThrow(/已由 "a" 注册/)
    expect(registry.procedureNames()).toEqual(["x"])
    await fiber.dispose()
  })

  test("过程名非法（斜杠、空白）在登记侧抛错", async () => {
    const { http, fiber } = await bootHttp()
    for (const bad of ["a/b", "a b"]) {
      expect(() => http!.add("bad", http!.router({ [bad]: http!.procedure.query(() => 1) }))).toThrow(/含非法段/)
    }
    expect(http!.inspect().routers).toEqual({})
    await fiber.dispose()
  })

  test("maxRoutersPerName 超限抛错，不静默丢弃", async () => {
    const { http, fiber } = await bootHttp({ config: { maxRoutersPerName: 2 } })
    http!.add("s", http!.router({ a: http!.procedure.query(() => 1) }))
    http!.add("s", http!.router({ b: http!.procedure.query(() => 2) }))
    expect(() => http!.add("s", http!.router({ c: http!.procedure.query(() => 3) }))).toThrow(/超过上限 2/)
    expect(http!.procedureNames()).toEqual(["s.b"])
    await fiber.dispose()
  })

  test("不是 tRPC router 时报错，而不是等到合并时炸", async () => {
    const { http, fiber } = await bootHttp()
    expect(() => http!.add("junk", {} as any)).toThrow(/不是 tRPC router/)
    await fiber.dispose()
  })
})

describe("上下文工厂注册", () => {
  test("工厂按名字排序执行，后者覆盖同名字段", async () => {
    const { http, fiber } = await bootHttp()
    http!.useContext("b", () => ({ visitTenantId: 20 }))
    http!.useContext("a", () => ({ visitTenantId: 10 }))

    // 名字顺序 a → b，所以 b 的后写值生效；这是「装配顺序确定」而不是「谁先注册谁赢」。
    const contexts = (http as any).contexts
    const built = await contexts.build(new Request("http://x/trpc/x"))
    expect(built.visitTenantId).toBe(20)
    await fiber.dispose()
  })

  test("退订幂等，卸载后工厂表归零", async () => {
    const { http, fiber } = await bootHttp()
    const off = http!.useContext("auth", () => ({ principal: null }))
    expect(http!.inspect().contextFactories).toEqual({ auth: 1 })
    off()
    off()
    expect(http!.inspect().contextFactories).toEqual({})
    await fiber.dispose()
  })

  test("没有工厂时得到匿名上下文", async () => {
    const { http, fiber } = await bootHttp()
    const built = await (http as any).contexts.build(new Request("http://x/trpc/x"))
    expect(built.principal).toBeNull()
    expect(built.visitTenantId).toBeNull()
    await fiber.dispose()
  })
})
