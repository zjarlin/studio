import { describe, expect, test } from "bun:test"

import {
  convertPlc4xAddress,
  plc4xPointTag,
  supportsPlc4xPointAddress,
} from "../shared/plc4x-address.ts"
import { PLC_PROTOCOLS } from "../shared/protocols.ts"
import { BUILTIN_DRIVERS } from "../backend/drivers/index.ts"

/**
 * 平台 PLC4X 地址 → 驱动地址。
 *
 * 这组用例是从业务包搬过来的**唯一**判据：换算规则下沉到库里之后，它必须证明
 * 「搬家没有改行为」。因此每条都对着一个真实现场写法，而不是自己编的形状。
 */
describe("平台地址换算：Modbus", () => {
  test("命名区一基偏移 → 零基，并带出数据类型", () => {
    expect(convertPlc4xAddress("holding-register:419:REAL", "modbus-tcp")).toEqual({
      address: "holding:418",
      dataType: "float",
      length: 1,
    })
  })

  test("地址选项里的 unit-id 与 byte-order 落进前缀", () => {
    expect(
      convertPlc4xAddress(
        "holding-register:419:REAL{unit-id: 7, byte-order: 'LITTLE_ENDIAN'}",
        "modbus-tcp",
      ),
    ).toEqual({
      address: "s=7;format=DCBA;holding:418",
      dataType: "float",
      length: 1,
      dataFormat: "DCBA",
    })
  })

  test("寄存器取位：holding-register:101.8 → holding:100.8（bool）", () => {
    expect(convertPlc4xAddress("holding-register:101.8", "modbus-tcp")).toEqual({
      address: "holding:100.8",
      dataType: "bool",
      length: 1,
    })
  })

  test("数组上界 → 元素个数；字符串长度写在类型括号里", () => {
    expect(convertPlc4xAddress("holding-register:1[0..9]:INT", "modbus-tcp")).toMatchObject({
      address: "holding:0",
      dataType: "int16",
      length: 10,
    })
    expect(convertPlc4xAddress("holding-register:1:STRING(40)", "modbus-tcp")).toMatchObject({
      address: "holding:0",
      dataType: "string",
      length: 40,
    })
  })

  test("手册写法与数字区别名等价", () => {
    expect(convertPlc4xAddress("40001:INT", "modbus-tcp").address).toBe("holding:0")
    expect(convertPlc4xAddress("30005:UINT", "modbus-tcp").address).toBe("input:4")
  })

  test("写入方向拒绝输入区与离散输入", () => {
    expect(() => convertPlc4xAddress("input-register:1:INT", "modbus-tcp", "write")).toThrow(
      /输入寄存器不支持写入/u,
    )
    expect(() => convertPlc4xAddress("discrete-input:1", "modbus-tcp", "write")).toThrow(
      /不支持写入/u,
    )
  })

  test("语法错抛 INVALID_ADDRESS，不是 bad 样本", () => {
    try {
      convertPlc4xAddress("??", "modbus-tcp")
      throw new Error("应当抛错")
    } catch (error) {
      expect((error as { code?: string }).code).toBe("INVALID_ADDRESS")
    }
  })

  test("未知字节序报错（不静默走默认值）", () => {
    expect(() =>
      convertPlc4xAddress("holding-register:1:INT{byte-order: 'MIXED'}", "modbus-tcp"),
    ).toThrow(/未知的字节序/u)
  })
})

describe("平台地址换算：S7", () => {
  test("DB 与位区两种写法", () => {
    expect(convertPlc4xAddress("%DB1.DBW0:INT", "siemens-s7")).toEqual({
      address: "DB1.0",
      dataType: "int16",
      length: 1,
    })
    expect(convertPlc4xAddress("%M20.1:BOOL", "siemens-s7")).toEqual({
      address: "M20.1",
      dataType: "bool",
      length: 1,
    })
  })

  test("非 BOOL 带位偏移是配置错误", () => {
    expect(() => convertPlc4xAddress("%DB1.DBX0.3:INT", "siemens-s7")).toThrow(/不能带位偏移/u)
  })
})

describe("平台地址换算：三菱 / 欧姆龙 / GE", () => {
  test("三菱十六进制设备保留字母写法，站号进前缀", () => {
    expect(convertPlc4xAddress("X1F:BOOL{station: 2}", "melsec-mc-tcp")).toEqual({
      address: "station=2;X1F",
      dataType: "bool",
      length: 1,
    })
    expect(convertPlc4xAddress("D100:INT", "melsec-mc-tcp").address).toBe("D100")
  })

  test("三菱位设备只能 BOOL，字设备不能 BOOL", () => {
    expect(() => convertPlc4xAddress("M0:INT", "melsec-mc-tcp")).toThrow(/只能是BOOL/u)
    expect(() => convertPlc4xAddress("D100:BOOL", "melsec-mc-tcp")).toThrow(/只能是非 BOOL/u)
  })

  test("欧姆龙别名归一，BOOL 必须带位号", () => {
    expect(convertPlc4xAddress("DM100:FLOAT32", "omron-fins-tcp")).toEqual({
      address: "D100",
      dataType: "float",
      length: 1,
    })
    expect(convertPlc4xAddress("D100.3:BOOL", "omron-fins-tcp").address).toBe("D100.3")
    expect(() => convertPlc4xAddress("D100:BOOL", "omron-fins-tcp")).toThrow(/必须写到位号/u)
  })

  test("GE 编号 1 起，字区拒绝 BOOL", () => {
    expect(convertPlc4xAddress("R1:INT", "ge-srtp")).toEqual({
      address: "R1",
      dataType: "int16",
      length: 1,
    })
    expect(() => convertPlc4xAddress("R1:BOOL", "ge-srtp")).toThrow(/只能按字访问/u)
  })
})

describe("协议清单与注册表闭合", () => {
  test("PLC_PROTOCOLS 与 BUILTIN_DRIVERS 一条不多一条不少", () => {
    const registered = BUILTIN_DRIVERS.map((driver) => driver.protocol).sort()
    expect([...PLC_PROTOCOLS].sort() as string[]).toEqual(registered)
  })

  test("清单里的每个协议都有地址换算（不会出现「选得到、转不了」）", () => {
    for (const protocol of PLC_PROTOCOLS) {
      expect(supportsPlc4xPointAddress(protocol)).toBe(true)
    }
  })

  test("清单外的协议明确拒绝（不猜一个默认换算）", () => {
    expect(() => convertPlc4xAddress("holding:0", "modbus-strict")).toThrow(/尚未实现/u)
  })
})

describe("plc4xPointTag", () => {
  test("身份由调用方带方向，读写两套 tag 不同名", () => {
    const read = plc4xPointTag({ id: "read:flow", address: "holding-register:1:INT", protocol: "modbus-tcp" })
    const write = plc4xPointTag({
      id: "write:flow",
      address: "holding-register:2:INT",
      protocol: "modbus-tcp",
      direction: "write",
    })
    expect(read.id).toBe("read:flow")
    expect(write.id).toBe("write:flow")
    expect(read.access).toBe("readwrite")
    expect(read.metadata).toEqual({ platformAddress: "holding-register:1:INT" })
  })

  test("缺地址给出可读报错（不是空地址发到现场）", () => {
    expect(() =>
      plc4xPointTag({ id: "read:flow", address: "  ", protocol: "modbus-tcp" }),
    ).toThrow(/没有可用的读取地址/u)
  })
})
