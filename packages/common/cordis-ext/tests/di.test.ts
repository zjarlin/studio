import { describe, expect, test } from "bun:test"
import { Context } from "@deepseek-ai/cordis"
import { effectScope } from "vue"
import {
  Component,
  Contribution,
  InversifyBridge,
  Single,
  type Token,
  apply as diPlugin,
  createToken,
  inject,
  multiInject,
} from "../backend/index.ts"
import { useAll } from "../frontend/vue.ts"

abstract class DeviceDriver {
  abstract readonly name: string
}

@Single()
class LocalDeviceDriver {}

@Single()
class CordisDriver {
  static readonly provide = "test/cordis-driver"
  readonly name = "cordis"
}

const CordisToken = Symbol.for("test/cordis-token") as Token<{ readonly name: string }>

@Single(CordisToken)
class CordisTokenDriver {
  readonly name = "token"
}

@Single(DeviceDriver)
class ModbusDriver extends DeviceDriver {
  readonly name = "modbus"
}

@Single(DeviceDriver)
class S7Driver extends DeviceDriver {
  readonly name = "s7"
}

const DriverCatalog = createToken<{ name: string }>("DriverCatalog")

/** 贡献点夹具：顶栏按钮这一类「多实现目录」。 */
abstract class HeaderContribution extends Contribution {
  abstract readonly label: string
}

/**
 * 静态形态的贡献点夹具。
 *
 * 单独一个 token：`@Single` 在**模块求值期**就登记进容器，是进程级的；
 * 拿它和运行期 `contribute` 共用 token 会让每条用例都看得见它（正是下面要证明的
 * 「静态与运行期写进同一张表」）。
 */
abstract class StaticContribution extends Contribution {
  abstract readonly label: string
}

@Single(StaticContribution)
class DecoratedContribution extends StaticContribution {
  readonly id = "decorated"
  readonly label = "注解贡献"
  override readonly order = 120
}

class PrimaryHeader extends HeaderContribution {
  readonly id = "primary"
  readonly label = "主按钮"
  override readonly order = 200
}

class SecondaryHeader extends HeaderContribution {
  readonly id = "secondary"
  readonly label = "次按钮"
  override readonly order = 10
}

class DecoratedDuplicate extends StaticContribution {
  readonly id = "decorated"
  readonly label = "撞 id 的运行期贡献"
}

class RuntimeSibling extends StaticContribution {
  readonly id = "runtime"
  readonly label = "运行期贡献"
  override readonly order = 5
}

const LateDependency = createToken<{ readonly name: string }>("LateDependency")

@Single()
class LateCordisDriver {
  static readonly provide = "test/late-cordis-driver"

  constructor(@inject(LateDependency) readonly dependency: { readonly name: string }) {}
}

@Component()
class Catalog {
  constructor(@multiInject(DeviceDriver) readonly drivers: DeviceDriver[]) {}
}

