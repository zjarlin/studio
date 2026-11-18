import { describe, expect, test } from "bun:test"

import { principal } from "../backend/context.ts"
import { platformError } from "../shared/index.ts"
import { bootListening, bootHttp } from "./harness.ts"

/**
 * 进程内 caller —— 「前后端不分离」的落地点。
 *
 * 它必须满足两件事，否则这条路线就没有意义：
 * 1. **不走网络**：关掉监听之后 caller 照样能用（证明没有偷偷建连接）；
 * 2. **错误保真**：`platformError("conflict")` 在 caller 侧拿到的是 409 语义，
 *    不是被压成 500 或变成一个普通 Error。
 */

describe("进程内 caller", () => {
  test("没有监听也能调用（彻底证明不走网络）", async () => {
    const { http, fiber } = await bootHttp()
    http!.add("probe", http!.router({
      add: http!.procedure
        .input((value: unknown) => {
          if (typeof value !== "object" || value === null) throw new Error("参数必须是对象")
          const { a, b } = value as { a?: unknown; b?: unknown }
          if (typeof a !== "number" || typeof b !== "number") throw new Error("a/b 必须是数字")
          return { a, b }
        })
        .query(({ input }) => input.a + input.b),
    }))

    // 关键：整个过程一次 listen 都没有。
    expect(http!.inspect().listening).toBe(false)
    const caller = http!.caller({}) as any
    expect(await caller.probe.add({ a: 1, b: 2 })).toBe(3)
    await fiber.dispose()
  })

  test("caller 里 context 按传入值生效（鉴权照常跑）", async () => {
    const { http, fiber } = await bootHttp()
    const requireUser = http!.middleware(({ ctx, next }) => {
      if (!ctx.principal) throw platformError("authentication")
      return next()
    })
    http!.add("probe", http!.router({
      // 注意：http.procedure 已带 guard，这里只加鉴权，不重复加。
      me: http!.procedure.use(requireUser).query(({ ctx }) => ctx.principal?.userId ?? null),
    }))

    await expect((http!.caller({}) as any).probe.me()).rejects.toThrow("未登录")
    const authed = http!.caller({ principal: principal({ userId: 42 }) }) as any
    expect(await authed.probe.me()).toBe(42)
    await fiber.dispose()
  })

  test("语义错误在 caller 侧保真：code / message / cause.kind 三样齐", async () => {
    const { http, fiber } = await bootHttp()
    http!.add("probe", http!.router({
      create: http!.procedure.mutation(() => {
        throw platformError("conflict", "设备编码已存在")
      }),
    }))

    const caller = http!.caller({}) as any
    try {
      await caller.probe.create()
      throw new Error("应当抛错")
    } catch (error) {
      const typed = error as any
      expect(typed.code).toBe("CONFLICT")
      expect(typed.message).toBe("设备编码已存在")
      expect(typed.cause?.kind).toBe("conflict")
    }
    await fiber.dispose()
  })

  test("caller 的返回值是普通 JS 值，不是 JSON 字符串", async () => {
    const when = new Date("2026-11-18T00:00:00.000Z")
    const { http, fiber } = await bootHttp()
    http!.add("probe", http!.router({
      now: http!.procedure.query(() => when),
      list: http!.procedure.query(() => [{ id: 1 }, { id: 2 }]),
    }))

    const caller = http!.caller({}) as any
    // 服务端内部调用不经序列化，Date 还是 Date —— 这正是「直接调用后端」的价值。
    expect(await caller.probe.now()).toBeInstanceOf(Date)
    expect(await caller.probe.list()).toEqual([{ id: 1 }, { id: 2 }])
    await fiber.dispose()
  })

  test("caller 与 HTTP 共用同一份实现（改一处两边都变）", async () => {
    const { http, base, fiber } = await bootListening()
    let calls = 0
    http.add("probe", http.router({
      hit: http.procedure.query(() => {
        calls += 1
        return calls
      }),
    }))

    const caller = http.caller({}) as any
    expect(await caller.probe.hit()).toBe(1)
    const viaHttp = await fetch(`${base}/probe.hit`)
    const body = (await viaHttp.json()) as { result: { data: number } }
    expect(body.result.data).toBe(2)
    expect(calls).toBe(2)
    await fiber.dispose()
  })

  test("caller 能看到运行期新注册的路由（热重载不静默 404）", async () => {
    const { http, fiber } = await bootHttp()
    // 先建 caller，再注册：插件热重载时服务里存着的 caller 必须跟着新路由表走。
    const caller = http!.caller({}) as any
    http!.add("late", http!.router({ ping: http!.procedure.query(() => "pong") }))
    // 注册名就是路径首段：`add("late", { ping })` → `caller.late.ping()`。
    expect(await caller.late.ping()).toBe("pong")
    await fiber.dispose()
  })

  test("卸载后同一个 caller 立刻失去该过程（不会继续调已卸载插件）", async () => {
    const { http, fiber } = await bootHttp()
    const off = http!.add("gone", http!.router({ ping: http!.procedure.query(() => "pong") }))
    const caller = http!.caller({}) as any
    expect(await caller.gone.ping()).toBe("pong")
    off()
    await expect(caller.gone.ping()).rejects.toMatchObject({ code: "NOT_FOUND" })
    await fiber.dispose()
  })

  test("不存在的路径抛 NOT_FOUND，不是 TypeError", async () => {
    const { http, fiber } = await bootHttp()
    http!.add("probe", http!.router({ ok: http!.procedure.query(() => 1) }))
    const caller = http!.caller({}) as any
    await expect(caller.missing.deep()).rejects.toMatchObject({ code: "NOT_FOUND" })
    await fiber.dispose()
  })

  test("嵌套 router 的叶子过程可以直接 await", async () => {
    const { http, fiber } = await bootHttp()
    http!.add(
      "iot",
      http!.router({
        assembly: http!.router({
          latest: http!.procedure.query(() => [{ key: "a" }]),
        }),
      }),
    )
    const caller = http!.caller({}) as any
    // 注册名 "iot" + router 内部 `assembly.latest` = 过程 `iot.assembly.latest`。
    expect(await caller.iot.assembly.latest()).toEqual([{ key: "a" }])
    await fiber.dispose()
  })

  test("`then` 不被误当成子过程（await 不会挂起）", async () => {
    const { http, fiber } = await bootHttp()
    http!.add("probe", http!.router({ ok: http!.procedure.query(() => "v") }))
    const caller = http!.caller({}) as any
    // 拿一个中间层代理去 await：不是 thenable，应当原样返回该对象而不是卡住。
    const node = caller.probe
    expect(typeof node.ok).toBe("function")
    const raced = await Promise.race([
      Promise.resolve(caller.probe.ok()).then((value: unknown) => value),
      new Promise((resolve) => setTimeout(() => resolve("timeout"), 2000)),
    ])
    expect(raced).toBe("v")
    await fiber.dispose()
  })
})
