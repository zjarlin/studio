// 旧产品转换的纯逻辑判据。
//
// 组件现在只定义「一种协议 + 一个物模型」，寄存器地址属于设备侧的 plc4x
// 上下文绑定。旧产品转换因此只保留协议种类，不能把现场地址收进协议模板 ——
// 否则一次「转换」就把地址复制成租户级定义，换一台表要改组件。
import assert from 'node:assert/strict'
import test from 'node:test'

import { productTemplate } from '../frontend/views/iot/assembly/components/productTemplate.ts'

const configuration = {
  expectedRevision: '1',
  modelId: 'model-1',
  productId: null,
  components: [
    { key: 'meter', instanceKey: 'meter1', title: '电表', modelId: 'model-2', connectionId: 'conn-1' }
  ],
  connections: [
    {
      id: 'conn-1',
      name: 'A 柜',
      driverId: 'modbus-tcp',
      protocolCode: 'MODBUS_TCP',
      connectionString: 'tcp://127.0.0.1:502',
      timeoutMillis: 5000,
      intervalMillis: 5000,
      enabled: true
    }
  ],
  properties: [
    {
      key: 'level',
      connectionId: 'conn-1',
      readAddress: 'holding-register:0:INT',
      scale: 0.1,
      offset: 2,
      quadratic: 0
    },
    {
      key: 'meter.meter1.power',
      connectionId: 'conn-1',
      readAddress: 'holding-register:10:INT',
      scale: 1,
      offset: 0,
      quadratic: 0
    }
  ],
  actions: [{ key: 'reset', steps: [] }],
  events: [],
  enabled: false,
  protocol: null,
  connectionId: 'conn-1',
  privateModel: null
}

test('旧产品转换只保留协议种类，不把寄存器地址复制进模板', () => {
  const result = productTemplate(configuration)
  // 本体协议与组件协议都只留 driverId / protocolCode，`properties` 必须为空。
  assert.deepEqual(result.configuration.protocol?.properties, [])
  assert.deepEqual(result.configuration.components[0].protocol?.properties, [])
  assert.equal(result.configuration.protocol?.protocolCode, 'MODBUS_TCP')
  assert.equal(result.configuration.components[0].protocol?.protocolCode, 'MODBUS_TCP')
})

test('旧产品转换清空现场连接与点位，报告需要重配的条数', () => {
  const result = productTemplate(configuration)
  assert.deepEqual(result.configuration.connections, [])
  assert.deepEqual(result.configuration.properties, [])
  assert.deepEqual(result.configuration.actions, [])
  assert.equal(result.configuration.enabled, false)
  // 两条点位 + 一个动作都需要在设备接入页重新配置。
  assert.equal(result.reset, 3)
  // 两种协议（本体与组件各一个 MODBUS_TCP）都保留了。
  assert.equal(result.mapped, 1)
})

test('没有点位支持的接入对象不虚构协议', () => {
  const result = productTemplate({
    ...configuration,
    modelId: null,
    components: [configuration.components[0]],
    properties: []
  })
  assert.equal(result.configuration.protocol, null)
  assert.equal(result.configuration.components[0].protocol, undefined)
  assert.equal(result.mapped, 0)
  assert.equal(result.reset, 1)
})


test('已有协议也归一：转换草稿不再留着旧模板地址', () => {
  // 真实存量里组件可能早已带协议，但 `protocol.properties` 仍有改造前的模板地址。
  // 转换若在 `if (component.protocol) continue` 处跳过，确认框说「地址已清空」，
  // 草稿却还把地址原样留着 —— 换到下一台设备时会误导现场。
  const legacyProtocol = {
    driverId: 'modbus-rtu',
    protocolCode: 'MODBUS_RTU',
    properties: [{ key: 'red', readAddress: 'coil:2', scale: 1, offset: 0 }]
  }
  const result = productTemplate({
    ...configuration,
    protocol: legacyProtocol,
    components: [
      { ...configuration.components[0], protocol: legacyProtocol }
    ],
    properties: []
  })
  assert.deepEqual(result.configuration.protocol, {
    driverId: 'modbus-rtu',
    protocolCode: 'MODBUS_RTU',
    properties: []
  })
  assert.deepEqual(result.configuration.components[0].protocol, {
    driverId: 'modbus-rtu',
    protocolCode: 'MODBUS_RTU',
    properties: []
  })
  // 已有协议也要计入「保留 N 种协议」，否则确认框会少算。
  assert.equal(result.mapped, 1)
})
