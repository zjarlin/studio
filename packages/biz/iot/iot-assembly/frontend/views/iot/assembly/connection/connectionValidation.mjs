/**
 * 连接草稿的保存前校验。
 *
 * 名称和地址字符串都要非空；Modbus TCP / 严格帧校验还要求能解析出合法主机与端口。
 * 提取成纯函数，是为了让「接入」页和连接向导共用同一套判定，不出现一处能存、另一处不能存。
 */
import { validNetworkEndpoint } from './connectionEndpoint.ts'

/** 需要额外校验 TCP 端点的协议。 */
export const TCP_PROTOCOLS = ['modbus-tcp', 'modbus-strict']

/** 找到第一条不合法连接；全部合法时返回 undefined。 */
export function invalidConnection(connections = []) {
  return (connections || []).find(
    (item) =>
      !String(item?.name ?? '').trim() ||
      !String(item?.connectionString ?? '').trim() ||
      (TCP_PROTOCOLS.includes(item?.protocolCode) && !validNetworkEndpoint(item.connectionString))
  )
}
