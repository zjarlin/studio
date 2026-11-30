import { describe, expect, test } from "bun:test"
import { Context, type Fiber, type Plugin as CordisPlugin } from "@deepseek-ai/cordis"

import { createPluginEntry, type PluginEntry } from "../shared/index.ts"

/**
 * 双 Fiber 条目的用例全部在**真 Cordis 上下文**里跑。
 *
 * 这里要钉的是「生命周期事实」，不是我们的包装层：依赖消失时 disposer 有没有跑、
 * 依赖回来时重建了几次、装载失败后还能不能重试。用 stub 替掉 Cordis 之后，
 * 这些全部变成「我们以为 Cordis 会这么做」—— 而这张表正是当初花了三轮实测才填出来的。
 */

/**
 * 记录一次 apply / dispose 的探针插件。
 *
 * 失败预算用**共享计数器对象**（`{ remaining }`）而不是数字：每条条目每次装载都会
 * 新建一个插件对象，按值传进去的 `failTimes` 会随对象一起重置 —— 于是「只失败一次」
 * 变成「每代都失败」，用例断言「依赖重来后 inner 重建成功」会永远红。
 */
function probe(name: string, log: string[], options: { failures?: { remaining: number } } = {}): CordisPlugin {
  const budget = options.failures
  return {
    name,
    apply(ctx: Context) {
      if (budget !== undefined && budget.remaining > 0) {
        budget.remaining -= 1
        throw new Error(`${name} 第一次启动失败`)
      }
      log.push(`apply:${name}`)
      ctx.effect(() => () => {
        log.push(`dispose:${name}`)
      })
    },
  }
}

function boot(): Context {
  const root = new Context()
  root.baseUrl = import.meta.url
  return root
}

async function tick(ms = 15): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

describe("依赖门与自动重建", () => {
  test("依赖未满足时连装载动作都不跑；依赖出现后装载一次", async () => {
    const root = boot()
    const log: string[] = []
    let loads = 0
    const entry = createPluginEntry(root, {
      id: "test/gate",
      inject: ["demo:svc"],
      load: () => {
        loads += 1
        return probe("inner", log)
      },
    })

    await tick()
    expect(loads).toBe(0)
    expect(entry.phase).toBe("pending")
    expect(entry.innerFiber).toBeUndefined()

    const release = root.provide("demo:svc", {})
    await tick()
    expect(loads).toBe(1)
    expect(entry.phase).toBe("active")
    expect(log).toEqual(["apply:inner"])
    release()
    await entry.dispose()
  })

  test("依赖消失 → 先跑 disposer 再卸载；依赖回来 → 重建一代新的 inner", async () => {
    const root = boot()
    const log: string[] = []
    const entry = createPluginEntry(root, {
      id: "test/rebuild",
      inject: ["demo:svc"],
      load: () => probe("inner", log),
    })

    const first = root.provide("demo:svc", {})
    await tick()
    const firstInner = entry.innerFiber as Fiber
    expect(entry.phase).toBe("active")

    first()
    await tick()
    // 顺序是硬约束：disposer 必须在本代卸载时立刻跑完（否则下一代起来时上一代还在跑）。
    expect(log).toEqual(["apply:inner", "dispose:inner"])
    expect(entry.phase).toBe("pending")
    expect(entry.innerFiber).toBeUndefined()

    root.provide("demo:svc", {})
    await tick()
    expect(log).toEqual(["apply:inner", "dispose:inner", "apply:inner"])
    expect(entry.phase).toBe("active")
    expect(entry.innerFiber).not.toBe(firstInner)
    await entry.dispose()
  })

  test("装载动作抛错：条目 failed，且**不会**被钉死 —— 依赖变化后会重试", async () => {
    const root = boot()
    const log: string[] = []
    let attempts = 0
    const entry = createPluginEntry(root, {
      id: "test/load-failure",
      inject: ["demo:svc"],
      load: () => {
        attempts += 1
        if (attempts === 1) return Promise.reject(new Error("远端 chunk 没拉到"))
        return probe("inner", log)
      },
    })

    let release = root.provide("demo:svc", {})
    await tick()
    expect(attempts).toBe(1)
    expect(entry.phase).toBe("failed")
    expect((entry.error as Error).message).toContain("chunk")

    // 关键差异（实测）：outer **不 await** inner、装载动作的失败也不钉死。
    // 这一条若改成「await inner」，条目会永久 failed，点重装也没反应。
    release()
    await tick()
    release = root.provide("demo:svc", {})
    await tick()
    expect(attempts).toBe(2)
    expect(entry.phase).toBe("active")
    expect(log).toEqual(["apply:inner"])
    release()
    await entry.dispose()
  })

  test("inner 的 apply 抛错：条目失败但 outer 存活，依赖重来后 inner 重建", async () => {
    const root = boot()
    const log: string[] = []
    const failures = { remaining: 1 }
    const entry = createPluginEntry(root, {
      id: "test/inner-failure",
      inject: ["demo:svc"],
      load: () => probe("inner", log, { failures }),
    })
    expect(failures.remaining).toBe(1)

    const release = root.provide("demo:svc", {})
    await tick()
    expect(entry.phase).toBe("failed")
    expect((entry.error as Error).message).toContain("第一次启动失败")
    expect(log).toEqual([])

    // 依赖变化 → 整代重建 → 这次 inner 正常起来（probe 的 failTimes 只用一次）。
    release()
    await tick()
    root.provide("demo:svc", {})
    await tick()
    expect(entry.phase).toBe("active")
    expect(log).toEqual(["apply:inner"])
    await entry.dispose()
  })
})

