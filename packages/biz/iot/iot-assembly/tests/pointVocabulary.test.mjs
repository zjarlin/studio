import assert from 'node:assert/strict'
import test from 'node:test'
import {
  byteOrderLabel,
  byteOrders,
  defaultAddress,
  modbusAreas,
  numericTypes,
  parseProtocolAddress,
  plcBitAreas,
  plcDeviceAreas,
  plcWordOnlyAreas,
  renderProtocolAddress,
  s7Areas,
  displayModbusOffset,
  parseModbusOffset
} from '../frontend/views/iot/assembly/modbus/protocolAddress.ts'
import {
  PLC_DEVICE_AREAS,
  PLC_DATA_FORMAT_NAMES,
  PLC_NUMERIC_TYPE_NAMES,
  S7_AREA_SPECS,
  MODBUS_AREA_SPECS,
  bitOnlyAreasOf,
  wordOnlyAreasOf
} from '@zjarlin/plc4x-ts/shared'

/**
 * 点位编辑器的**协议词汇**必须直接是库的那几份，不能在业务包里再抄一遍。
 *
 * 这组用例是「下沉」这件事的判据：只要有人把 `numericTypes` / 区表改回本地数组，
 * 下面的 `deepEqual` 立刻红。漂移的症状本来是静默的 —— 下拉里选得到、保存后被
 * 后端拒，或者字设备被配成 BOOL 读回一段错位数据。
 */

test('类型下拉就是库的类型表（同一份顺序、内容）', () => {
  assert.deepEqual([...numericTypes], [...PLC_NUMERIC_TYPE_NAMES])
})

test('存储区下拉就是库的区表（标签、可写、位区都带着）', () => {
  assert.deepEqual(
    modbusAreas.map((area) => area.value),
    MODBUS_AREA_SPECS.map((area) => area.value)
  )
  assert.deepEqual(
    modbusAreas.map((area) => area.label),
    MODBUS_AREA_SPECS.map((area) => area.label)
  )
})

test('S7 区下拉就是库的区表', () => {
  assert.deepEqual(
    s7Areas.map((area) => area.value),
    S7_AREA_SPECS.map((area) => area.value)
  )
})

test('三族设备区 / 位设备 / 字设备都是库表派生（不是本地数组）', () => {
  for (const family of ['melsec', 'omron', 'ge']) {
    assert.deepEqual(
      plcDeviceAreas[family].map((area) => area.value),
      PLC_DEVICE_AREAS[family].map((area) => area.value),
      family
    )
    assert.deepEqual([...plcBitAreas[family]], [...bitOnlyAreasOf(family)], family)
    assert.deepEqual([...plcWordOnlyAreas[family]], [...wordOnlyAreasOf(family)], family)
  }
})

test('结构化解析认带数字的类型名（FLOAT32 曾是「无法识别」）', () => {
  const parsed = parseProtocolAddress('omron-fins-tcp', 'plc4x:omron-fins-tcp', 'DM100:FLOAT32')
  assert.equal(parsed?.kind, 'plc-device')
  assert.equal(parsed.area, 'D')
  assert.equal(parsed.dataType, 'FLOAT32')
  // 再渲染回去必须是驱动认识的规范区名 D。
  assert.match(
    renderProtocolAddress(parsed, 'plc4x:omron-fins-tcp'),
    /^D100:FLOAT32$/u
  )
})

test('传统引用号口径与库同一份：0 → 40001 → 0', () => {
  assert.equal(displayModbusOffset(0, 'holding-register', 'modicon'), 40001)
  assert.equal(parseModbusOffset(40001, 'holding-register', 'modicon'), 0)
  assert.equal(displayModbusOffset(9, 'input-register', 'modicon'), 30010)
})

test('默认地址跟着协议走，欧姆龙用别名 DM（下拉里能选得到）', () => {
  const omron = defaultAddress('omron-fins-tcp')
  assert.equal(omron?.kind, 'plc-device')
  assert.ok(plcDeviceAreas.omron.some((area) => area.value === omron.area))
  const ge = defaultAddress('ge-srtp')
  assert.equal(ge?.kind, 'plc-device')
  assert.equal(ge.offset, 1)
})

test('设备地址里的类型名也认带数字的写法，别名区一起归一', () => {
  // 早先这里只认 `[A-Z_]+`：`DM100:FLOAT32` 整条解析失败，界面退回原始地址输入。
  for (const [text, expected] of [
    ['DM100:FLOAT32', 'float'],
    ['HR10:UINT32', 'uint'],
    ['D1.3:BOOL', 'bool']
  ]) {
    const parsed = parseProtocolAddress('omron-fins-tcp', 'plc4x:omron-fins-tcp', text)
    assert.equal(parsed?.kind, 'plc-device', text)
    assert.equal(parsed.dataType, expected === 'uint' ? 'UINT32' : expected === 'float' ? 'FLOAT32' : 'BOOL', text)
  }
  // 三族共用同一条路径：GE 与三菱也要能解析带数字的类型名。
  for (const protocol of ['ge-srtp', 'melsec-mc-tcp']) {
    assert.ok(parseProtocolAddress(protocol, `plc4x:${protocol}`, protocol === 'ge-srtp' ? 'R1:FLOAT32' : 'D10:INT16'))
  }
})

test('字节序下拉与标题都来自库（机器记法不再各写一份中文）', () => {
  assert.deepEqual(
    [...byteOrders],
    PLC_DATA_FORMAT_NAMES.map((item) => item.name)
  )
  for (const item of PLC_DATA_FORMAT_NAMES) {
    assert.equal(byteOrderLabel(item.name), item.label)
    // 小写 / 带空格的历史值也要能回显成同一份标题，而不是退回原始串。
    assert.equal(byteOrderLabel(` ${item.name.toLowerCase()} `), item.label)
  }
  // 认不出的存量值原样显示，不能变成空串（否则界面看着像「没配」）。
  assert.equal(byteOrderLabel('MIXED'), 'MIXED')
})

test('存储区的短名/读功能码也只在库里一份（驱动侧派生，不再手抄）', () => {
  // 驱动短名与平台规范名是两套词汇：`discrete-input` ↔ `discrete`。
  const expected = {
    coil: { driver: 'coil', readCode: 1 },
    'discrete-input': { driver: 'discrete', readCode: 2 },
    'holding-register': { driver: 'holding', readCode: 3 },
    'input-register': { driver: 'input', readCode: 4 }
  }
  for (const spec of MODBUS_AREA_SPECS) {
    assert.deepEqual(expected[spec.value], { driver: spec.driver, readCode: spec.readCode }, spec.value)
  }
})
