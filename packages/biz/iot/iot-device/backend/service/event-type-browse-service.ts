/**
 * 装配页的事件类型浏览入口。
 *
 * 协议会话只存在于采集 worker 所在进程，HTTP 侧不能自己 new 一个 OPC UA
 * 客户端。worker 启动时把只读浏览端口绑定到容器，这里按调用期解析；端口缺席
 * 说明当前进程没有设备运行时，返回明确冲突而不是伪装成空类型树。
 */
import { getServiceOptional, inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import type {
  DeviceConnectionLike,
  DeviceEventTypeBrowseOptions,
  DeviceEventTypeNode,
} from '@zjarlin/device-client-ts/shared'
import { isDeviceEventConfigurationError } from '@zjarlin/device-client-ts/shared/contract'
import type { AssemblyOwnerKind } from '../../shared/assembly.ts'
import { AssemblyViewService } from './assembly-view-service.ts'

/** 采集进程向 HTTP 暴露的只读事件类型浏览能力。 */
export interface EventTypeBrowser {
  browse(
    connection: DeviceConnectionLike,
    options: DeviceEventTypeBrowseOptions,
  ): Promise<DeviceEventTypeNode>
}

export const EVENT_TYPE_BROWSER: unique symbol = Symbol.for('zjarlin.iot.event-type-browser')

@Single()
export class EventTypeBrowseService {
  constructor(@inject(AssemblyViewService) private readonly views: AssemblyViewService) {}

  async browse(
    kind: AssemblyOwnerKind,
    id: string,
    tenantId: string | null,
    connectionId: string,
    options: DeviceEventTypeBrowseOptions,
  ): Promise<DeviceEventTypeNode> {
    const requested = connectionId.trim()
    if (requested === '') throw platformError('validation', '事件连接不能为空')
    const view = await this.views.view(kind, id, tenantId)
    const connection = view.configuration.connections.find(
      (item) => item.id === requested || item.name === requested,
    )
    if (connection === undefined) throw platformError('validation', '事件连接不存在')
    const protocol = String(connection.driverId || connection.protocolCode).trim().toLowerCase()
    const code = String(connection.protocolCode).trim().toLowerCase()
    if (protocol !== 'opcua' && code !== 'opcua') {
      throw platformError('validation', '只有 OPC UA 连接支持浏览事件类型')
    }
    const browser = getServiceOptional<EventTypeBrowser>(EVENT_TYPE_BROWSER)
    if (browser === undefined) {
      throw platformError('conflict', '设备运行时未启动，无法浏览事件类型')
    }
    try {
      return await browser.browse(connection, options)
    } catch (error) {
      if (isDeviceEventConfigurationError(error)) throw platformError('validation', error.message)
      throw platformError('conflict', `浏览事件类型失败：${messageOf(error)}`)
    }
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