describe("whenReady：本代装载的结论", () => {
  test("依赖未满足：立刻得到 pending，不等一个永远不会来的依赖", async () => {
    const root = boot()
    const entry = createPluginEntry(root, {
      id: "test/ready-gate",
      inject: ["demo:svc"],
      load: () => probe("inner", []),
    })
    expect(await entry.whenReady()).toBe("pending")
    await entry.dispose()
  })

  test("依赖已满足：拿到 active，而不是 loading", async () => {
    const root = boot()
    const entry = createPluginEntry(root, {
      id: "test/ready-active",
      load: () => probe("inner", []),
    })
    expect(await entry.whenReady()).toBe("active")
    await entry.dispose()
  })

  test("装载失败：得到 failed 而**不** reject，原因在 error 上", async () => {
    const root = boot()
    const entry = createPluginEntry(root, {
      id: "test/ready-failed",
      load: () => Promise.reject(new Error("远端 chunk 404")),
    })
    expect(await entry.whenReady()).toBe("failed")
    expect((entry.error as Error).message).toContain("404")
    await entry.dispose()
  })

  test("多个等待者拿到同一个结论；结论到了之后不再挂起", async () => {
    const root = boot()
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const entry = createPluginEntry(root, {
      id: "test/ready-many",
      load: async () => {
        await gate
        return probe("inner", [])
      },
    })
    const waiting = [entry.whenReady(), entry.whenReady()]
    release()
    expect(await Promise.all(waiting)).toEqual(["active", "active"])
    // 已经到终态：再问一次是同步结论，不会留下新的等待者。
    expect(await entry.whenReady()).toBe("active")
    await entry.dispose()
    expect(await entry.whenReady()).toBe("disposed")
  })
})

describe("retry 与 dispose", () => {
  test("retry 立刻重建一代（不必等依赖变化）", async () => {
    const root = boot()
    const log: string[] = []
    const failures = { remaining: 0 }
    const entry = createPluginEntry(root, {
      id: "test/retry",
      load: () => probe("inner", log, { failures }),
    })
    await tick()
    expect(entry.phase).toBe("active")
    const before = entry.innerFiber

    await entry.retry()
    expect(entry.innerFiber).not.toBe(before)
    expect(log).toEqual(["apply:inner", "dispose:inner", "apply:inner"])
    await entry.dispose()
  })

  test("dispose 幂等，且卸载后 inner 的 disposer 跑完", async () => {
    const root = boot()
    const log: string[] = []
    const entry = createPluginEntry(root, { id: "test/dispose", load: () => probe("inner", log) })
    await tick()
    expect(entry.phase).toBe("active")

    await entry.dispose()
    expect(log).toEqual(["apply:inner", "dispose:inner"])
    expect(entry.phase).toBe("disposed")
    expect(entry.innerFiber).toBeUndefined()

    await entry.dispose()
    expect(log).toEqual(["apply:inner", "dispose:inner"])
    // 卸载之后 retry 必须响亮失败：静默什么都不做会让「点重装」看起来没反应。
    await expect(entry.retry()).rejects.toThrow("已卸载")
  })

  test("依赖消失与回来都会通知 onChange —— 状态迁移必须真的发出来", async () => {
    const root = boot()
    const phases: string[] = []
    const entry = createPluginEntry(root, {
      id: "test/notify-transitions",
      inject: ["demo:svc"],
      load: () => probe("inner", []),
      onChange: (current) => phases.push(current.phase),
    })
    const release = root.provide("demo:svc", {})
    await tick()
    expect(entry.phase).toBe("active")
    expect(phases).toContain("active")

    phases.length = 0
    release()
    await tick()
    expect(entry.phase).toBe("pending")
    // 这一条钉的是一个**静默失效**：`ctx.plugin()` 返回的是 `Object.create(fiber)` 的包装
    // 对象，而 `internal/status` 发的是原型上的真 fiber，写成 `fiber === outer` 恒为假，
    // 于是依赖消失后条目停在 `active`、卡片一直写「运行中」。修法见 `sameFiber()`。
    expect(phases).toContain("pending")
    await entry.dispose()
  })

  test("onChange 在状态变化时回调；观察者抛错不影响生命周期", async () => {
    const root = boot()
    const phases: string[] = []
    const entry: PluginEntry = createPluginEntry(root, {
      id: "test/on-change",
      inject: ["demo:svc"],
      load: () => probe("inner", []),
      onChange: (current) => {
        phases.push(current.phase)
        throw new Error("观察者自己的 bug")
      },
    })
    const release = root.provide("demo:svc", {})
    await tick()
    expect(entry.phase).toBe("active")
    expect(phases).toContain("active")
    release()
    await entry.dispose()
  })
})

