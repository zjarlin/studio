import { describe, expect, test } from "bun:test"

import { PlcConnectionImpl } from "../backend/connection.ts"
import { cjt188MeterBytes, parseCjt188Address } from "../backend/drivers/cjt188/address.ts"
import { buildCjt188ReadFrame } from "../backend/drivers/cjt188/framing.ts"
import { createCjt188Driver } from "../backend/drivers/cjt188/index.ts"
import { Cjt188Session } from "../backend/drivers/cjt188/session.ts"
import type { PlcError } from "../shared/errors.ts"
import type { PlcTag } from "../shared/tag.ts"
import { FakeTransport, toHex } from "./fake-transport.ts"

/** 组一帧 188 应答（校验和独立实现）。 */
function response(meterText: string, meterType: number, control: number, data: Uint8Array): Uint8Array {
  const bytes = [
    0xfe,
    0xfe,
    0x68,
    meterType,
    ...cjt188MeterBytes(meterText),
    0x68,
    control,
    data.length,
    ...data,
  ]
  let sum = 0
  for (let index = 2; index < bytes.length; index += 1) sum = (sum + (bytes[index] ?? 0)) & 0xff
  bytes.push(sum, 0x16)
  return Uint8Array.from(bytes)
}

function connection(options: { tags: PlcTag[]; device?: (frame: Uint8Array) => Uint8Array }) {
  const driver = createCjt188Driver({ protocol: "cjt188", transportKind: "serial" })
  // 8103 的应答：DI 回显 81 03 + DD 05 + 5 字节 BCD（12345 = 45 23 01 00 00）。
  const transport = new FakeTransport(
    options.device ??
      (() =>
        response(
          "00000000000001",
          0x10,
          0x81,
          Uint8Array.of(0x81, 0x03, 0x05, 0x45, 0x23, 0x01, 0x00, 0x00),
        )),
    "serial",
  )
  const conn = new PlcConnectionImpl({
    id: "cjt188-test",
    driver,
    transport,
    reconnect: false,
    tags: options.tags,
  })
  return { conn, transport, driver }
}

describe("CJ/T 188 地址解析", () => {
  test("4 位标识 + 默认表号", () => {
    const address = parseCjt188Address("8103", {})
    expect(address.options?.["di"]).toBe("8103")
    expect(address.options?.["meter"]).toBe("00000000000000")
  })

  test("s= 覆盖连接级表号", () => {
    const address = parseCjt188Address("s=1;8103", { station: 99999999999999 })
    expect(address.options?.["meter"]).toBe("00000000000001")
  })

  test("多值块（901F.1）明确拒绝，不按猜测切分", () => {
    try {
      parseCjt188Address("901F.1", {})
      throw new Error("应当抛错")
    } catch (error) {
      expect((error as PlcError).code).toBe("UNSUPPORTED_ADDRESS")
    }
  })

  test("标识位数不对时拒绝", () => {
    try {
      parseCjt188Address("810", {})
      throw new Error("应当抛错")
    } catch (error) {
      expect((error as PlcError).code).toBe("UNSUPPORTED_ADDRESS")
    }
  })
})

describe("CJ/T 188 组帧", () => {
  test("读 901F 的黄金帧（表类型 + 7 字节表号 + 无 33H 偏移）", () => {
    const frame = buildCjt188ReadFrame({
      meter: "00000000000001",
      di: "901F",
      meterType: 0x10,
      wakeupBytes: 2,
    })
    expect(toHex(frame)).toBe("fefe681001000000000000680102901f9316")
  })
})

describe("CJ/T 188 会话", () => {
  test("剥掉 DI 回显与 DD 后解 BCD：12345", async () => {
    const { conn } = connection({
      tags: [{ id: "total", address: "s=00000000000001;8103", dataType: "uint64" }],
    })
    const sample = await conn.read("total")
    expect(sample.quality).toBe("good")
    // uint64 在连接层是 BigInt（5 字节 BCD 超过 uint32），断言用它自己的类型。
    expect(sample.value).toBe(12345n)
  })

  test("表类型不参与点位：换热水表仍是同一帧格式", async () => {
    const { conn, transport } = connection({
      tags: [{ id: "total", address: "s=00000000000001;8103", dataType: "uint64" }],
    })
    await conn.read("total")
    const sent = toHex(transport.sent[0]!.frame)
    expect(sent.startsWith("fefe68")).toBe(true)
  })

  test("异常应答 C1H 转成 bad 样本", async () => {
    const { conn } = connection({
      tags: [{ id: "total", address: "s=00000000000001;8103", dataType: "uint64" }],
      device: () =>
        response("00000000000001", 0x10, 0xc1, Uint8Array.of(0x04)),
    })
    const sample = await conn.read("total")
    expect(sample.quality).toBe("bad")
    expect(String(sample.error?.message)).toContain("CJ/T 188 异常应答")
  })

  test("写操作明确报 UNSUPPORTED_OPERATION（第一期只读）", async () => {
    const transport = new FakeTransport(() => undefined, "serial")
    const session = new Cjt188Session(
      { transport, timeoutMs: 1000, log: () => {} },
      { defaultMeter: "00000000000001", meterType: 0x10, wakeupBytes: 2 },
    )
    await expect(
      session.write({
        address: parseCjt188Address("s=00000000000001;8103", {}),
        bytes: 5,
        bit: false,
        payload: new Uint8Array(5),
      }),
    ).rejects.toThrow(/尚未实现|只读/u)
    expect(transport.sent.length).toBe(0)
  })
})
