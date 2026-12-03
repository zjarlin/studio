import { describe, expect, test } from "bun:test"

import {
  PLC_DATA_TYPE_SPECS,
  PLC_NUMERIC_TYPE_NAMES,
  PLC_TEXT_TYPE_NAMES,
  isPlcNumericTypeName,
  plcDataTypeOf,
  plcDataTypeSpec,
  plcTypeBytes,
} from "../shared/types.ts"
import { convertPlc4xAddress } from "../shared/plc4x-address.ts"
import {
  PLC_DATA_FORMATS,
  PLC_DATA_FORMAT_NAMES,
  dataFormatLabelOf,
  dataFormatOfName,
  parsePlcDataFormat,
} from "../shared/byte-order.ts"

/**
 * 类型名表是**一份**：库的地址换算、业务包的点位编辑器、驱动目录都读它。
 *
 * 这组用例钉的是「别处不能再抄一张数组」这件事本身：如果谁在前端又写了一份
 * `numericTypes`，这里的断言不会替他红，但下面两条会说明库里的判据是什么，
 * 而 `iot-assembly` 的用例（`tests/typeNames.test.mjs`）钉住前端直接读库。
 */
describe("类型名表", () => {
  test("别名与规范名指向同一宽度（FLOAT32/REAL 都是 4 字节）", () => {
    expect(plcTypeBytes("FLOAT32")).toBe(4)
    expect(plcTypeBytes("REAL")).toBe(4)
    expect(plcTypeBytes("FLOAT")).toBe(4)
    expect(plcTypeBytes("INT16")).toBe(2)
    expect(plcTypeBytes("LREAL")).toBe(8)
    expect(plcTypeBytes("DOUBLE")).toBe(8)
  })

  test("大小写与首尾空格不敏感（现场点表里两种写法都有）", () => {
    expect(plcDataTypeOf(" float32 ")).toBe("float")
    expect(plcTypeBytes("real")).toBe(4)
    expect(plcDataTypeSpec(" Bool ")?.type).toBe("bool")
  })

  test("WSTRING 认识但不实现：认得出类型名，换算必须拒", () => {
    expect(plcDataTypeSpec("WSTRING")?.type).toBe("string")
    expect(plcDataTypeSpec("WSTRING")?.unsupported).toBe(true)
    expect(plcDataTypeOf("WSTRING")).toBeUndefined()
    expect(() => convertPlc4xAddress("holding-register:1:WSTRING(10)", "modbus-tcp")).toThrow(
      /UTF-16/u,
    )
  })

  test("下拉里的数值类型全部能换算，且不含别名与字符串", () => {
    for (const name of PLC_NUMERIC_TYPE_NAMES) {
      expect(isPlcNumericTypeName(name)).toBe(true)
      expect(plcDataTypeSpec(name)?.text).toBeUndefined()
      expect(plcDataTypeOf(name)).toBeDefined()
    }
    expect(PLC_NUMERIC_TYPE_NAMES).not.toContain("FLOAT32")
    expect(PLC_NUMERIC_TYPE_NAMES).not.toContain("STRING")
    expect(PLC_TEXT_TYPE_NAMES).toEqual(["STRING"])
  })

  test("表里没有重复的类型名（重复会让下拉出现两个等价项、转换算取到先出现的那个）", () => {
    const names = PLC_DATA_TYPE_SPECS.map((spec) => spec.name)
    expect(new Set(names).size).toBe(names.length)
  })

  test("字符串宽度按字符数算，数值按固定字节宽度", () => {
    expect(plcDataTypeSpec("STRING")?.bytesWidth).toBe(1)
    expect(plcDataTypeSpec("WSTRING")?.bytesWidth).toBe(2)
    expect(plcDataTypeSpec("INT")?.bytesWidth).toBe(2)
  })
})

describe("换算与类型表闭合", () => {
  test("每个数值类型名都能写进 S7 地址并被认出（带数字的写法尤其容易漏）", () => {
    const numericSpellings = ["INT16", "UINT32", "FLOAT32", "FLOAT64", "UINT64"]
    for (const name of numericSpellings) {
      expect(convertPlc4xAddress(`%DB1.DBW0:${name}`, "siemens-s7").dataType).toBe(
        plcDataTypeOf(name)!,
      )
    }
  })

  test("欧姆龙别名区配 FLOAT32：别名归一与带数字类型名同时生效", () => {
    expect(convertPlc4xAddress("DM100:FLOAT32", "omron-fins-tcp")).toEqual({
      address: "D100",
      dataType: "float",
      length: 1,
    })
  })

  test("线圈只能 BOOL 的判据来自类型表，不是字符串比对（`BOOLEAN` 也算 BOOL）", () => {
    expect(convertPlc4xAddress("coil:1:BOOLEAN", "modbus-tcp").dataType).toBe("bool")
    expect(() => convertPlc4xAddress("coil:1:INT16", "modbus-tcp")).toThrow(/只支持 BOOL/u)
  })
})

describe("字节序的两套记法", () => {
  test("平台枚举与四字母一对一，且都能被 parsePlcDataFormat 认出来", () => {
    expect(PLC_DATA_FORMAT_NAMES).toHaveLength(PLC_DATA_FORMATS.length)
    for (const item of PLC_DATA_FORMAT_NAMES) {
      expect(parsePlcDataFormat(item.name)).toBe(item.format)
      expect(dataFormatOfName(item.name)).toBe(item.format)
    }
    expect(new Set(PLC_DATA_FORMAT_NAMES.map((item) => item.format)).size).toBe(
      PLC_DATA_FORMATS.length,
    )
  })

  test("四个格式都覆盖到（少一个映射就会让那档字节序静默按默认值解释）", () => {
    expect([...PLC_DATA_FORMAT_NAMES.map((item) => item.format)].sort()).toEqual(
      [...PLC_DATA_FORMATS].sort(),
    )
  })

  test("中文标题只在库里一份，界面直接渲染", () => {
    expect(PLC_DATA_FORMAT_NAMES.map((item) => item.label)).toEqual([
      "大端",
      "小端",
      "大端字节交换",
      "小端字节交换",
    ])
  })

  test("四字母记法与 Kotlin 记法的人话标题是同一套说法", () => {
    // 连接参数下拉的取值域是四字母，点位编辑器的取值域是 Kotlin 记法；
    // 两处若各写一份中文，用户会在两张表单上看到「同一件事、两种说法」。
    for (const item of PLC_DATA_FORMAT_NAMES) {
      expect(dataFormatLabelOf(item.name)).toBe(item.label)
      expect(dataFormatLabelOf(item.format)).toBe(item.label)
    }
    // 现场口语与大小写也要认；认不出返回 undefined（调用方回落到原值）。
    expect(dataFormatLabelOf("big-endian")).toBe("大端")
    expect(dataFormatLabelOf(" cdab ")).toBe("小端字节交换")
    expect(dataFormatLabelOf("MIXED")).toBeUndefined()
  })
})