describe("配置更新", () => {
  /** 读 `ctx` 里最新的配置，证明「就地写入」真的被插件看到。 */
  function configReader(seen: unknown[]): CordisPlugin {
    return {
      name: "config-reader",
      apply(ctx: Context, config: unknown) {
        seen.push(config)
        // 插件在使用点读字段（而不是启动时拷进闭包）：这是 volatile 生效的前提。
        ctx.effect(() => () => {
          void config
        })
      },
    }
  }

  test("只有 volatile 路径变化时：不重挂，但插件读到的对象已被就地改写", async () => {
    const root = boot()
    const seen: unknown[] = []
    const log: string[] = []
    const entry = createPluginEntry(root, {
      id: "test/volatile",
      load: () => {
        log.push("load")
        return configReader(seen)
      },
      config: { name: "demo", pollIntervalMs: 1000 },
      volatilePaths: [["pollIntervalMs"]],
    })
    await tick()
    expect(entry.phase).toBe("active")
    expect(seen).toHaveLength(1)
    const liveConfig = entry.innerFiber!.effectiveConfig as { pollIntervalMs: number }
    expect(liveConfig.pollIntervalMs).toBe(1000)

    const result = await entry.updateConfig({ name: "demo", pollIntervalMs: 5000 })
    expect(result.mode).toBe("volatile")
    expect(result.diff.volatile).toEqual([["pollIntervalMs"]])
    // 一次都没重挂。
    expect(log).toEqual(["load"])
    expect(entry.phase).toBe("active")
    // 插件启动时拿到的那**同一个对象**已被改写。
    expect(liveConfig.pollIntervalMs).toBe(5000)
    await entry.dispose()
  })

  test("普通字段变化：重挂一代，插件重新读到新配置", async () => {
    const root = boot()
    const seen: unknown[] = []
    const log: string[] = []
    const entry = createPluginEntry(root, {
      id: "test/remount",
      load: () => {
        log.push("load")
        return configReader(seen)
      },
      config: { name: "demo", pollIntervalMs: 1000 },
      volatilePaths: [["pollIntervalMs"]],
    })
    await tick()
    const first = entry.innerFiber

    const result = await entry.updateConfig({ name: "renamed", pollIntervalMs: 1000 })
    expect(result.mode).toBe("remount")
    expect(result.diff.ordinary).toEqual([["name"]])
    expect(log).toEqual(["load", "load"])
    expect(entry.innerFiber).not.toBe(first)
    expect(seen).toEqual([
      { name: "demo", pollIntervalMs: 1000 },
      { name: "renamed", pollIntervalMs: 1000 },
    ])
    await entry.dispose()
  })

  test("配置完全没变：noop，不重挂也不改写", async () => {
    const root = boot()
    const log: string[] = []
    const entry = createPluginEntry(root, {
      id: "test/noop",
      load: () => {
        log.push("load")
        return { name: "noop-inner", apply: () => {} }
      },
      config: { a: 1 },
    })
    await tick()
    const result = await entry.updateConfig({ a: 1 })
    expect(result.mode).toBe("noop")
    expect(result.diff.ordinary).toEqual([])
    expect(result.diff.volatile).toEqual([])
    expect(log).toEqual(["load"])
    await entry.dispose()
  })

  test("结构变化不加分：volatile 子树整棵消失时按普通变更重挂，而不是就地写一个不存在的键", async () => {
    const root = boot()
    const log: string[] = []
    const entry = createPluginEntry(root, {
      id: "test/structure",
      load: () => {
        log.push("load")
        return { name: "structure-inner", apply: () => {} }
      },
      config: { render: { fps: 30 } },
      volatilePaths: [["render", "fps"]],
    })
    await tick()
    const result = await entry.updateConfig({})
    expect(result.mode).toBe("remount")
    expect(result.diff.ordinary).toEqual([["render"]])
    expect(log).toEqual(["load", "load"])
    await entry.dispose()
  })
})
