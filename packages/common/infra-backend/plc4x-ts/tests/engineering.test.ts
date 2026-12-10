import { describe, expect, test } from "bun:test"

import {
  IDENTITY_ENGINEERING,
  applyEngineering,
  engineeringOf,
  isIdentityEngineering,
  removeEngineering,
} from "../shared/engineering.ts"
import { readingOfSample, readingWithEngineering } from "../shared/reading.ts"
import { createSample, badSample } from "../shared/quality.ts"
import { PlcError } from "../shared/errors.ts"
import { jsonTokenText, parseJsonPreservingUnsafeIntegers, rawJsonNumber } from "@zjarlin/json-kit/shared"

describe("工程换算 engineeringOf", () => {
  test("缺省恒等；显式 0 不是缺省（scale=0 是配置错误，会在写侧被拦）", () => {
    expect(engineeringOf({})).toEqual(IDENTITY_ENGINEERING)
    expect(engineeringOf({ quadratic: null, scale: undefined, offset: null })).toEqual(
      IDENTITY_ENGINEERING,
    )
    expect(engineeringOf({ scale: 0 }).scale).toBe(0)
  })

  test("非有限系数按缺省处理（NaN 的 scale 不能让整条点位变成常数 offset）", () => {
    expect(engineeringOf({ scale: Number.NaN, offset: Number.POSITIVE_INFINITY })).toEqual(
      IDENTITY_ENGINEERING,
    )
  })

  test("isIdentityEngineering 只在三项都是恒等时为真", () => {
    expect(isIdentityEngineering({ quadratic: 0, scale: 1, offset: 0 })).toBe(true)
    expect(isIdentityEngineering({ quadratic: 0, scale: 1, offset: 1 })).toBe(false)
  })
})

describe("applyEngineering", () => {
  test("q·raw² + scale·raw + offset", () => {
    expect(applyEngineering(10, { quadratic: 2, scale: 3, offset: 4 })).toBe(234)
    expect(applyEngineering(100, { scale: 0.1, offset: 5 })).toBeCloseTo(15, 6)
  })

  test("恒等时不产生浮点误差（直接返回原值）", () => {
    const raw = 0.1 + 0.2
    expect(applyEngineering(raw, {})).toBe(raw)
  })

  test("非数值原样返回：换算对布尔/字符串没有定义，编一个 0 会冒充合法读数", () => {
    expect(applyEngineering(true, { scale: 2 })).toBe(true)
    expect(applyEngineering("abc", { scale: 2 })).toBe("abc")
    expect(applyEngineering(null, { scale: 2 })).toBe(null)
  })

  test("结果溢出时退回原值，不给 Infinity", () => {
    expect(applyEngineering(1e308, { scale: 1e10 })).toBe(1e308)
  })

  test("19 位整数在恒等换算中保持原文", () => {
    const raw = parseJsonPreservingUnsafeIntegers("9007199254740993")
    expect(applyEngineering(raw, {})).toBe(raw)
    expect(jsonTokenText(applyEngineering(raw, {}))).toBe("9007199254740993")
  })

  test("19 位整数按有理数换算，结果原文精确", () => {
    const raw = parseJsonPreservingUnsafeIntegers("9007199254740993")
    const engineered = applyEngineering(raw, { scale: 2, offset: 1 })
    expect(jsonTokenText(engineered)).toBe("18014398509481987")
    expect(JSON.stringify(engineered)).toBe("18014398509481987")
  })

  test("9007199254740992 与 9007199254740993 换算后仍是两个不同的值", () => {
    const lower = applyEngineering(parseJsonPreservingUnsafeIntegers("9007199254740992"), {
      scale: 2,
      offset: 1,
    })
    const upper = applyEngineering(parseJsonPreservingUnsafeIntegers("9007199254740993"), {
      scale: 2,
      offset: 1,
    })
    expect(JSON.stringify(lower)).toBe("18014398509481985")
    expect(JSON.stringify(upper)).toBe("18014398509481987")
    expect(jsonTokenText(lower)).not.toBe(jsonTokenText(upper))
  })

  test("PLC bigint 与配置了倍率/偏移的点位同样参与工程换算", () => {
    expect(applyEngineering(42n, { scale: 2, offset: 1 })).toBe(85)
    const engineered = applyEngineering(9007199254740993n, { scale: 2, offset: 1 })
    expect(jsonTokenText(engineered)).toBe("18014398509481987")
  })
})