describe("Cordis Inversify bridge", () => {
  test("decorated providers are collected and getAll is typed", async () => {
    const root = new Context()
    const fiber = await root.plugin(diPlugin)

    const drivers = root.di.getAll(DeviceDriver)
    expect(drivers.map((driver) => driver.name)).toEqual(["modbus", "s7"])
    expect(root.di.get(Catalog).drivers).toHaveLength(2)
    const localDriver = root.di.get(LocalDeviceDriver)
    expect(localDriver).toBeInstanceOf(LocalDeviceDriver)
    expect(root.get("localDeviceDriver")).toBe(localDriver)
    expect(root.di.get(LocalDeviceDriver)).toBe(localDriver)
    expect(root.get("test/cordis-driver")).toBe(root.di.get(CordisDriver))
    expect(root.get("test/cordis-token")).toBe(root.di.get(CordisToken))

    await fiber.dispose()
  })

  test("bindInstance is a single-value port: rebound value replaces the previous one", async () => {
    // `bindInstance` 是**单值端口**语义（独立预览覆盖宿主实现就靠它）。
    // 「多实现目录」是 `contribute` 的职责，见下一条用例 —— 两者不是一个东西。
    const root = new Context()
    const fiber = await root.plugin(InversifyBridge)
    const first = { name: "first" }
    const second = { name: "second" }

    const firstFiber = await root.plugin({
      name: "test/first",
      inject: ["di"],
      apply(ctx) {
        ctx.di.bindInstance(DriverCatalog, first)
      },
    })
    const secondFiber = await root.plugin({
      name: "test/second",
      inject: ["di"],
      apply(ctx) {
        ctx.di.bindInstance(DriverCatalog, second)
      },
    })

    expect(root.di.getAll(DriverCatalog)).toEqual([second])
    await firstFiber.dispose()
    expect(root.di.getAll(DriverCatalog)).toEqual([second])
    await secondFiber.dispose()
    expect(root.di.getAll(DriverCatalog)).toEqual([])
    await fiber.dispose()
  })

  test("contribute appends contributions and retracts exactly its own on Fiber unload", async () => {
    const root = new Context()
    const fiber = await root.plugin(InversifyBridge)

    const firstFiber = await root.plugin({
      name: "test/first",
      inject: ["di"],
      apply(ctx) {
        ctx.di.contribute(HeaderContribution, new PrimaryHeader())
      },
    })
    const secondFiber = await root.plugin({
      name: "test/second",
      inject: ["di"],
      apply(ctx) {
        ctx.di.contribute(HeaderContribution, new SecondaryHeader())
      },
    })

    // 追加，不是替换：两条都在，且保持注册顺序（order 由 useAll 排序，容器不管顺序）。
    expect(root.di.getAll(HeaderContribution).map((item) => item.id)).toEqual(["primary", "secondary"])

    await firstFiber.dispose()
    expect(root.di.getAll(HeaderContribution).map((item) => item.id)).toEqual(["secondary"])

    await secondFiber.dispose()
    expect(root.di.getAll(HeaderContribution)).toEqual([])
    await fiber.dispose()
  })

  test("contribute rejects a duplicate id inside the same token", async () => {
    const root = new Context()
    const fiber = await root.plugin(InversifyBridge)
    root.di.contribute(HeaderContribution, new PrimaryHeader())

    expect(() => root.di.contribute(HeaderContribution, new PrimaryHeader())).toThrow(/贡献重复注册/)
    // 与静态注解贡献也不能撞 id：同一张表，同一条规则。
    expect(() => root.di.contribute(StaticContribution, new DecoratedDuplicate())).toThrow(/贡献重复注册/)
    // 不同 id 则追加：静态与运行期贡献共存于同一个 token。
    root.di.contribute(StaticContribution, new RuntimeSibling())
    expect(root.di.getAll(StaticContribution).map((item) => item.id)).toEqual(["decorated", "runtime"])

    await fiber.dispose()
  })

  test("useAll sorts by order, stays referentially stable, and follows Fiber unload", async () => {
    const root = new Context()
    const fiber = await root.plugin(InversifyBridge)
    const scope = effectScope()

    const headers = scope.run(() => useAll(HeaderContribution))
    expect(headers?.value.map((item) => item.id)).toEqual([])

    const lateFiber = await root.plugin({
      name: "test/late",
      inject: ["di"],
      apply(ctx) {
        // 注册顺序与 order 相反：`useAll` 必须按 order 排，不能依赖容器顺序。
        ctx.di.contribute(HeaderContribution, new PrimaryHeader())
        ctx.di.contribute(HeaderContribution, new SecondaryHeader())
      },
    })

    expect(headers?.value.map((item) => item.id)).toEqual(["secondary", "primary"])

    // 引用稳定：容器有别的变化（这里再绑一个单值端口）时，贡献列表原位返回。
    const before = headers?.value
    root.di.bindInstance(DriverCatalog, { name: "unrelated" })
    expect(headers?.value).toBe(before)

    await lateFiber.dispose()
    expect(headers?.value).toEqual([])

    scope.stop()
    await fiber.dispose()
  })

  test("late port bindings publish providers that were unresolved at bridge startup", async () => {
    const root = new Context()
    const fiber = await root.plugin(InversifyBridge)

    expect(() => root.di.get(LateCordisDriver)).toThrow()

    const dependency = { name: "late" }
    root.di.bindInstance(LateDependency, dependency)

    expect(root.di.get(LateCordisDriver).dependency).toBe(dependency)
    expect(root.get("test/late-cordis-driver")).toBe(root.di.get(LateCordisDriver))

    await fiber.dispose()
  })

  test("get keeps Inversify's ambiguous-binding error", async () => {
    const root = new Context()
    const fiber = await root.plugin(InversifyBridge)

    // 单值端口二次绑定是替换，不会歧义；歧义来自「同一 token 的多条贡献」。
    root.di.bindInstance(DriverCatalog, { name: "first" })
    root.di.bindInstance(DriverCatalog, { name: "second" })
    expect(root.di.get(DriverCatalog)).toEqual({ name: "second" })

    root.di.contribute(HeaderContribution, new PrimaryHeader())
    root.di.contribute(HeaderContribution, new SecondaryHeader())

    expect(() => root.di.get(HeaderContribution)).toThrow(/Ambiguous bindings/)
    await fiber.dispose()
  })
})
