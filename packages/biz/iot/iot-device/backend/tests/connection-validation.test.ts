/**
 * 保存期现场连接校验（Kotlin `AssemblyWriter.save()` 的离线部分）。
 *
 * 字节码 `963..1001` 与 `1040..1406` 是同一个条件：装配启用且连接启用时，
 * 先按 `driverId` 查 `client.protocols()` 比较 `code`，再调 `client.validate()`
 * （plc4x 的 `getDriverForUrl()` + 逐点 `prepareTag()`，MQTT 的
 * `BrokerSettings` + `TopicAddress.parse()`，OPC UA 的端点 + `NodeId.parse()`）。
 *
 * 停用草稿整段跳过。下面只钉「离线可判定」的判据；真实建链与读写属于采集 worker。
 */
import { describe, expect, test } from 'bun:test'
import { validateConnection, validateEventConnections } from '../service/connection-validation.ts'
import type { AssemblyPlan } from '../service/assembly-plan.ts'
import type { AssemblyConfiguration, ConnectionConfiguration } from '../../shared/assembly.ts'

function planOf(
  properties: AssemblyConfiguration['properties'],
  actions: AssemblyConfiguration['actions'] = [],
  events: AssemblyConfiguration['events'] = [],
): AssemblyPlan {
  return {
    configuration: {
      expectedRevision: '3',
      modelId: 'model-1',
      productId: null,
      components: [],
      connections: [],
      properties,
      actions,
      events,
      enabled: true,
    },
    interactions: [],
  }
}

function connectionOf(over: Partial<ConnectionConfiguration> = {}): ConnectionConfiguration {
  return {
    id: 'conn-1',
    name: 'A 柜',
    driverId: 'plc4x:modbus-tcp',
    protocolCode: 'modbus-tcp',
    connectionString: 'modbus-tcp://127.0.0.1:502',
    timeoutMillis: 5000,
    intervalMillis: 5000,
    enabled: true,
    ...over,
  }
}

function messageOf(work: () => void): string {
  try {
    work()
  } catch (error) {
    return (error as { message?: string }).message ?? ''
  }
  throw new Error('期望抛错，但调用成功了')
}

describe('协议码检查：与地址准备同一条件', () => {
  test('目录里同 driverId 的声明 code 与 protocolCode 一致 → 通过', () => {
    expect(() => validateConnection(connectionOf(), planOf([]))).not.toThrow()
  })

  test('协议码与目录声明不一致 → 拒绝，点名连接', () => {
    expect(messageOf(() => validateConnection(
      connectionOf({ name: 'B 柜', protocolCode: 's7' }),
      planOf([]),
    ))).toBe('驱动未安装或协议不匹配：B 柜')
  })

  test('历史写法 MODBUS_TCP 归一后与目录 code 一致 → 接受', () => {
    // 前端写入的是 `driver.code`（规范小写名），但存量/手写装配里可能留下大写或
    // 下划线写法。TS 的连接串解析本来就按 `normalizeProtocolName()` 认这些写法，
    // 这里若仍按 JVM 的逐字比较拒绝，会出现「URL 能解析、保存却说协议不匹配」。
    expect(() => validateConnection(
      connectionOf({ protocolCode: 'MODBUS_TCP' }),
      planOf([]),
    )).not.toThrow()
  })

  test('真正不同的协议码 → 仍然拒绝', () => {
    expect(messageOf(() => validateConnection(
      connectionOf({ protocolCode: 'melsec-mc-tcp' }),
      planOf([]),
    ))).toBe('驱动未安装或协议不匹配：A 柜')
  })

  test('目录里没有该 driverId → 协议码比较放行，随后报驱动未安装', () => {
    expect(messageOf(() => validateConnection(
      connectionOf({ driverId: 'plc4x:ab-eth', protocolCode: 'ab-eth' }),
      planOf([]),
    ))).toBe('驱动未安装或协议不匹配：A 柜')
  })
})

