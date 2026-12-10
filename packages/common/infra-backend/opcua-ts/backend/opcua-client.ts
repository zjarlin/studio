/** OPC UA 协议客户端：按 driverId `opcua` 匹配，创建独立会话。 */
import type { DeviceClient, DeviceConnectionLike, DeviceSession } from '@zjarlin/device-client-ts/shared'
import type { OpcUaCertificateStore } from '../shared/certificate-store.ts'
import { OpcUaSession } from './opcua-session.ts'

/** `certificateStore` 由宿主注入（加密凭证读写）；不注入时 cert:// 引用在建链时明确报错。 */
export function createOpcUaDeviceClient(certificateStore?: OpcUaCertificateStore): DeviceClient {
  return {
    driverIds: ['opcua'],
    supportsInvoke: true,
    supportsEvents: true,
    supportsEventTypeBrowse: true,
    createSession(connection: DeviceConnectionLike, timeoutMs: number): DeviceSession {
      return new OpcUaSession(connection, timeoutMs, certificateStore)
    },
  }
}
