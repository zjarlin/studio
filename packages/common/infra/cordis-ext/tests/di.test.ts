import { describe, expect, test } from "bun:test"
import { Context } from "@deepseek-ai/cordis"
import { effectScope } from "vue"
import {
  Component,
  Contribution,
  InversifyBackend,
  Single,
  type Token,
  apply as diPlugin,
  createToken,
  inject,
  multiInject,
  optionalInject,
  resolveRequiredService,
  resolveService,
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

/**
 * 硬依赖已满足、**可选**端口还没绑的 provider。
 *
 * 它是本轮那个缺陷的最小复现：`InversifyBackend` 每次绑完东西都会投影一遍
 * provider，而投影要 `container.get()`（= 实例化，`@Single` 还是单例）。
 * `@inject` 缺依赖会抛 `BINDING_NOT_FOUND`，那里已经跳过；`@optionalInject`
 * 的**不抛**，解析成 `undefined`，于是单例被带着 `undefined` 冻住 ——
 * 端口后来绑上也读不回来。
 *
 * 两个 token 缺一不可：`HardDependency` 让它在桥接构造后就能被解析（否则
 * 「没被提前实例化」可能只是缺硬依赖造成的，测不出真正的缺陷）；`OptionalPort`
 * 是那位晚到的可选端口。
 */
const HardDependency = createToken<{ readonly name: string }>("HardDependency")
const OptionalPort = createToken<{ readonly name: string }>("OptionalPort")

@Single()
class OptionalPortDriver {
  static readonly provide = "test/optional-port-driver"

  constructor(
    @inject(HardDependency) readonly hard: { readonly name: string },
    @optionalInject(OptionalPort) readonly optional: { readonly name: string } | undefined,
  ) {}
}

@Component()
class Catalog {
  constructor(@multiInject(DeviceDriver) readonly drivers: DeviceDriver[]) {}
}

describe("Cordis Inversify bridge", () => {
  test("容器只有一个单值读入口 get，可选能力靠参数表达", async () => {
    const root = new Context()
    const fiber = await root.plugin(diPlugin)

    // 同一个 token 连取两次拿到同一个实例：`@Single()` 的语义没被读入口影响。
    expect(root.di.get(LocalDeviceDriver)).toBe(root.di.get(LocalDeviceDriver))
    // 可选能力：没绑定返回 undefined，而不是抛错。
    expect(root.di.get(createToken<LocalDeviceDriver>("Missing"), { optional: true })).toBeUndefined()
    // 必选语义仍然响亮失败。
    expect(() => root.di.get(createToken<LocalDeviceDriver>("Missing"))).toThrow()

    // 无 Cordis 侧的原语与容器读入口是同一套判据，`.frontend/vue` 只是它上面的
    // `ComputedRef` 包装 —— 它们不该各自有一套「未装配」文案。
    expect(resolveRequiredService(LocalDeviceDriver, root.di)).toBe(root.di.get(LocalDeviceDriver))
    // `resolveService` 的可选签名返回 `T | undefined`（未装配就是 undefined），
    // 所以这里先断言取到了，再比对身份 —— 不能省成一句 `toBe`，那会让
    // 「两个原语读同一份绑定」这条判据在有绑定时就失去意义。
    const resolved: LocalDeviceDriver | undefined = resolveService(LocalDeviceDriver, root.di)
    expect(resolved).toBe(root.di.get(LocalDeviceDriver))
    expect(resolveService(createToken<LocalDeviceDriver>("Missing"), root.di)).toBeUndefined()
    expect(() => resolveRequiredService(createToken<LocalDeviceDriver>("Missing"), root.di)).toThrow(
      /未装配服务/,
    )

    await fiber.dispose()
  })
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
    const fiber = await root.plugin(InversifyBackend)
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
    const fiber = await root.plugin(InversifyBackend)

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
    const fiber = await root.plugin(InversifyBackend)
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
    const fiber = await root.plugin(InversifyBackend)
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

  /**
   * 可选端口的晚绑定必须被 provider **看到**。
   *
   * 修好之前这条是红的，红的样子正是线上的样子：`root.get(name)` 拿到的那个单例
   * 里 `optional` 是 `undefined`，`root.di.get()` 再取还是同一个被冻住的实例。
   * 生产后果是 `/system/database-connection` 永远 404
   * （`ConnectionSettingsService.available` 恒 false）与运行期 CRUD 的发号器
   * 永远缺号 —— 编译不红、装配顺序恰好正确的用例里也不红。
   */
  test("optional ports bound after the bridge starts are not frozen as undefined", async () => {
    const root = new Context()
    const fiber = await root.plugin(InversifyBackend)

    // 绑定硬依赖：这一步会让桥接尝试投影 provider。修好之前它就在这里
    // `container.get()` 成功（可选位解析成 undefined），把单例冻住。
    root.di.bindInstance(HardDependency, { name: "hard" })
    // 修好之前：Cordis 上已经有值了，只是里面的可选位是 undefined。
    // 修好之后：桥接发现可选端口还没绑，先不投影（也就没有提前实例化）。
    expect(root.get("test/optional-port-driver", false)).toBeUndefined()

    // 端口到位。
    const optional = { name: "optional" }
    root.di.bindInstance(OptionalPort, optional)

    // 判据取**行为**而不是「有没有被提前实例化」：实例何时建出来是内部细节，
    // 「provider 拿到了后绑的端口」才是契约。
    const driver = root.di.get(OptionalPortDriver)
    expect(driver.hard.name).toBe("hard")
    expect(driver.optional).toBe(optional)
    // 投影到 Cordis 的也必须是**同一个**实例（不是另一个没被更新的副本）。
    expect(root.get("test/optional-port-driver", false)).toBe(driver)

    await fiber.dispose()
  })

  test("late port bindings publish providers that were unresolved at bridge startup", async () => {
    const root = new Context()
    const fiber = await root.plugin(InversifyBackend)

    expect(() => root.di.get(LateCordisDriver)).toThrow()

    const dependency = { name: "late" }
    root.di.bindInstance(LateDependency, dependency)

    expect(root.di.get(LateCordisDriver).dependency).toBe(dependency)
    expect(root.get("test/late-cordis-driver")).toBe(root.di.get(LateCordisDriver))

    await fiber.dispose()
  })

  test("get keeps Inversify's ambiguous-binding error", async () => {
    const root = new Context()
    const fiber = await root.plugin(InversifyBackend)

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
