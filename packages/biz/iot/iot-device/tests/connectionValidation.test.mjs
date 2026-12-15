import assert from 'node:assert/strict'
import test from 'node:test'
import {
  invalidConnection,
  invalidConnectionMessageKey,
  requiresNetworkEndpoint,
  SERIAL_PROTOCOLS,
  TCP_PROTOCOLS
} from '../frontend/views/iot/assembly/connection/connectionValidation.mjs'

const tcp = (overrides = {}) => ({
  name: '网关',
  protocolCode: 'modbus-tcp',
  connectionString: 'modbus-tcp:tcp://192.0.2.20:502',
  ...overrides
})

test('合法连接不报错', () => {
  assert.equal(invalidConnection([tcp()]), undefined)
  assert.equal(invalidConnection([]), undefined)
  assert.equal(invalidConnection(undefined), undefined)
})

test('名称为空视为不合法', () => {
  assert.equal(invalidConnection([tcp({ name: '   ' })]).name, '   ')
})

test('地址为空视为不合法', () => {
  assert.equal(invalidConnection([tcp({ connectionString: '' })]).connectionString, '')
})

test('Modbus TCP 端点必须能解析出主机与端口', () => {
  assert.ok(invalidConnection([tcp({ connectionString: 'modbus-tcp:tcp://' })]))
  // 省略端口按 502 处理，仍然合法；端口越界或主机带非法字符才不合法。
  assert.equal(invalidConnection([tcp({ connectionString: 'modbus-tcp:tcp://192.0.2.20' })]), undefined)
  assert.ok(invalidConnection([tcp({ connectionString: 'modbus-tcp:tcp://192.0.2.20:0' })]))
  assert.ok(invalidConnection([tcp({ connectionString: 'modbus-tcp:tcp://192.0.2.20:70000' })]))
  assert.ok(invalidConnection([tcp({ connectionString: 'modbus-tcp:tcp://host name:502' })]))
  assert.equal(invalidConnection([tcp({ connectionString: 'modbus-tcp:tcp://192.0.2.20:1502' })]), undefined)
})

test('非 TCP 协议不做端点解析，只校验非空', () => {
  const mqtt = { name: '上报', protocolCode: 'mqtt', connectionString: 'mqtt:tcp://broker:1883' }
  assert.equal(invalidConnection([mqtt]), undefined)
  assert.equal(TCP_PROTOCOLS.includes('mqtt'), false)
})

test('返回第一条不合法项，便于界面上展开定位', () => {
  const found = invalidConnection([tcp(), tcp({ name: '' }), tcp({ connectionString: '' })])
  assert.equal(found.name, '')
})

/**
 * 串口协议（DL/T 645 / CJ/T 188）在界面上只有「协议 + 设备名」，没有主机与端口。
 *
 * 老判据只对 `modbus-tcp` 解析端点，于是 `dlt645://`（草稿状态：协议头 + 参数、
 * 设备名还没填）一路通过保存校验，而向导又用「请填 IP / 主机名和端口」拦住它 ——
 * 表单里根本没有那个框。两边现在共用一条判据：串口要设备名。
 */
const serial = (overrides = {}) => ({
  name: '1号电表',
  protocolCode: 'dlt645',
  connectionString: 'dlt645://?baud-rate=2400&meter-address=999999999999',
  ...overrides
})

test('串口协议必须填设备名，只有协议头的草稿不能存', () => {
  assert.ok(invalidConnection([serial()]))
  assert.ok(invalidConnection([serial({ connectionString: 'dlt645:///' })]))
  assert.equal(
    invalidConnection([serial({ connectionString: 'dlt645:///dev/ttyUSB0?baud-rate=2400' })]),
    undefined
  )
  assert.equal(
    invalidConnection([
      serial({ protocolCode: 'cjt188', connectionString: 'cjt188://COM3?baud-rate=2400' })
    ]),
    undefined
  )
  for (const code of ['dlt645', 'cjt188']) assert.ok(SERIAL_PROTOCOLS.includes(code), code)
})

test('`-over-tcp` 变体走主机 / 端口判据，不因为不在这张表里就只判非空', () => {
  assert.ok(requiresNetworkEndpoint('dlt645-over-tcp'))
  assert.ok(requiresNetworkEndpoint('cjt188-over-tcp'))
  assert.ok(requiresNetworkEndpoint('modbus-tcp'))
  assert.equal(requiresNetworkEndpoint('dlt645'), false)
  assert.equal(requiresNetworkEndpoint(undefined), false)
  // 变体是另一条驱动：串口判据不能套到它身上（`dlt645-over-tcp://` 里没有设备名可填）。
  assert.ok(
    invalidConnection([
      { name: '表', protocolCode: 'dlt645-over-tcp', connectionString: 'dlt645-over-tcp://' }
    ])
  )
  assert.equal(
    invalidConnection([
      {
        name: '表',
        protocolCode: 'dlt645-over-tcp',
        connectionString: 'dlt645-over-tcp://127.0.0.1:37120?meter-address=000000000001'
      }
    ]),
    undefined
  )
})

test('文案按协议选：串口那条不提主机与端口', () => {
  assert.equal(invalidConnectionMessageKey(serial()), 'iotAssembly.invalidSerialEndpoint')
  assert.equal(
    invalidConnectionMessageKey({ protocolCode: 'dlt645-over-tcp' }),
    'iotAssembly.invalidEndpoint'
  )
  assert.equal(invalidConnectionMessageKey(undefined), 'iotAssembly.invalidEndpoint')
})
