/**
 * 连接地址（PLC4X 风格 URI）在界面上的拆分与拼装。
 *
 * 地址有两种写法，**都要能编辑**：
 *
 * | 写法 | 例子 | 传输 |
 * | --- | --- | --- |
 * | 规范式 | `modbus-tcp://10.0.0.5:502`、`siemens-s7://10.0.0.5:102` | 由驱动决定，地址里不写 |
 * | 存量式 | `modbus-tcp:tcp://10.0.0.5:502`、`s7:cotp://…` | scheme 第二段就是传输 |
 *
 * 上一版只认 `协议:tcp://`（用 `:serial://` 做串口判据、用 `:tcp://` 判网络），
 * 于是库里规范式的示例在界面上**没有主机/端口输入框**，用户只能去「高级」里手写。
 *
 * 串口的判定与拆分统一走 `connectionParameters.ts`（`isSerialConnection` /
 * `serialPort` / `updateSerialPort`），本文件不再写第二份 —— 两份判据各写一遍，
 * 必然在某个写法上分叉（`//COM3` / `///COM3` 就是这么丢的）。
 */
import type { DriverDescriptor } from '../shared/types'
import { isSerialConnection } from './connectionParameters.ts'

/**
 * 网络地址拆成「前缀 + host + port + path + query」，前缀原样保留（含 `:tcp://`）。
 *
 * **不判串口**：`modbus-rtu://COM3` 与 `modbus-tcp://COM3` 在字符串上一模一样，
 * 「这是不是串口」只有协议知道。界面按驱动的 `transports` 决定要不要渲染主机/端口
 * （见 `ConnectionEndpointFields` 的 `networkable`），这里只做语法拆分。
 * 唯一能自证是串口的两种形状（`协议:serial://` 与 `协议:///路径`）在此不成立：
 * 前者带 `:serial` 段，后者是三斜杠、没有 authority，两头都会拆出 `host === ''`。
 */