describe('plc4x 离线地址准备', () => {
  test('modbus 连接与合法地址通过（不建链）', () => {
    const plan = planOf([{
      key: 'power', connectionId: 'conn-1', readAddress: '40001',
      scale: 1, offset: 0, quadratic: 0,
    }])
    expect(() => validateConnection(connectionOf(), plan)).not.toThrow()
  })

  test('未安装的驱动 → 驱动未安装或协议不匹配：<连接名>', () => {
    const plan = planOf([{
      key: 'power', connectionId: 'conn-1', readAddress: '40001',
      scale: 1, offset: 0, quadratic: 0,
    }])
    expect(messageOf(() => validateConnection(connectionOf({
      name: '备用柜', driverId: 'plc4x:ab-eth', protocolCode: 'ab-eth',
    }), plan))).toBe('驱动未安装或协议不匹配：备用柜')
  })

  test('连接串不是该协议的合法 URL → 保存期拒绝', () => {
    const plan = planOf([{
      key: 'power', connectionId: 'conn-1', readAddress: '40001',
      scale: 1, offset: 0, quadratic: 0,
    }])
    expect(messageOf(() => validateConnection(connectionOf({
      connectionString: 'not-a-url',
    }), plan))).toMatch(/URL|主机/)
  })

  test('绑定到该连接的点位地址语法错 → 保存期报地址原文', () => {
    const plan = planOf([{
      key: 'power', connectionId: 'conn-1', readAddress: 'holding-register:abc',
      scale: 1, offset: 0, quadratic: 0,
    }])
    expect(messageOf(() => validateConnection(connectionOf(), plan))).toContain('holding-register:abc')
  })

  test('同一属性的写地址非法也参与校验（读写各自 prepareTag）', () => {
    const plan = planOf([{
      key: 'power', connectionId: 'conn-1', readAddress: '40001', writeAddress: 'holding-register:abc',
      scale: 1, offset: 0, quadratic: 0,
    }])
    expect(messageOf(() => validateConnection(connectionOf(), plan))).toContain('holding-register:abc')
  })

  test('其它连接上的错误地址不影响本条连接', () => {
    const plan = planOf([
      { key: 'power', connectionId: 'conn-1', readAddress: '40001', scale: 1, offset: 0, quadratic: 0 },
      { key: 'broken', connectionId: 'conn-2', readAddress: 'holding-register:abc', scale: 1, offset: 0, quadratic: 0 },
    ])
    expect(() => validateConnection(connectionOf(), plan)).not.toThrow()
  })

  test('只校验属性地址；动作与事件地址由调用/建订时解析（与 JVM 同边界）', () => {
    const plan = planOf([], [{
      key: 'reset', connectionId: 'conn-1', objectAddress: 'holding-register:abc',
      argumentKeys: [], steps: [],
    }], [{
      key: 'alarm', connectionId: 'conn-1', intervalMillis: 1000,
      subscription: { address: 'holding-register:abc', fields: ['code'] },
    }])
    expect(() => validateConnection(connectionOf(), plan)).not.toThrow()
  })
})

