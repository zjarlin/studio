import { describe, expect, test } from 'bun:test'
import type {
  ConnectionConfiguration,
  EventBinding,
  PropertyConfiguration,
} from '../../shared/assembly.ts'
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