export function networkEndpoint(address: string) {
  const { base, query } = splitQuery(address)
  const marker = base.indexOf('://')
  if (marker < 0) return undefined
  const prefix = base.slice(0, marker + 3)
  // `s7:cotp://` 的传输段叫 cotp，`modbus-rtu:serial://` 叫 serial —— 后者不是网络地址。
  if (/:serial:\/\/$/u.test(prefix)) return undefined
  const authority = base.slice(marker + 3)
  // fragment 也要接住：某些地址把它当路径分隔（`coap://h:5683/sensor#/value`）。
  // 不吃它的话整条地址会被判成「不像网络地址」，主机框消失，用户只能去「高级」手写。
  const match = /^(\[[^\]]*\]|[^:/?#@]*)(?::(\d*))?((?:\/[^?#]*)?)(#[^?]*)?$/u.exec(authority)
  if (!match) return undefined
  return {
    prefix,
    host: match[1] ?? '',
    port: match[2] ? Number(match[2]) : undefined,
    path: `${match[3] ?? ''}${match[4] ?? ''}`,
    query
  }
}

/** 换主机/端口：前缀、路径与查询参数逐字保留，只换 authority。 */
export function setNetworkEndpoint(address: string, host: string, port?: number) {
  const endpoint = networkEndpoint(address)
  if (!endpoint) return address
  const hostname = host.trim()
  // IPv6 必须带方括号，否则 `::1:502` 会被当成「主机 `::1` 的 502 端口」以外的另一种拆法。
  const authority = hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname
  return `${endpoint.prefix}${authority}${port === undefined ? '' : `:${port}`}${endpoint.path}${endpoint.query}`
}

/**
 * 保存前校验：串口要设备名，网络要「主机 + 合法端口」。
 *
 * 只校验**语法**：能不能连上由后端建链决定。这里放行的形状必须与
 * `parsePlcUri()` 一致，否则会出现「界面说合法、保存后建链报配置错误」。
 */
export function validConnectionAddress(address: string) {
  if (address.trim() === '') return false
  const { base } = splitQuery(address)
  if (isSerialConnection(base)) {
    // 只有斜杠 = 设备名还没填。
    return !/^\/+$/u.test(base.slice(base.indexOf('://') + 3))
  }
  return validNetworkEndpoint(address)
}

/**
 * 网络地址是否可保存：必须有主机，端口可省（省了走驱动默认）。
 *
 * 单独导出是因为「协议已知是 TCP」的那几处（`ModbusTcpParameters`、保存前校验的
 * `TCP_PROTOCOLS` 分支）不需要串口分支，而 `validConnectionAddress` 要按地址形状
 * 自己判 —— 一个函数两种用法会把「串口地址被判成网络地址」这类错留到运行期。
 */
export function validNetworkEndpoint(address: string) {
  const endpoint = networkEndpoint(address)
  if (!endpoint) return false
  return (
    !!endpoint.host &&
    !/[\s/?#@]/.test(endpoint.host) &&
    (endpoint.port === undefined ||
      (Number.isInteger(endpoint.port) && endpoint.port > 0 && endpoint.port <= 65535))
  )
}

/**
 * 按驱动示例生成草稿：**保留协议与默认参数，清掉现场目标与凭据**。
 *
 * 示例里的 `127.0.0.1:502` 是库自己的写法，直接带进草稿会让用户以为「保存就能采」；
 * `username` / `password` 这类键即便示例里有占位值也必须删掉（不能把示例口令写进数据库）。
 */
export function connectionDraft(driver: DriverDescriptor) {
  const example = driver.connectionExample || ''
  const { base, query: queryText } = splitQuery(example)
  const query = new URLSearchParams(queryText === '' ? '' : queryText.slice(1))
  for (const key of [...query.keys()]) {
    if (
      /username|password|client.?id|token|secret/i.test(key) ||
      driver.options.some((option) => option.name === key && option.secret)
    )
      query.delete(key)
  }
  const address = isSerialConnection(base)
    ? // 串口保留「协议 + 斜杠」的形状，让用户直接填设备名。
      base.slice(0, base.indexOf('://') + 3)
    : (() => {
        const endpoint = networkEndpoint(base)
        // 网络协议：清空主机，端口留着（502 / 102 / 6000 是协议默认值，重填时省一次输入）。
        return endpoint ? setNetworkEndpoint(base, '', endpoint.port) : base
      })()
  return query.size ? `${address}?${query}` : address
}

/**
 * 切换传输。
 *
 * 规范式（`modbus-tcp://…`）**没有传输段**：给它在 scheme 后面补一段会把它变成
 * 存量式（`modbus-tcp:tcp://…`）。对界面来说这是「切了个下拉，地址写法换了一套」，
 * 用户下次看日志会对不上。所以：规范式保持规范式，只有存量式才改第二段。
 */
export function changeTransport(address: string, transport: string) {
  const marker = address.indexOf('://')
  if (marker < 0) return address
  const schemes = address.slice(0, marker).split(':')
  const query = address.includes('?') ? address.slice(address.indexOf('?')) : ''
  if (schemes.length === 1) {
    // 规范式：传输由驱动决定，只可能因为「串口 ↔ 网络」跨界而换目标形状。
    // tcp ↔ udp 不跨界（都是主机 + 端口），保留 authority —— 否则用户只是把
    // FINS 从 TCP 换成 UDP，填好的 IP 就被清掉了。
    const authority = address.slice(marker + 3, address.length - query.length)
    const crossing = isSerialConnection(address) !== (transport === 'serial')
    return `${address.slice(0, marker + 3)}${crossing ? '' : authority}${query}`
  }
  const serial = schemes.at(-1) === 'serial'
  schemes[schemes.length - 1] = transport
  const suffix = serial || transport === 'serial' ? '' : address.slice(marker + 3).split('?')[0]
  return `${schemes.join(':')}://${suffix}${query}`
}

/** 拆 base / query，两处都要用；`query` 保留前导 `?`，便于原样拼回。 */
function splitQuery(address: string) {
  const at = address.indexOf('?')
  return {
    base: at < 0 ? address : address.slice(0, at),
    query: at < 0 ? '' : address.slice(at)
  }
}
