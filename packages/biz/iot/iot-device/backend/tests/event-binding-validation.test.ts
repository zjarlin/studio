import { describe, expect, test } from 'bun:test'
import type {
  ConnectionConfiguration,
  EventBinding,
  PropertyConfiguration,
} from '../../shared/assembly.ts'
import { eventSubscriptionOf } from '../../shared/event-binding.ts'
import {
  validateEnabledEventBindings,
  validateEventConnections,
} from '../service/connection-validation.ts'

const CONNECTION: ConnectionConfiguration = {
  id: 'conn-1',
  name: 'OPC UA',
  driverId: 'opcua',
  protocolCode: 'opcua',
  connectionString: 'opc.tcp://127.0.0.1:4840',
  timeoutMillis: 5_000,
  intervalMillis: 5_000,
  enabled: true,
}

const POINT: PropertyConfiguration = {
  id: 'point-1',
  key: 'power',
  connectionId: 'conn-1',
  readAddress: 'ns=2;s=Power',
  scale: 1,
  offset: 0,
  quadratic: 0,
}

function event(over: Partial<EventBinding> & { key: string }): EventBinding {
  return { intervalMillis: 1_000, ...over }
}

function validate(
  events: readonly EventBinding[],
  overrides: Partial<{
    connections: readonly ConnectionConfiguration[]
    properties: readonly PropertyConfiguration[]
  }> = {},
): void {
  validateEnabledEventBindings({
    connections: [...(overrides.connections ?? [CONNECTION])],
    properties: [...(overrides.properties ?? [POINT])],
    events: [...events],
  })
}

