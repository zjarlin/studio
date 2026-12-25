/**
 * 「立即读取设备」的真读实现：复用采集 worker 持有的 PLC / MQTT 会话读一次点位。
 *
 * 对应 Kotlin `DeviceOperations.preview()` 的 `sessions.lease()` —— 必须复用
 * worker 已在用的会话，不能每次试读新建连接（S7 / Modbus 重复建链会 COTP 超时）。
 * 它只被采集 worker 进程装配，不进浏览器安全入口 `backend/index.ts`。
 */
import type {
  AssemblyView,
  ConnectionConfiguration,
  PropertyConfiguration,
  PropertySample,
} from '../../shared/assembly.ts'
import type { DevicePreview } from '../service/telemetry-query-service.ts'
import { ClientRuntime } from '@zjarlin/device-client-ts/backend'
import { readingToSample } from './sample-conversion.ts'

export class DevicePreviewService implements DevicePreview {
  constructor(private readonly runtime: ClientRuntime) {}

  private get devices() {
    return this.runtime.devices
  }

  /**
   * 按连接到运行时会话做一次同步试读；结果严格按入参 points 顺序返回。
   * 单条连接失败只影响该连接下的点位，其余连接照常返回，与采集 worker 的
   * 隔离口径一致（坏连接不拖垮整批）。
   */
  async read(view: AssemblyView, points: readonly PropertyConfiguration[]): Promise<readonly PropertySample[]> {
    const connections = view.configuration.connections
    const groups = new Map<string, PropertyConfiguration[]>()
    for (const point of points) {
      const list = groups.get(point.connectionId)
      if (list === undefined) groups.set(point.connectionId, [point])
      else list.push(point)
    }

    const byPoint = new Map<PropertyConfiguration, PropertySample>()
    await Promise.all([...groups].map(async ([connectionId, group]) => {
      const connection = connections.find((item) => (item.id ?? item.name) === connectionId)
      if (connection === undefined) {
        group.forEach((point) => byPoint.set(point, failure(point, '点位绑定的连接不存在')))
        return
      }
      try {
        const samples = await this.readConnection(connection, group)
        group.forEach((point, index) => byPoint.set(point, samples[index] ?? failure(point, '设备未返回该点位样本')))
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        group.forEach((point) => byPoint.set(point, failure(point, message)))
      }
    }))

    // 按 properties 原始顺序回填，保证前端表格与装配点位顺序一致。
    return points.map((point) => byPoint.get(point) ?? failure(point, '点位未参与试读'))
  }

  /** 一条连接内的真读：所有协议都走同一张 `DeviceClientRuntime` 会话表。 */
  private async readConnection(
    connection: ConnectionConfiguration,
    points: readonly PropertyConfiguration[],
  ): Promise<readonly PropertySample[]> {
    const addresses = points.map((point) => point.readAddress ?? '')
    const readings = await this.devices.readMany(connection, addresses)
    return points.map((point, index) => {
      const reading = readings[index]
      return reading === undefined
        ? failure(point, '设备未返回该点位报文')
        : readingToSample(point, reading)
    })
  }
}

function failure(point: PropertyConfiguration, error: string): PropertySample {
  return {
    propertyId: point.id ?? point.key,
    key: point.key,
    value: null,
    rawValue: null,
    quality: 'CONNECTION_ERROR',
    error,
  }
}
