import { describe, expect, test } from "bun:test"

import { PlcConnectionImpl } from "../backend/connection.ts"
import {
  dlt645MeterBytes,
  parseDlt645Address,
} from "../backend/drivers/dlt645/address.ts"
import { buildDlt645ReadFrame } from "../backend/drivers/dlt645/framing.ts"
import { createDlt645Driver } from "../backend/drivers/dlt645/index.ts"
import { Dlt645Session } from "../backend/drivers/dlt645/session.ts"
import type { PlcError } from "../shared/errors.ts"
import type { PlcTag } from "../shared/tag.ts"
import { FakeTransport, hex, toHex } from "./fake-transport.ts"

/** 组一帧 645 应答（校验和用独立实现算，避免「用被测代码验证被测代码」）。 */
function response(meterText: string, control: number, data: Uint8Array): Uint8Array {
  const bytes = [
    0xfe,
    0xfe,
    0xfe,
    0xfe,
    0x68,
    ...dlt645MeterBytes(meterText),
    0x68,
    control,
    data.length,
    ...data,
  ]
  let sum = 0
  for (let index = 4; index < bytes.length; index += 1) sum = (sum + (bytes[index] ?? 0)) & 0xff
  bytes.push(sum, 0x16)
  return Uint8Array.from(bytes)
}

function connection(options: { tags: PlcTag[]; device?: (frame: Uint8Array) => Uint8Array }) {
  const driver = createDlt645Driver({ protocol: "dlt645", transportKind: "serial" })
  const transport = new FakeTransport(
    options.device ?? (() => response("000000000001", 0x91, hex("78563433"))),
    "serial",
  )
  const conn = new PlcConnectionImpl({
    id: "dlt645-test",
    driver,
    transport,
    reconnect: false,
    tags: options.tags,
  })
  return { conn, transport, driver }
}

describe("DL/T 645 地址解析", () => {
  test("8 位数据标识 + 默认表号", () => {
    const address = parseDlt645Address("02010100", {})
    expect(address.protocol).toBe("dlt645")
    expect(address.options?.["di"]).toBe("02010100")
    // 没配表号时用通配地址：先读地址、再落库的场景也要能跑。
    expect(address.options?.["meter"]).toBe("999999999999")
  })

  test("点位地址里的 s= 覆盖连接级表号", () => {
    const address = parseDlt645Address("s=1;02010100", { station: 123456789012 })
    expect(address.options?.["meter"]).toBe("000000000001")
  })

  test("2 字节标识（1997 版）明确拒绝，不按 2007 版补零", () => {
    try {
      parseDlt645Address("0201", {})
      throw new Error("应当抛错")
    } catch (error) {
      expect((error as PlcError).code).toBe("UNSUPPORTED_ADDRESS")
    }
  })

  test("表号非法时给 INVALID_ADDRESS", () => {
    try {
      parseDlt645Address("s=ABC;02010100", {})
      throw new Error("应当抛错")
    } catch (error) {
      expect((error as PlcError).code).toBe("INVALID_ADDRESS")
    }
  })
})

describe("DL/T 645 组帧", () => {
  test("读正向有功总电能的黄金帧（含 FE 前导、+33H、校验和）", () => {
    const frame = buildDlt645ReadFrame({
      meter: "000000000001",
      di: "00010000",
      wakeupBytes: 4,
    })
    expect(toHex(frame)).toBe("fefefefe6801000000000068110433333433b316")
  })

  test("数据域逐字节 +33H：DI 00010000 → 33 33 34 33", () => {
    const frame = buildDlt645ReadFrame({ meter: "000000000001", di: "00010000", wakeupBytes: 0 })
    expect(toHex(frame).slice(0, 4)).toBe("6801")
    expect(toHex(frame)).toContain("110433333433")
  })
})

describe("DL/T 645 会话", () => {
  test("读回 BCD 电能：45 23 01 00 → 12345（小数位交给点位 scale）", async () => {
    const { conn } = connection({
      tags: [{ id: "energy", address: "s=000000000001;00010000", dataType: "uint32" }],
    })
    const sample = await conn.read("energy")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(12345)
  })

  test("异常应答 D1H 转成 bad 样本，并带上错误含义", async () => {
    const { conn } = connection({
      tags: [{ id: "energy", address: "s=000000000001;00010000", dataType: "uint32" }],
      device: () => response("000000000001", 0xd1, hex("02")),
    })
    const sample = await conn.read("energy")
    expect(sample.quality).toBe("bad")
    expect(String(sample.error?.message)).toContain("无请求数据")
  })

  test("校验和错误不猜值，直接 bad", async () => {
    const frame = response("000000000001", 0x91, hex("78563433"))
    frame[frame.length - 2] = 0x00
    const { conn } = connection({
      tags: [{ id: "energy", address: "s=000000000001;00010000", dataType: "uint32" }],
      device: () => frame,
    })
    const sample = await conn.read("energy")
    expect(sample.quality).toBe("bad")
    expect(String(sample.error?.message)).toContain("校验和")
  })

  test("批量读同一 DI 只发一帧", async () => {
    const { conn, transport } = connection({
      tags: [
        { id: "a", address: "s=000000000001;00010000", dataType: "uint32" },
        { id: "b", address: "s=000000000001;00010000", dataType: "uint32" },
      ],
    })
    const samples = await conn.readMany(["a", "b"])
    expect(samples.map((sample) => sample.value)).toEqual([12345, 12345])
    expect(transport.sent.length).toBe(1)
  })

  test("写数据缺二级密码时明确拒绝，不发帧", async () => {
    const transport = new FakeTransport(() => response("000000000001", 0x94, new Uint8Array(0)), "serial")
    const session = new Dlt645Session(
      { transport, timeoutMs: 1000, log: () => {} },
      {
        defaultMeter: "000000000001",
        wakeupBytes: 4,
        operatorCode: "00000000",
        passwordLevel: 0x02,
      },
    )
    const address = parseDlt645Address("s=000000000001;00010000", {})
    await expect(
      session.write({
        address,
        bytes: 4,
        bit: false,
        payload: hex("00003039"),
      }),
    ).rejects.toThrow(/二级密码/u)
    expect(transport.sent.length).toBe(0)
  })

  test("写数据带密码时按 14H 组帧", async () => {
    const transport = new FakeTransport(() => response("000000000001", 0x94, new Uint8Array(0)), "serial")
    await transport.open()
    const session = new Dlt645Session(
      { transport, timeoutMs: 1000, log: () => {} },
      {
        defaultMeter: "000000000001",
        wakeupBytes: 0,
        operatorCode: "00000000",
        passwordLevel: 0x02,
        password: "123456",
      },
    )
    await session.write({
      address: parseDlt645Address("s=000000000001;00010000", {}),
      bytes: 4,
      bit: false,
      payload: hex("00003039"),
    })
    const sent = toHex(transport.sent[0]!.frame)
    // 68 表号 68 14 10 | DI(+33H) 密码(4B) 操作者(4B) 数值(+33H) CS 16
    expect(sent).toContain("681410")
    expect(sent).toContain("33333433")
    // 数值 12345 → BCD 45 23 01 00 → +33H 78 56 34 33
    expect(sent).toContain("78563433")
  })
})
