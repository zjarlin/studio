import { describe, expect, test } from "bun:test"

import {
  MODBUS_AREA_NAMES,
  MODBUS_AREA_SPECS,
  MODBUS_DIALECTS,
  MODBUS_REFERENCE_MAX_OFFSET,
  isModbusBitArea,
  isModbusWritableArea,
  modbusAreaNameOf,
  modbusAreaSpecOf,
  modbusOffsetOf,
  modbusReferenceOf,
} from "../shared/modbus.ts"
import { S7_ADDRESS_LIMITS, S7_AREA_SPECS, s7AreaSpecOf } from "../shared/plc-point-areas.ts"
import { parseModbusAddress, readCodeFor } from "../backend/drivers/modbus/address.ts"
import { parseSiemensAddress } from "../backend/drivers/siemens.ts"

/**
 * Modbus 存储区 / S7 点位区是**协议词汇**：界面的下拉、驱动的地址解析、
 * 平台地址换算三处必须认同一份。
 *
 * 这一组用例钉的是「驱动解析与区表同源」：早先驱动里写死 `40001`/`30001`/`10001`，
 * 界面里也各写一份，差一位的症状是「配了 40001，读的却是 40002」，而质量还是 good。
 */
describe("Modbus 存储区表", () => {
  test("四个区、顺序从位到字，标签带功能码（现场核对点表的第一判据）", () => {
    expect(MODBUS_AREA_NAMES).toEqual([
      "coil",
      "discrete-input",
      "holding-register",
      "input-register",
    ])
    for (const spec of MODBUS_AREA_SPECS) {
      expect(spec.label).toMatch(/（\d+.*）/u)
    }
  })

  test("位区只有线圈与离散输入；可写区只有线圈与保持寄存器", () => {
    expect(MODBUS_AREA_SPECS.filter((spec) => spec.bit === true).map((spec) => spec.value)).toEqual([
      "coil",
      "discrete-input",
    ])
    expect(
      MODBUS_AREA_SPECS.filter((spec) => spec.writable === true).map((spec) => spec.value),
    ).toEqual(["coil", "holding-register"])
    expect(isModbusBitArea("input-register")).toBe(false)
    expect(isModbusWritableArea("input-register")).toBe(false)
  })

  test("区名归一收三种写法：规范名 / 驱动短名 / 手册数字段", () => {
    expect(modbusAreaNameOf("holding-register")).toBe("holding-register")
    expect(modbusAreaNameOf("holding")).toBe("holding-register")
    expect(modbusAreaNameOf("4")).toBe("holding-register")
    expect(modbusAreaNameOf("0")).toBe("coil")
    expect(modbusAreaNameOf("discrete")).toBe("discrete-input")
    expect(modbusAreaNameOf("5")).toBeUndefined()
  })

  test("未知区返回 undefined（调用方必须报错，不能猜一个默认区）", () => {
    expect(modbusAreaSpecOf("holding-register")).toBeDefined()
    expect(modbusAreaSpecOf("holding")).toBeUndefined()
    expect(modbusAreaNameOf("input")).toBe("input-register")
  })
})

describe("Modbus 显示口径（PDU 偏移 / 寄存器编号 / 传统引用号）", () => {
  test("三档口径互相换算：0 → 1 → 40001", () => {
    expect(modbusReferenceOf(0, "holding-register", "pdu0")).toBe(0)
    expect(modbusReferenceOf(0, "holding-register", "pdu1")).toBe(1)
    expect(modbusReferenceOf(0, "holding-register", "modicon")).toBe(40001)
    expect(modbusOffsetOf(40001, "holding-register", "modicon")).toBe(0)
  })

  test("四个区的传统引用号起点", () => {
    expect(modbusReferenceOf(0, "coil", "modicon")).toBe(1)
    expect(modbusReferenceOf(0, "discrete-input", "modicon")).toBe(10001)
    expect(modbusReferenceOf(0, "input-register", "modicon")).toBe(30001)
  })

  test("传统引用号越界报错（不截断：界面上显示的数存回去会读错区）", () => {
    expect(() => modbusReferenceOf(MODBUS_REFERENCE_MAX_OFFSET + 1, "holding-register", "modicon")).toThrow(
      /传统引用号/u,
    )
  })

  test("未知区的传统引用号报错（不是静默按 holding 算）", () => {
    expect(() => modbusReferenceOf(0, "holding", "modicon")).toThrow(/未知的 Modbus 存储区/u)
  })

  test("驱动的手册写法与区表同源：40001 → 保持寄存器 0 号", () => {
    // modicon 是**手册引用号**（`40001` 起），只有它能写进裸数字地址；
    // pdu0 / pdu1 是「区内偏移/编号」，写进裸数字会被当成设备地址而不是区段。
    const reference = modbusReferenceOf(0, "holding-register", "modicon")
    expect(reference).toBe(40001)
    const address = parseModbusAddress(String(reference), {})
    expect(address.area).toBe("holding")
    expect(address.offset).toBe(0)
    expect(MODBUS_DIALECTS).toEqual(["pdu0", "pdu1", "modicon"])
  })

  test("10001/30001 分别落在离散输入与输入寄存器", () => {
    expect(parseModbusAddress("10001", {}).area).toBe("discrete")
    expect(parseModbusAddress("30001", {}).area).toBe("input")
    expect(parseModbusAddress("40001", {}).area).toBe("holding")
  })

  test("区 → 读功能码与区表一致（线圈 1 / 离散 2 / 保持 3 / 输入 4）", () => {
    expect(readCodeFor("coil")).toBe(1)
    expect(readCodeFor("discrete")).toBe(2)
    expect(readCodeFor("holding")).toBe(3)
    expect(readCodeFor("input")).toBe(4)
  })
})

describe("S7 点位区表", () => {
  test("四个区，只有 DB 需要块号", () => {
    expect(S7_AREA_SPECS.map((spec) => spec.value)).toEqual(["DB", "M", "I", "Q"])
    expect(S7_AREA_SPECS.filter((spec) => spec.block === true).map((spec) => spec.value)).toEqual([
      "DB",
    ])
    expect(s7AreaSpecOf("db")?.block).toBe(true)
    expect(s7AreaSpecOf("V")).toBeUndefined()
  })

  test("上界与驱动的解析判据一致：偏移 3 字节、块号到 64000、位号 0..7", () => {
    // 驱动认识裸 `M2097151`（`%` 是可选的平台前缀，驱动只吃剥掉前缀的地址）。
    const atMax = parseSiemensAddress(`M${S7_ADDRESS_LIMITS.maxOffset}`)
    expect(atMax.offset).toBe(S7_ADDRESS_LIMITS.maxOffset)
    expect(() => parseSiemensAddress(`M${S7_ADDRESS_LIMITS.maxOffset + 1}`)).toThrow(/偏移/u)
    expect(() => parseSiemensAddress("DB1.DBX0.8")).toThrow(/0\.\.7/u)
    // DB 块号上界只由库给出；这里钉住「库的常量确实是驱动会接受的最大值」。
    expect(parseSiemensAddress(`DB${S7_ADDRESS_LIMITS.maxBlock}.0`).db).toBe(
      S7_ADDRESS_LIMITS.maxBlock,
    )
  })
})