describe('启用装配的事件绑定形状', () => {
  test('合法原生订阅与条件事件都放行', () => {
    expect(() => validate([
      event({ key: 'native', connectionId: 'conn-1', subscription: { address: 'ns=2;s=Events', fields: [] } }),
      event({
        key: 'threshold',
        condition: { propertyKey: 'power', operator: 'GREATER', value: '900719925474099312345' },
      }),
      event({
        key: 'structured-equal',
        condition: { propertyKey: 'power', operator: 'EQUAL', value: { code: 'RUN' } },
      }),
    ])).not.toThrow()
  })

  test('既无订阅也无条件 / 两者同时给都拒绝', () => {
    expect(() => validate([event({ key: 'missing' })])).toThrow('事件必须选择原生订阅或触发条件')
    expect(() => validate([event({
      key: 'both',
      connectionId: 'conn-1',
      subscription: { address: 'ns=2;s=Events', fields: [] },
      condition: { propertyKey: 'power', operator: 'GREATER', value: 1 },
    })])).toThrow('事件必须选择原生订阅或触发条件')
  })

  test('存量 null 订阅加合法条件：能力检查按「没有原生订阅」处理', () => {
    expect(() => validateEventConnections({
      connections: [{ ...CONNECTION, driverId: 'plc4x:modbus-tcp', protocolCode: 'modbus-tcp' }],
      events: [event({
        key: 'historical',
        condition: { propertyKey: 'power', operator: 'GREATER', value: 1 },
        subscription: null,
      } as never)],
    })).not.toThrow()
  })

  test('存量 null / 数组订阅按「没有订阅」处理，不抛 TypeError', () => {
    for (const subscription of [null, []]) {
      expect(() => validate([
        event({ key: String(subscription), subscription } as never),
      ])).toThrow('事件必须选择原生订阅或触发条件')
    }
  })

  test('订阅字段缺失或 null 归一为空列表，非字符串数组按坏订阅处理', () => {
    const missing = event({
      key: 'missing-fields',
      connectionId: 'conn-1',
      subscription: { address: 'ns=2;s=Events' },
    } as never)
    const nullFields = event({
      key: 'null-fields',
      connectionId: 'conn-1',
      subscription: { address: 'ns=2;s=Events', fields: null },
    } as never)
    expect(eventSubscriptionOf(missing)?.fields).toEqual([])
    expect(eventSubscriptionOf(nullFields)?.fields).toEqual([])

    const invalidFields: unknown[] = ['Message', [1], [null], {}]
    for (const fields of invalidFields) {
      const invalid = event({
        key: 'invalid-fields',
        connectionId: 'conn-1',
        subscription: { address: 'ns=2;s=Events', fields },
      } as never)
      expect(eventSubscriptionOf(invalid)).toBeUndefined()
      expect(() => validate([invalid])).toThrow('事件必须选择原生订阅或触发条件')
    }
  })

  test('事件类型缺省时保持旧形状，字符串列表去空白与重复', () => {
    const withTypes = event({
      key: 'typed',
      connectionId: 'conn-1',
      subscription: {
        address: 'ns=2;s=Events',
        fields: [],
        eventTypes: [' ns=0;i=2041 ', 'ns=2;s=Alarm', 'ns=0;i=2041'],
      },
    })
    expect(eventSubscriptionOf(withTypes)?.eventTypes).toEqual(['ns=0;i=2041', 'ns=2;s=Alarm'])

    const withoutTypes = event({
      key: 'legacy',
      connectionId: 'conn-1',
      subscription: { address: 'ns=2;s=Events', fields: [] },
    })
    expect(eventSubscriptionOf(withoutTypes)?.eventTypes).toBeUndefined()
  })

  test('OPC UA 事件类型必须是合法 NodeId，MQTT 非空类型筛选明确拒绝', () => {
    expect(() => validate([event({
      key: 'valid-types',
      connectionId: 'conn-1',
      subscription: {
        address: 'ns=2;s=Events',
        fields: [],
        eventTypes: ['ns=0;i=2041', 'ns=2;s=Alarm'],
      },
    })])).not.toThrow()

    expect(() => validate([event({
      key: 'bad-type',
      connectionId: 'conn-1',
      subscription: { address: 'ns=2;s=Events', fields: [], eventTypes: ['not-a-node-id'] },
    })])).toThrow('OPC UA 事件订阅不合法：bad-type')

    const mqtt: ConnectionConfiguration = {
      ...CONNECTION,
      name: 'Broker',
      driverId: 'mqtt',
      protocolCode: 'mqtt',
      connectionString: 'mqtt:tcp://127.0.0.1:1883',
    }
    expect(() => validate([event({
      key: 'mqtt-typed',
      connectionId: 'conn-1',
      subscription: { address: 'plant/alarm', fields: [], eventTypes: ['alarm'] },
    })], { connections: [mqtt] })).toThrow('MQTT 事件订阅不支持事件类型筛选：mqtt-typed')
  })

  test('事件类型数组形状错误与空值在保存期给出绑定级诊断', () => {
    for (const eventTypes of ['alarm', [1], [null]]) {
      expect(() => validate([event({
        key: 'bad-shape',
        connectionId: 'conn-1',
        subscription: { address: 'ns=2;s=Events', fields: [], eventTypes },
      } as never)])).toThrow('事件类型必须是字符串数组：bad-shape')
    }
    expect(() => validate([event({
      key: 'empty-type',
      connectionId: 'conn-1',
      subscription: { address: 'ns=2;s=Events', fields: [], eventTypes: ['   '] },
    })])).toThrow('事件类型不能为空：empty-type')
  })

  test('OPC UA 空浏览路径段在保存期拒绝，多级字段与 ConditionId 放行', () => {
    expect(() => validate([event({
      key: 'bad-node-id',
      connectionId: 'conn-1',
      subscription: { address: 'not-a-node-id', fields: [] },
    })])).toThrow('OPC UA 事件订阅不合法：bad-node-id')
    expect(() => validate([event({
      key: 'padded-node-id',
      connectionId: 'conn-1',
      subscription: { address: ' ns=2;s=Events ', fields: [] },
    })])).toThrow('OPC UA 事件订阅不合法：padded-node-id')
    expect(() => validate([event({
      key: 'bad-browse',
      connectionId: 'conn-1',
      subscription: { address: 'ns=2;s=Events', fields: ['Message/'] },
    })])).toThrow(
      'OPC UA 事件订阅不合法：bad-browse，OPC UA 事件字段不能包含空浏览路径段：Message/',
    )
    expect(() => validate([event({
      key: 'valid-browse',
      connectionId: 'conn-1',
      subscription: { address: 'ns=2;s=Events', fields: ['ConditionId', 'Message/Text'] },
    })])).not.toThrow()
  })

  test('订阅连接不存在、地址为空与周期越界都拒绝', () => {
    expect(() => validate([event({
      key: 'missing-connection',
      connectionId: 'missing',
      subscription: { address: 'ns=2;s=Events', fields: [] },
    })])).toThrow('事件连接不存在')
    expect(() => validate([event({
      key: 'empty-address',
      connectionId: 'conn-1',
      subscription: { address: '   ', fields: [] },
    })])).toThrow('事件源地址不能为空')
    expect(() => validate([event({
      key: 'interval',
      connectionId: 'conn-1',
      subscription: { address: 'ns=2;s=Events', fields: [] },
      intervalMillis: 99,
    })])).toThrow('事件观察周期不合法')
  })

  test('停用连接上的原生事件与条件点位都拒绝', () => {
    const disabled = { ...CONNECTION, enabled: false }
    expect(() => validate(
      [event({
        key: 'native',
        connectionId: 'conn-1',
        subscription: { address: 'ns=2;s=Events', fields: [] },
      })],
      { connections: [disabled] },
    )).toThrow('事件连接未启用：native')
    expect(() => validate(
      [event({ key: 'threshold', condition: { propertyKey: 'power', operator: 'GREATER', value: 1 } })],
      { connections: [disabled] },
    )).toThrow('条件引用的属性连接未启用：threshold')
  })

  test('MQTT 订阅保存期复用建订前的主题与字段归一化', () => {
    const mqtt: ConnectionConfiguration = {
      ...CONNECTION,
      name: 'Broker',
      driverId: 'mqtt',
      protocolCode: 'mqtt',
      connectionString: 'mqtt:tcp://127.0.0.1:1883',
    }
    const native = (key: string, address: string, fields: readonly string[]): EventBinding =>
      event({ key, connectionId: 'conn-1', subscription: { address, fields: [...fields] } })

    expect(() => validate([
      native('wildcard', ' plant/+/alarm ', ['severity', 'severity', '/detail/message']),
    ], { connections: [mqtt] })).not.toThrow()

    expect(() => validate([
      native('empty-field', 'plant/alarm', ['']),
    ], { connections: [mqtt] })).toThrow('MQTT 事件订阅不合法：empty-field')
    expect(() => validate([
      native('bad-wildcard', 'plant/#/alarm', []),
    ], { connections: [mqtt] })).toThrow('MQTT 事件主题过滤器非法')
    expect(() => validate([
      native('bad-pointer', 'plant/alarm', ['/bad~2escape']),
    ], { connections: [mqtt] })).toThrow('JSON Pointer 转义无效')
    expect(() => validate([
      native('parent-and-child', 'plant/alarm', ['detail', '/detail/pressure']),
    ], { connections: [mqtt] })).toThrow('不能同时选择父路径与子路径')

    // 同一份保存逻辑不能把 OPC UA NodeId 当作 MQTT 主题字段归一化。
    expect(() => validate([
      native('opcua-fields', 'ns=2;s=Events', ['bad~2escape']),
    ])).not.toThrow()
  })

  test('条件点位不可读、点位连接不存在、操作符未知与阈值非数值都拒绝', () => {
    const condition = { propertyKey: 'power', operator: 'GREATER', value: 1 }
    expect(() => validate(
      [event({ key: 'unreadable', condition })],
      { properties: [{ ...POINT, readAddress: '' }] },
    )).toThrow('条件引用的属性不可读')
    expect(() => validate(
      [event({ key: 'missing-point-connection', condition })],
      { properties: [{ ...POINT, connectionId: 'missing' }] },
    )).toThrow('条件引用的属性连接不存在')
    expect(() => validate([event({
      key: 'unknown-operator',
      condition: { propertyKey: 'power', operator: '>', value: 1 },
    })])).toThrow('事件比较操作符不合法')
    expect(() => validate([event({
      key: 'non-numeric',
      condition: { propertyKey: 'power', operator: 'GREATER', value: 'not-a-number' },
    })])).toThrow('大小比较条件仅适用于有限数值')
  })
})
