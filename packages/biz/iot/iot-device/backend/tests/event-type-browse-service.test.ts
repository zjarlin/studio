import { afterEach, describe, expect, test } from 'bun:test'
import { installServiceResolver } from '@zjarlin/cordis-ext/backend'
import { DeviceEventConfigurationError } from '@zjarlin/device-client-ts/shared/contract'
import type { AssemblyView, ConnectionConfiguration } from '../../shared/assembly.ts'
import {
  EVENT_TYPE_BROWSER,
  EventTypeBrowseService,
  type EventTypeBrowser,
} from '../service/event-type-browse-service.ts'

const OPCUA: ConnectionConfiguration = {
  id: 'events',
  name: '事件服务器',
  driverId: 'opcua',
  protocolCode: 'opcua',
  connectionString: 'opc.tcp://127.0.0.1:4840',
  timeoutMillis: 5_000,
  intervalMillis: 5_000,
  enabled: true,
}
const MQTT: ConnectionConfiguration = {
  ...OPCUA,
  id: 'broker',
  name: 'Broker',
  driverId: 'mqtt',
  protocolCode: 'mqtt',
  connectionString: 'mqtt:tcp://127.0.0.1:1883',
}

function views(connection: ConnectionConfiguration): { view(): Promise<AssemblyView> } {
  return {
    async view() {
      return { configuration: { connections: [connection] } } as unknown as AssemblyView
    },
  }
}

let releaseResolver: (() => void) | undefined
afterEach(() => {
  releaseResolver?.()
  releaseResolver = undefined
})

function install(browser: EventTypeBrowser | undefined): void {
  releaseResolver = installServiceResolver({
    getAll<T>(token: unknown): T[] {
      return token === EVENT_TYPE_BROWSER && browser !== undefined ? [browser as T] : []
    },
  })
}

describe('EventTypeBrowseService', () => {
  test('把装配内连接与浏览参数交给 worker 端口', async () => {
    const calls: unknown[] = []
    install({
      async browse(connection, options) {
        calls.push({ connection, options })
        return { nodeId: 'i=2041', browseName: 'BaseEventType', displayName: 'BaseEventType', children: [] }
      },
    })
    const service = new EventTypeBrowseService(views(OPCUA) as never)
    const tree = await service.browse('device', '1', null, '事件服务器', { maxDepth: 2 })
    expect(tree.nodeId).toBe('i=2041')
    expect(calls).toEqual([{ connection: OPCUA, options: { maxDepth: 2 } }])
  })

  test('非 OPC UA 连接明确拒绝，不触碰运行时端口', async () => {
    install(undefined)
    const service = new EventTypeBrowseService(views(MQTT) as never)
    await expect(service.browse('device', '1', null, 'broker', {})).rejects.toThrow('只有 OPC UA 连接')
  })

  test('连接不存在、空连接与运行时缺席分别给出明确错误', async () => {
    install(undefined)
    const service = new EventTypeBrowseService(views(OPCUA) as never)
    await expect(service.browse('device', '1', null, '', {})).rejects.toThrow('事件连接不能为空')
    await expect(service.browse('device', '1', null, 'missing', {})).rejects.toThrow('事件连接不存在')
    await expect(service.browse('device', '1', null, 'events', {})).rejects.toThrow('设备运行时未启动')
  })

  test('协议配置错误转为业务校验，网络类错误转为冲突', async () => {
    install({
      async browse() {
        throw new DeviceEventConfigurationError('根类型不存在')
      },
    })
    const service = new EventTypeBrowseService(views(OPCUA) as never)
    await expect(service.browse('device', '1', null, 'events', {})).rejects.toThrow('根类型不存在')

    install({
      async browse() {
        throw new Error('BadTimeout')
      },
    })
    await expect(service.browse('device', '1', null, 'events', {})).rejects.toThrow('浏览事件类型失败：BadTimeout')
  })
})
