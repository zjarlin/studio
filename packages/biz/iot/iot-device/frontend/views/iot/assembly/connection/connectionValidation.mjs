/**
 * 连接草稿的保存前校验。
 *
 * 名称和地址字符串都要非空；网络协议还要求能解析出合法主机与端口，
 * 串口协议要求设备名已填（斜杠的地址等于没填）。提取成纯函数，是为了让
 * 「接入」页和连接向导共用同一套判定，不出现一处能存、另一处不能存。
 */
import { validConnectionAddress, validNetworkEndpoint } from './connectionEndpoint.ts'

/** 需要额外校验 TCP 端点的协议。 */
export const TCP_PROTOCOLS = ['modbus-tcp', 'modbus-strict']

/**
 * 这条连接是不是走 TCP 端点。
 *
 * `-over-tcp` 那一族变体（`dlt645-over-tcp` / `cjt188-over-tcp` / `modbus-rtu-over-tcp`）
 * 是独立驱动，判据与 `modbus-tcp` 一样是「主机 + 端口」，不能因为它们不在这张常量表里
 * 就退化成「只判非空」—— 那样 `dlt645-over-tcp://` 能存，后端建链时才失败。
 */
export function requiresNetworkEndpoint(code) {
  return TCP_PROTOCOLS.includes(code) || /-over-tcp$/u.test(String(code ?? ''))
}

/**
 * 需要校验「串口设备名已填」的协议。
 *
 * 只列**纯串口**驱动：`*-over-tcp` 变体是另一条驱动（`dlt645-over-tcp`），
 * 走的是上面那条主机/端口判据，不在这里。
 */
export const SERIAL_PROTOCOLS = ['modbus-rtu', 'modbus-ascii', 'dlt645', 'cjt188']

/** 找到第一条不合法连接；全部合法时返回 undefined。 */
export function invalidConnection(connections = []) {
  return (connections || []).find((item) => {
    const address = String(item?.connectionString ?? '').trim()
    return (
      !String(item?.name ?? '').trim() ||
      !address ||
      (requiresNetworkEndpoint(item?.protocolCode) && !validNetworkEndpoint(address)) ||
      // 串口连接存成 `dlt645://`（只有协议、没有设备名）时后端建链必然失败，
      // 但地址字符串非空 —— 只判非空会让这种连接一路存进库。
      (SERIAL_PROTOCOLS.includes(item?.protocolCode) && !validConnectionAddress(address))
    )
  })
}

/**
 * 第一条不合法连接该用哪条文案。
 *
 * 串口连接里没有主机和端口，对 `dlt645` 说「请填 IP / 主机名和端口」，
 * 用户会在表单里找一个根本不存在的输入框。
 */
export function invalidConnectionMessageKey(connection) {
  return SERIAL_PROTOCOLS.includes(connection?.protocolCode)
    ? 'iotAssembly.invalidSerialEndpoint'
    : 'iotAssembly.invalidEndpoint'
}
