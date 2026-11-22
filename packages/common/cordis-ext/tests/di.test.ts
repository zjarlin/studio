import { describe, expect, test } from "bun:test"
import { Context } from "@deepseek-ai/cordis"
import {
  Component,
  InversifyBridge,
  Single,
  type Token,
  apply as diPlugin,
  createToken,
  multiInject,
} from "../backend/index.ts"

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

  test("bindInstance follows the plugin Fiber lifecycle", async () => {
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

    expect(root.di.getAll(DriverCatalog)).toEqual([first, second])
    await firstFiber.dispose()
    expect(root.di.getAll(DriverCatalog)).toEqual([second])
    await secondFiber.dispose()
    expect(root.di.getAll(DriverCatalog)).toEqual([])
    await fiber.dispose()
  })

  test("get keeps Inversify's ambiguous-binding error", async () => {
    const root = new Context()
    const fiber = await root.plugin(InversifyBridge)

    root.di.bindInstance(DriverCatalog, { name: "first" })
    root.di.bindInstance(DriverCatalog, { name: "second" })

    expect(() => root.di.get(DriverCatalog)).toThrow(/Ambiguous bindings/)
    await fiber.dispose()
  })
})
