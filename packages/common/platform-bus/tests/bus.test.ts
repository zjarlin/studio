import { describe, expect, test } from "bun:test"
import { Context } from "@deepseek-ai/cordis"

import * as busPlugin from "../backend/index.ts"
import { BUS_TOPIC_SEPARATOR, busTopic, busTopicSegments, busTopicStartsWith } from "../shared/index.ts"

/**
 * 为什么这些断言重要：总线的两类缺陷都是**静默**的。
 *
 * 1. 少了 `ctx.effect` 包一层 → 插件已卸载、监听器还挂在表里，日志/写库继续跑，没有任何报错；
 * 2. `maxListenersPerTopic` 静默失效 → 某个 topic 派发越来越慢，也看不出是谁注册多了。
 *
 * 所以这里既断言「行为」（谁收到事件），也直接读订阅表（`inspect()`），
 * 不能只断言 `emit()` 的返回值 —— 表里挂着但没人理时返回值也是 0 之外的值。
 */

async function bootBus(config: Record<string, unknown> = {}) {
  const root = new Context()
  root.baseUrl = import.meta.url
  const fiber = await root.plugin(busPlugin, busPlugin.Config.parse(config))
  return { root, fiber, bus: root.bus }
}

/** 一个只在卸载时才该消失的订阅者插件。 */
function subscriber(pluginName: string, topics: readonly string[], hits: string[]) {
  return {
    name: pluginName,
    inject: ["bus"],
    apply(ctx: any) {
      for (const topic of topics) {
        ctx.effect(() =>
          ctx.bus.on(topic, (payload: unknown) => {
            hits.push(`${topic}:${String(payload)}`)
          }),
        )
      }
    },
  }
}

