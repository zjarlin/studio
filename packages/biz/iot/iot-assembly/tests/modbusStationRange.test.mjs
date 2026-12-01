import assert from 'node:assert/strict'
import test from 'node:test'
import {
  defaultAddress,
  renderProtocolAddress
} from '../frontend/views/iot/assembly/modbus/protocolAddress.ts'
import { modbusProtocolNameOf, stationRangeFor } from '../frontend/views/iot/assembly/modbus/stationRange.ts'

/**
 * 点位地址里的「从站地址」区间必须与**连接表单**同源。
 *
 * 这一层曾经按 `driver.endsWith('modbus-tcp')` 二分，于是三条驱动判错：
 *
 * | 协议 | 帧格式 | 早年判据给的区间 | 正确区间 |
 * | --- | --- | --- | --- |
 * | `modbus-tcp` | MBAP | 0..255 | 0..255 |
 * | `modbus-udp` | **MBAP** | 1..247（被判成串口） | 0..255 |
 * | `modbus-rtu` / `-ascii` | RTU / ASCII | 1..247 | 0..247（0 = 广播） |
 * | `modbus-rtu-over-tcp` / `-ascii-over-tcp` | **RTU / ASCII** | 0..255（被判成 TCP） | 0..247 |
 *
 * 症状都不是报错，而是「配了但设备不回」或「明明是广播地址却存不进去」。
 * 现在区间来自 `@zjarlin/plc4x-ts/shared` 的 `modbusStationRange()`，
 * 这条用例钉住「点位编辑器用的是同一份」。
 */

const modbusPoint = (unitId) => ({
  ...defaultAddress('modbus-tcp'),
  unitId
})

test('协议名归一：目录 driverId 与协议码都能查', () => {
  assert.equal(modbusProtocolNameOf('plc4x:modbus-rtu-over-tcp'), 'modbus-rtu-over-tcp')
  assert.equal(modbusProtocolNameOf('modbus-udp'), 'modbus-udp')
  // 不是 Modbus 的 id 原样返回：不能被当成「含 tcp 就是 Modbus」。
  assert.equal(modbusProtocolNameOf('plc4x:s7'), 'plc4x:s7')
  assert.equal(modbusProtocolNameOf(''), '')
})

test('MBAP 帧（TCP / UDP）：250 合法', () => {
  for (const protocol of ['modbus-tcp', 'modbus-udp']) {
    assert.deepEqual(stationRangeFor(protocol), { min: 0, max: 255 }, protocol)
    const rendered = renderProtocolAddress(
      { ...modbusPoint(250), kind: 'modbus' },
      protocol
    )
    assert.match(rendered, /unit-id:\s*250/u, protocol)
  }
})

test('串行帧（RTU / ASCII / over-tcp 变体）：250 被拒、247 与 0 合法', () => {
  for (const protocol of [
    'modbus-rtu',
    'modbus-ascii',
    'modbus-rtu-over-tcp',
    'modbus-ascii-over-tcp'
  ]) {
    assert.deepEqual(stationRangeFor(protocol), { min: 0, max: 247 }, protocol)
    assert.throws(
      () => renderProtocolAddress({ ...modbusPoint(250), kind: 'modbus' }, protocol),
      /从站地址/u,
      protocol
    )
    assert.match(
      renderProtocolAddress({ ...modbusPoint(247), kind: 'modbus' }, protocol),
      /unit-id:\s*247/u,
      protocol
    )
    // 0 是广播：串行链路上「只写不读」的批量下发就靠它，不能拦。
    assert.match(
      renderProtocolAddress({ ...modbusPoint(0), kind: 'modbus' }, protocol),
      /unit-id:\s*0/u,
      protocol
    )
  }
})

test('不是 Modbus 的驱动不影响：区间回落整字节，S7 地址照常渲染', () => {
  assert.deepEqual(stationRangeFor('plc4x:s7'), { min: 0, max: 255 })
  assert.equal(
    renderProtocolAddress(
      { kind: 's7', area: 'DB', block: 1, offset: 0, bit: 0, dataType: 'INT', count: 1, array: false },
      'plc4x:s7'
    ),
    '%DB1:0:INT'
  )
})
