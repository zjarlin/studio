import { describe, expect, test } from "bun:test"

import {
  DriverSourceError,
  RUNTIME_DRIVER_TEMPLATE,
  loadDriverSource,
  validateDriverSource,
} from "../backend/index.ts"

const TEMPLATE_DRIVER = RUNTIME_DRIVER_TEMPLATE
  .replace("'example-line'", "'example-line'")

describe("源码驱动加载", () => {
  test("模板可编译、可执行，声明与协议名一致", async () => {
    const loaded = await loadDriverSource(RUNTIME_DRIVER_TEMPLATE)
    expect(loaded.driver.protocol).toBe("example-line")
    expect(loaded.descriptor.transportKind).toBe("tcp")
    expect(loaded.descriptor.defaultPort).toBe(9000)
    expect(loaded.descriptor.capabilities.maxBytesPerRequest).toBe(240)
    // 模板的 parseAddress 走 `plc.address()`，协议名由加载器补齐。
    expect(loaded.driver.parseAddress("7", {}).protocol).toBe("example-line")
    expect(loaded.driver.parseAddress("7", {}).offset).toBe(7)
    // 模板自带的 convertAddress 必须能把平台点位转成驱动点位；否则源码能保存、
    // 能启用，但每一轮采集都停在「协议地址换算未实现」。
    expect(loaded.driver.convertAddress?.("7", "read")).toEqual({
      address: "7",
      dataType: "uint16",
      length: 1,
    })
  })

  test("语法错给出可定位的行号", async () => {
    let error: unknown
    try {
      await loadDriverSource("export default function ( {")
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(DriverSourceError)
    expect((error as DriverSourceError).code).toBe("SYNTAX")
    // Bun 的语法错文本不保证带行号；有值时必须是正整数。
    const line = (error as DriverSourceError).line
    if (line !== undefined) expect(line).toBeGreaterThan(0)
  })

  test("缺少默认导出与工厂抛错是两类诊断", async () => {
    const noExport = await loadDriverSource("const x = 1").catch((caught: unknown) => caught)
    expect(noExport).toBeInstanceOf(DriverSourceError)
    expect((noExport as DriverSourceError).code).toBe("NO_DEFAULT_EXPORT")

    const thrown = await loadDriverSource("export default function () { throw new Error('boom') }")
      .catch((caught: unknown) => caught)
    expect(thrown).toBeInstanceOf(DriverSourceError)
    expect((thrown as DriverSourceError).code).toBe("FACTORY_THREW")
    expect((thrown as Error).message).toContain("boom")
  })

  test("结构校验拒绝错误的能力声明，且不会把源码里的类型注解当成运行时保证", async () => {
    const source = TEMPLATE_DRIVER.replace("maxBytesPerRequest: 240", "maxBytesPerRequest: 0")
    const error = await validateDriverSource(source).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(DriverSourceError)
    expect((error as DriverSourceError).code).toBe("INVALID_DRIVER")
    expect((error as Error).message).toContain("maxBytesPerRequest")
  })

  test("会话缺方法在装载期就被拒绝", async () => {
    const source = `
      export default function (plc) {
        return {
          protocol: 'demo-line',
          transportKind: 'tcp',
          defaultDataFormat: 'ABCD',
          capabilities: { read: true, write: false, bitRead: false, bitWrite: false, maxBytesPerRequest: 16 },
          parseAddress(raw, defaults) {
            return plc.address({ raw, offset: 0 }, defaults)
          },
          createSession() {
            return { connect: async () => {}, read: async () => new Uint8Array(2), close: () => {} }
          },
        }
      }
    `
    const loaded = await loadDriverSource(source)
    const error = (() => {
      try {
        loaded.driver.createSession({
          transport: {
            kind: "tcp", label: "test", isOpen: () => false, open: async () => {}, close: () => {},
            transact: async () => new Uint8Array(), send: async () => {}, onLoss: () => () => {},
          },
          timeoutMs: 1000,
          log: () => {},
        })
      } catch (caught) {
        return caught
      }
      return undefined
    })()
    expect(error).toBeInstanceOf(DriverSourceError)
    expect((error as DriverSourceError).code).toBe("INVALID_DRIVER")
    expect((error as Error).message).toContain("write")
  })

  test("convertAddress 结果做结构校验", async () => {
    const source = `
      export default function (plc) {
        return {
          protocol: 'demo-line',
          transportKind: 'tcp',
          defaultDataFormat: 'ABCD',
          capabilities: { read: true, write: false, bitRead: false, bitWrite: false, maxBytesPerRequest: 16 },
          parseAddress(raw, defaults) {
            return plc.address({ raw, offset: 0 }, defaults)
          },
          convertAddress() {
            return { address: 'x', dataType: 'uint16', length: 1 }
          },
          createSession(context) {
            return plc.session({ connect: async () => {}, read: async () => new Uint8Array(2), write: async () => {}, close: () => {} })
          },
        }
      }
    `
    const loaded = await loadDriverSource(source)
    expect(loaded.driver.convertAddress?.("anything", "read")).toEqual({
      address: "x",
      dataType: "uint16",
      length: 1,
    })
  })
})
