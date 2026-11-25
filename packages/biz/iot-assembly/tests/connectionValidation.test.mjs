import assert from 'node:assert/strict'
import test from 'node:test'
import { invalidConnection, TCP_PROTOCOLS } from '../frontend/views/iot/assembly/connection/connectionValidation.mjs'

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
