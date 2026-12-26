/** OPC UA 协议客户端：按 driverId `opcua` 匹配，创建独立会话。 */
import type { DeviceClient, DeviceConnectionLike, DeviceSession } from '../../shared/device/index.ts'
import type { OpcUaCertificateStore } from '../../shared/opcua/certificate-store.ts'
import { OpcUaSession } from './opcua-session.ts'

let activeCertificateStore: OpcUaCertificateStore | undefined

/** 最近一次宿主注入的证书库。`opc.tcp` 客户端复用它，不另开一套入口。 */
export function opcUaCertificateStore(): OpcUaCertificateStore | undefined {
  return activeCertificateStore
}

/** `certificateStore` 由宿主注入（加密凭证读写）；不注入时 cert:// 引用在建链时明确报错。 */
export function createOpcUaDeviceClient(certificateStore?: OpcUaCertificateStore): DeviceClient {
  if (certificateStore !== undefined) activeCertificateStore = certificateStore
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