describe("removeEngineering", () => {
  test("线性逆运算", () => {
    expect(removeEngineering(15, { scale: 0.1, offset: 5 })).toBeCloseTo(100, 6)
    expect(removeEngineering(7, {})).toBe(7)
  })

  test("bigint 与保真数字标记走精确逆换算", () => {
    expect(removeEngineering(15n, { scale: 0.1, offset: 5 })).toBe(100)
    expect(removeEngineering(9007199254740993n, { scale: 1, offset: 0 })).toBe(9007199254740993n)
    expect(removeEngineering(rawJsonNumber("18014398509481987"), { scale: 2, offset: 1 }))
      .toBe(9007199254740993n)
  })

  test("二次项不可逆：拒绝写入而不是猜一支", () => {
    expect(() => removeEngineering(1, { quadratic: 2 })).toThrow(PlcError)
    try {
      removeEngineering(1, { quadratic: 2 })
    } catch (error) {
      expect((error as PlcError).code).toBe("INVALID_VALUE")
    }
  })

  test("倍率为 0 拒绝（除以 0 会发出一条静默的错误报文）", () => {
    expect(() => removeEngineering(1, { scale: 0 })).toThrow(/倍率不能为零/u)
  })

  test("写入值必须是有限数值", () => {
    expect(() => removeEngineering("12", {})).toThrow(/必须是有限数值/u)
    expect(() => removeEngineering(Number.NaN, {})).toThrow(/必须是有限数值/u)
  })
})

describe("readingOfSample", () => {
  test("good 样本 → OK，并做工程换算", () => {
    const sample = createSample({
      tagId: "t",
      address: "holding:0",
      dataType: "int16",
      value: 100,
    })
    expect(readingOfSample(sample, { scale: 0.1, offset: 5 })).toEqual({
      value: 15,
      rawValue: 100,
      quality: "OK",
    })
  })

  test("bad 样本 → 值恒为 null，质量用错误码；rawValue 保留设备原值", () => {
    const sample = badSample({
      tagId: "t",
      address: "holding:0",
      dataType: "int16",
      error: { code: "TIMEOUT", message: "设备无应答" },
    })
    expect(readingOfSample(sample, { scale: 0.1 })).toEqual({
      value: null,
      rawValue: null,
      quality: "TIMEOUT",
      error: "设备无应答",
    })
  })

  test("bad 且没有错误码 → BAD（不是 OK，也不是空串）", () => {
    const sample = badSample({
      address: "holding:0",
      dataType: "int16",
      error: { code: "DEVICE_ERROR", message: "异常码 2" },
    })
    expect(readingOfSample(sample).quality).toBe("DEVICE_ERROR")
  })

  test("设备时间只在能给而且解析得开时出现", () => {
    const withTime = createSample({
      address: "holding:0",
      dataType: "int16",
      value: 1,
      sourceTimestamp: "2026-12-02T08:00:00.000Z",
    })
    expect(readingOfSample(withTime).sourceTimeMillis).toBe(Date.parse("2026-12-02T08:00:00.000Z"))
    const broken = createSample({
      address: "holding:0",
      dataType: "int16",
      value: 1,
      sourceTimestamp: "not-a-date",
    })
    expect(readingOfSample(broken).sourceTimeMillis).toBeUndefined()
  })
})

describe("readingWithEngineering", () => {
  test("质量 OK 才做工程换算，失败读数不会被当成成功值写进历史", () => {
    // 订阅型协议（MQTT / OPC UA）交上来的就是 `PlcReading` 形状；这条门控早先在
    // 业务侧被写过三遍，漏判一次就会把「TIMEOUT + 上一次的值」当成功落库。
    expect(
      readingWithEngineering(
        { value: 100, rawValue: 100, quality: "OK" },
        { scale: 0.1, offset: 5 },
      ),
    ).toEqual({ value: 15, rawValue: 100, quality: "OK" })
    expect(
      readingWithEngineering(
        { value: 100, rawValue: 100, quality: "TIMEOUT", error: "设备无应答" },
        { scale: 0.1, offset: 5 },
      ),
    ).toEqual({ value: null, rawValue: 100, quality: "TIMEOUT", error: "设备无应答" })
  })

  test("设备时间与错误原样透传，缺省时不产生空键", () => {
    const withTime = readingWithEngineering({
      value: 1,
      rawValue: 1,
      quality: "OK",
      sourceTimeMillis: 1_700_000_000_000,
    })
    expect(withTime.sourceTimeMillis).toBe(1_700_000_000_000)
    expect(Object.keys(readingWithEngineering({ value: 1, rawValue: 1, quality: "OK" }))).toEqual([
      "value",
      "rawValue",
      "quality",
    ])
  })

  test("非数值读数原样返回（换算对布尔/字符串没有定义）", () => {
    expect(readingWithEngineering({ value: "abc", rawValue: "abc", quality: "OK" }, { scale: 2 }))
      .toMatchObject({ value: "abc" })
  })
})