describe("bus 订阅与派发", () => {
  test("订阅后能收到派发，返回值是被通知的监听器数量", async () => {
    const { bus, fiber } = await bootBus()
    const a: string[] = []
    const b: string[] = []
    bus.on("iot/point", (value) => void a.push(String(value)))
    bus.on("iot/point", (value) => void b.push(String(value)))
    bus.on("iot/alarm", () => void a.push("alarm"))

    expect(bus.emit("iot/point", "42")).toBe(2)
    expect(a).toEqual(["42"])
    expect(b).toEqual(["42"])
    expect(bus.inspect()).toEqual({ "iot/point": 2, "iot/alarm": 1 })
    await fiber.dispose()
  })

  test("退订函数只摘自己，且重复调用幂等", async () => {
    const { bus, fiber } = await bootBus()
    const hits: string[] = []
    const offFirst = bus.on("iot/point", () => void hits.push("first"))
    bus.on("iot/point", () => void hits.push("second"))

    offFirst()
    bus.emit("iot/point", null)
    expect(hits).toEqual(["second"])

    // 幂等：再摘一次不能把后来注册的同 topic 监听器也摘掉。
    offFirst()
    bus.emit("iot/point", null)
    expect(hits).toEqual(["second", "second"])
    expect(bus.inspect()).toEqual({ "iot/point": 1 })
    await fiber.dispose()
  })

  test("卸载后订阅表归零（不能只断言 emit 返回 0）", async () => {
    const { root, bus } = await bootBus()
    const hits: string[] = []
    const fiber = await root.plugin(subscriber("test/one", ["iot/point", "iot/alarm"], hits))

    // 子插件直接在自己的 fiber 里注册，父级必须能看见
    expect(bus.inspect()).toEqual({ "iot/point": 1, "iot/alarm": 1 })
    bus.emit("iot/point", "before")
    expect(hits).toEqual(["iot/point:before"])

    await fiber.dispose()
    expect(bus.inspect()).toEqual({})
    expect(bus.emit("iot/point", "after")).toBe(0)
    expect(hits).toEqual(["iot/point:before"])
  })

  test("总线插件自身卸载后订阅表也清空，重装不会看到旧监听器", async () => {
    const root = new Context()
    root.baseUrl = import.meta.url
    const fiber = await root.plugin(busPlugin, busPlugin.Config.parse({}))
    // dispose 之后 root.bus 这个服务本身就没了（Service 随 fiber 一起注销），
    // 所以要在卸载前抓住实例，才能读卸载后的订阅表。
    const bus = root.bus
    const hits: string[] = []
    const off = bus.on("iot/point", () => void hits.push("hit"))
    expect(bus.inspect()).toEqual({ "iot/point": 1 })
    expect(off).toBeTypeOf("function")

    await fiber.dispose()
    expect(bus.inspect()).toEqual({})
    expect(root.reflect.get("bus")).toBeUndefined()

    const again = await root.plugin(busPlugin, busPlugin.Config.parse({}))
    // 重装得到的是新实例，绝不能带着上一代遗留的监听器
    expect(root.bus).not.toBe(bus)
    expect(root.bus.inspect()).toEqual({})
    expect(root.bus.emit("iot/point", "x")).toBe(0)
    expect(hits).toEqual([])
    await again.dispose()
  })

  test("maxListenersPerTopic 超限抛错，且不留下空 topic 残项", async () => {
    const { bus, fiber } = await bootBus({ maxListenersPerTopic: 2 })
    bus.on("iot/point", () => {})
    bus.on("iot/point", () => {})
    expect(() => bus.on("iot/point", () => {})).toThrow("超过上限 2")
    expect(bus.inspect()).toEqual({ "iot/point": 2 })

    // 新 topic 上的第一次订阅也不能因为超限逻辑先建集合再抛错
    expect(() => bus.on("", () => {})).toThrow("topic 不能为空")
    expect(bus.inspect()).toEqual({ "iot/point": 2 })
    await fiber.dispose()
  })

  test("emit 不等异步监听器，失败进 takeFailure 且不打扰其它监听器", async () => {
    const { bus, fiber } = await bootBus()
    const hits: string[] = []
    bus.on("iot/point", () => {
      throw new Error("boom")
    })
    bus.on("iot/point", () => void hits.push("still-here"))

    expect(bus.emit("iot/point", null)).toBe(2)
    expect(hits).toEqual(["still-here"])
    expect(bus.takeFailure()?.message).toBe("boom")
    // 读取即清空：重复读拿到 undefined，避免诊断端点展示旧错误
    expect(bus.takeFailure()).toBeUndefined()

    bus.on("iot/async-fail", async () => {
      throw new Error("async boom")
    })
    bus.emit("iot/async-fail", null)
    await Bun.sleep(0)
    expect(bus.takeFailure()?.message).toBe("async boom")
    await fiber.dispose()
  })

  test("emitAsync 顺序 await，抛错中断并冒泡", async () => {
    const { bus, fiber } = await bootBus()
    const order: string[] = []
    bus.on("iot/seq", async () => {
      await Bun.sleep(5)
      order.push("slow")
    })
    bus.on("iot/seq", () => void order.push("fast"))
    expect(await bus.emitAsync("iot/seq", null)).toBe(2)
    expect(order).toEqual(["slow", "fast"])

    bus.on("iot/boom", () => {
      throw new Error("boom")
    })
    bus.on("iot/boom", () => void order.push("unreachable"))
    await expect(bus.emitAsync("iot/boom", null)).rejects.toThrow("boom")
    expect(order).toEqual(["slow", "fast"])
    await fiber.dispose()
  })
})

describe("topic 拼写", () => {
  test("busTopic 丢掉空段，分隔符是 /", () => {
    expect(BUS_TOPIC_SEPARATOR).toBe("/")
    expect(busTopic("iot", "point", "a")).toBe("iot/point/a")
    expect(busTopic("", "iot", "", "point")).toBe("iot/point")
    expect(busTopic()).toBe("")
  })

  test("busTopicSegments 把空 topic 拆成空数组", () => {
    expect(busTopicSegments("")).toEqual([])
    expect(busTopicSegments("iot/point/a")).toEqual(["iot", "point", "a"])
  })

  test("busTopicStartsWith 按整段比较，不做字符串前缀", () => {
    expect(busTopicStartsWith("iot/point/a", "iot/point")).toBe(true)
    expect(busTopicStartsWith("iot/point", "iot/point")).toBe(true)
    expect(busTopicStartsWith("iot/point/a", "")).toBe(true)
    expect(busTopicStartsWith("iot/point/a", "iot/po")).toBe(false)
    expect(busTopicStartsWith("iot/pointa", "iot/point")).toBe(false)
  })
})
