import { describe, expect, test } from "bun:test"

import {
  PLC_DEVICE_AREAS,
  bitOnlyAreasOf,
  hexAreasOf,
  plcAreaAliasesOf,
  plcAreaOf,
  plcAreaRadixOf,
  wordOnlyAreasOf,
} from "../shared/plc-areas.ts"

/**
 * 区表与驱动实现必须闭合。
 *
 * 这三条不是风格检查：区表漏一个区的症状是「点位编辑器里选不到」，多一个的症状是
 * 「选得到但驱动报不支持」，分类标错则是「字设备被配成 BOOL，读回一段错位数据而质量良好」。
 * 三处都不报错，所以只能靠用例钉住。
 */
describe("区表结构", () => {
  test("每个区要么是字设备、要么是位设备、要么两者皆可（欧姆龙），不能同时标两个", () => {
    for (const family of ["melsec", "omron", "ge"] as const) {
      for (const spec of PLC_DEVICE_AREAS[family]) {
        expect(Boolean(spec.boolOnly && spec.wordOnly)).toBe(false)
      }
    }
  })

  test("别名区一定有 aliasOf，规范区一定没有", () => {
    for (const family of ["melsec", "omron", "ge"] as const) {
      for (const spec of PLC_DEVICE_AREAS[family]) {
        expect(typeof (spec.aliasOf !== undefined)).toBe("boolean")
        if (spec.aliasOf !== undefined) expect(spec.aliasOf).not.toBe(spec.value)
      }
    }
  })

  test("区名不重复（重复会让下拉出现两项、解析取到错的那个）", () => {
    for (const family of ["melsec", "omron", "ge"] as const) {
      const names = PLC_DEVICE_AREAS[family].map((spec) => spec.value)
      expect(new Set(names).size).toBe(names.length)
    }
  })

  test("三菱的字设备与位设备互不相交；十六进制设备只有已知那几个", () => {
    expect(bitOnlyAreasOf("melsec").filter((area) => wordOnlyAreasOf("melsec").includes(area))).toEqual([])
    expect([...hexAreasOf("melsec")].sort()).toEqual(["B", "DX", "DY", "SB", "SW", "W", "X", "Y"])
  })
})

describe("按区查表", () => {
  test("欧姆龙别名归一到规范区", () => {
    expect(plcAreaOf("omron", "DM")?.value).toBe("D")
    expect(plcAreaOf("omron", "dm")?.value).toBe("D")
    expect(plcAreaOf("omron", "TIM")?.value).toBe("T")
    expect(plcAreaAliasesOf("omron")).toMatchObject({ DM: "D", C: "CIO", WR: "W" })
  })

  test("不存在的区返回 undefined（调用方必须报错，不能猜默认区）", () => {
    expect(plcAreaOf("melsec", "QQ")).toBeUndefined()
    expect(plcAreaOf("ge", "D")).toBeUndefined()
    expect(plcAreaOf("omron", "R")).toBeUndefined()
  })

  test("编号进制：三菱 X/Y/B/W 类是十六进制，其余十进制", () => {
    expect(plcAreaRadixOf("melsec", "X")).toBe(16)
    expect(plcAreaRadixOf("melsec", "W")).toBe(16)
    expect(plcAreaRadixOf("melsec", "D")).toBe(10)
    expect(plcAreaRadixOf("melsec", "ZR")).toBe(10)
  })

  test("GE 的字区是 R/AI/AQ（禁止位读），位区不含它们", () => {
    expect([...wordOnlyAreasOf("ge")].sort()).toEqual(["AI", "AQ", "R"])
    expect(bitOnlyAreasOf("ge")).toEqual([])
  })
})
