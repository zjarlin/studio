import { describe, expect, test } from "bun:test"

import { PLC_DEVICE_AREAS, bitOnlyAreasOf, hexAreasOf, wordOnlyAreasOf } from "../shared/plc-areas.ts"
import { BUILTIN_DRIVERS } from "../backend/drivers/index.ts"
import { isGeBitArea } from "../backend/drivers/ge.ts"

/**
 * 区表（`shared/plc-areas.ts`）与**驱动实现**必须闭合。
 *
 * 驱动的 `parseAddress()` 里有一份设备码表（三菱的 3E 设备码、欧姆龙的 FINS 命令码、
 * GE 的 SRTP 数据码），那些码是协议事实、只能留在驱动里。但**分类**（位设备/字设备、
 * 十进制/十六进制、别名归一）必须来自区表 —— 否则「下拉里选得到、驱动按另一套解析」
 * 这类漂移只会在现场表现为读错区，没有任何报错。
 *
 * 因此这里不比对内部表，而是**按行为比对**：给每个区喂一个该区典型地址，
 * 看驱动是否按区表声明的进制/位宽接受它。
 */
function driverOf(protocol: string) {
  const driver = BUILTIN_DRIVERS.find((item) => item.protocol === protocol)
  if (driver === undefined) throw new Error(`没有驱动：${protocol}`)
  return driver
}

describe("三菱：区表的进制与驱动的解析器一致", () => {
  const driver = driverOf("melsec-mc-tcp")

  test("十六进制设备按 16 进制解析（X1F = 31，不是 1）", () => {
    for (const area of hexAreasOf("melsec")) {
      expect(driver.parseAddress(`${area}1F`, {}).offset).toBe(31)
    }
  })

  test("十进制设备拒绝十六进制数字（D1F 不能截成 D1）", () => {
    for (const spec of PLC_DEVICE_AREAS.melsec) {
      if (spec.hex === true || spec.aliasOf !== undefined) continue
      expect(() => driver.parseAddress(`${spec.value}1F`, {})).toThrow(/编号只能包含 0-9/u)
    }
  })

  test("位设备与字设备的位宽判据来自区表", () => {
    for (const area of bitOnlyAreasOf("melsec")) {
      const address = driver.parseAddress(`${area}0`, {})
      expect(driver.addressUnit?.(address, true)).toBe("bit")
    }
    for (const area of wordOnlyAreasOf("melsec")) {
      const address = driver.parseAddress(`${area}0`, {})
      expect(driver.addressUnit?.(address, false)).toBe("word")
    }
  })
})

describe("欧姆龙：别名归一到同一组 FINS 命令码", () => {
  const driver = driverOf("omron-fins-tcp")

  test("别名与规范区解析出同一组 wordCode / bitCode", () => {
    for (const spec of PLC_DEVICE_AREAS.omron) {
      if (spec.aliasOf === undefined) continue
      const alias = driver.parseAddress(`${spec.value}10`, {})
      const canonical = driver.parseAddress(`${spec.aliasOf}10`, {})
      expect(alias.area).toBe(canonical.area)
      expect(alias.options?.wordCode).toBe(canonical.options?.wordCode)
      expect(alias.options?.bitCode).toBe(canonical.options?.bitCode)
    }
  })
})

describe("GE：字区不接受位读", () => {
  test("区表里的每个字区都不是位区（`isGeBitArea` 是会话拒绝位读的唯一判据）", () => {
    for (const area of wordOnlyAreasOf("ge")) {
      expect(isGeBitArea(area)).toBe(false)
    }
  })

  test("区表里的非字区都允许位访问（否则会「下拉里选得到、位读却被拒」）", () => {
    for (const spec of PLC_DEVICE_AREAS.ge) {
      if (spec.wordOnly === true) continue
      expect(isGeBitArea(spec.value)).toBe(true)
    }
  })
})