describe('订阅型连接的离线地址准备', () => {
  test('MQTT：连接串与主题地址合法 → 通过', () => {
    const plan = planOf([{
      key: 'power', connectionId: 'conn-1', readAddress: 'device/state#/temperature',
      scale: 1, offset: 0, quadratic: 0,
    }])
    expect(() => validateConnection(connectionOf({
      name: 'Broker', driverId: 'mqtt', protocolCode: 'mqtt',
      connectionString: 'mqtt:tcp://127.0.0.1:1883',
    }), plan)).not.toThrow()
  })

  test('MQTT：主题带通配符 → 保存期拒绝', () => {
    const plan = planOf([{
      key: 'power', connectionId: 'conn-1', readAddress: 'device/+/state',
      scale: 1, offset: 0, quadratic: 0,
    }])
    expect(messageOf(() => validateConnection(connectionOf({
      name: 'Broker', driverId: 'mqtt', protocolCode: 'mqtt',
      connectionString: 'mqtt:tcp://127.0.0.1:1883',
    }), plan))).toMatch(/通配符/)
  })

  test('MQTT：连接串协议错 → 保存期拒绝', () => {
    const plan = planOf([{
      key: 'power', connectionId: 'conn-1', readAddress: 'device/state',
      scale: 1, offset: 0, quadratic: 0,
    }])
    expect(messageOf(() => validateConnection(connectionOf({
      name: 'Broker', driverId: 'mqtt', protocolCode: 'mqtt',
      connectionString: 'tcp://127.0.0.1:1883',
    }), plan))).toMatch(/mqtt:tcp/)
  })

  test('MQTT：协议码错误 → 由目录比较拒绝（不在第二层重复判）', () => {
    // JVM 的 `BrokerSettings` 只按 `driverId` 判 MQTT；协议码比较是
    // `AssemblyWriter` 按 `DeviceProtocol.code` 完成的前一层。
    const plan = planOf([{
      key: 'power', connectionId: 'conn-1', readAddress: 'device/state',
      scale: 1, offset: 0, quadratic: 0,
    }])
    expect(messageOf(() => validateConnection(connectionOf({
      name: 'Broker', driverId: 'mqtt', protocolCode: 's7',
      connectionString: 'mqtt:tcp://127.0.0.1:1883',
    }), plan))).toBe('驱动未安装或协议不匹配：Broker')
  })

  test('OPC UA：NodeId 与端点合法 → 通过', () => {
    const plan = planOf([{
      key: 'power', connectionId: 'conn-1', readAddress: 'ns=2;s=Power',
      scale: 1, offset: 0, quadratic: 0,
    }])
    expect(() => validateConnection(connectionOf({
      name: 'UA', driverId: 'opcua', protocolCode: 'opcua',
      connectionString: 'opc.tcp://127.0.0.1:4840',
    }), plan)).not.toThrow()
  })

  test('OPC UA：把 Modbus 地址填进 NodeId → 保存期就报，不等采集', () => {
    const plan = planOf([{
      key: 'power', connectionId: 'conn-1', readAddress: '40001',
      scale: 1, offset: 0, quadratic: 0,
    }])
    expect(messageOf(() => validateConnection(connectionOf({
      name: 'UA', driverId: 'opcua', protocolCode: 'opcua',
      connectionString: 'opc.tcp://127.0.0.1:4840',
    }), plan))).toContain('40001')
  })

  test('OPC UA：端点 scheme 错 → 保存期拒绝', () => {
    const plan = planOf([{
      key: 'power', connectionId: 'conn-1', readAddress: 'ns=2;s=Power',
      scale: 1, offset: 0, quadratic: 0,
    }])
    expect(messageOf(() => validateConnection(connectionOf({
      name: 'UA', driverId: 'opcua', protocolCode: 'opcua',
      connectionString: 'http://127.0.0.1:4840',
    }), plan))).toMatch(/opc\.tcp/)
  })
})

describe('原生事件的连接能力：与 worker 的 supportsEvents 同义', () => {
  test('plc4x 连接上放原生事件 → 拒绝，点名事件', () => {
    const configuration = {
      connections: [connectionOf()],
      events: [{
        key: 'alarm', connectionId: 'conn-1',
        subscription: { address: 'holding-register:1', fields: ['code'] },
        intervalMillis: 1000,
      }],
    }
    expect(messageOf(() => validateEventConnections(configuration)))
      .toBe('连接协议不支持原生事件：alarm')
  })

  test('MQTT / OPC UA 声明 EVENTS → 放行', () => {
    expect(() => validateEventConnections({
      connections: [connectionOf({
        name: 'Broker', driverId: 'mqtt', protocolCode: 'mqtt',
        connectionString: 'mqtt:tcp://127.0.0.1:1883',
      })],
      events: [{
        key: 'mqtt-alarm', connectionId: 'conn-1',
        subscription: { address: 'plant/+/alarm', fields: ['code'] },
        intervalMillis: 1000,
      }],
    })).not.toThrow()
    expect(() => validateEventConnections({
      connections: [connectionOf({
        name: 'UA', driverId: 'opcua', protocolCode: 'opcua',
        connectionString: 'opc.tcp://127.0.0.1:4840',
      })],
      events: [{
        key: 'ua-alarm', connectionId: 'conn-1',
        subscription: { address: 'ns=2;s=Alarm', fields: ['code'] },
        intervalMillis: 1000,
      }],
    })).not.toThrow()
  })

  test('条件事件只读属性 → 不判协议能力', () => {
    expect(() => validateEventConnections({
      connections: [connectionOf()],
      events: [{
        key: 'high', connectionId: 'conn-1',
        condition: { propertyKey: 'power', operator: '>', value: 100 },
        intervalMillis: 1000,
      }],
    })).not.toThrow()
  })

  test('连接不在本次装配中 → 交给既有连接映射报错，不抢文案', () => {
    expect(() => validateEventConnections({
      connections: [connectionOf()],
      events: [{
        key: 'ghost', connectionId: 'missing',
        subscription: { address: 'ns=2;s=Alarm', fields: [] },
        intervalMillis: 1000,
      }],
    })).not.toThrow()
  })
})

describe('IEC 60870-5-104：订阅型连接的离线检查', () => {
  const iec104 = (over: Partial<ConnectionConfiguration> = {}): ConnectionConfiguration =>
    connectionOf({
      name: '远动',
      driverId: 'plc4x:iec-60870-5-104',
      protocolCode: 'iec-60870-5-104',
      connectionString: 'iec-60870-5-104:tcp://127.0.0.1:2404',
      ...over,
    })

  test('连接串与「公共地址/IOA」地址合法 → 通过', () => {
    const plan = planOf([
      { key: 'u1', connectionId: 'conn-1', readAddress: '1/4001', scale: 1, offset: 0, quadratic: 0 },
      { key: 'u2', connectionId: 'conn-1', readAddress: '3001', scale: 1, offset: 0, quadratic: 0 },
    ])
    expect(() => validateConnection(iec104(), plan)).not.toThrow()
  })

  test('地址里的类型标识越界 → 保存期拒绝，且点名点位', () => {
    const plan = planOf([
      { key: 'u1', connectionId: 'conn-1', readAddress: '200/4001', scale: 1, offset: 0, quadratic: 0 },
    ])
    const message = messageOf(() => validateConnection(iec104(), plan))
    expect(message).toContain('u1')
    expect(message).toContain('类型标识')
  })

  test('104 写地址带命令类型 → 通过（45 单点 / 50 设定值 / 103 时钟同步）', () => {
    const plan = planOf([
      { key: 'yk', connectionId: 'conn-1', readAddress: '1/4001', writeAddress: '45/6001', scale: 1, offset: 0, quadratic: 0 },
      { key: 'set', connectionId: 'conn-1', readAddress: '3001', writeAddress: '50/6101', scale: 1, offset: 0, quadratic: 0 },
      { key: 'clock', connectionId: 'conn-1', readAddress: '3001', writeAddress: '103/0', scale: 1, offset: 0, quadratic: 0 },
    ])
    expect(() => validateConnection(iec104(), plan)).not.toThrow()
  })

  test('把遥测地址填进写地址 → 保存期拒绝并点名点位', () => {
    const plan = planOf([
      { key: 'set', connectionId: 'conn-1', readAddress: '3001', writeAddress: '3001', scale: 1, offset: 0, quadratic: 0 },
    ])
    const message = messageOf(() => validateConnection(iec104(), plan))
    expect(message).toContain('set')
    expect(message).toContain('命令类型')
  })

  test('连接参数写错 → 保留解析器原文，不报「驱动未安装」', () => {
    const plan = planOf([
      { key: 'u1', connectionId: 'conn-1', readAddress: '1/4001', scale: 1, offset: 0, quadratic: 0 },
    ])
    expect(messageOf(() => validateConnection(
      iec104({ connectionString: 'iec-60870-5-104:tcp://127.0.0.1:2404?t1=5' }),
      plan,
    ))).toContain('t2')
  })
})
