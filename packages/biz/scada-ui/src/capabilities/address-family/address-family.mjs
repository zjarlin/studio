// IPv6 支持（白皮书 §5.4.4）：各模块与对外接口支持 IPv6，与 IPv4 双栈互通。
// 内核负责地址族的识别、规范化、比较与双栈监听编排；纯计算，不接触 DOM、网络与后端。

/** 地址族：IPv4、IPv6、IPv6 中内嵌的 IPv4（IPv4-mapped，::ffff:a.b.c.d）。 */
export const ADDRESS_FAMILIES = { IPV4: 'IPv4', IPV6: 'IPv6', IPV4_MAPPED: 'IPv4Mapped' }

/** 地址作用域：环回、链路本地、唯一本地、组播、全球单播。 */
export const ADDRESS_SCOPES = {
  LOOPBACK: 'LOOPBACK',
  LINK_LOCAL: 'LINK_LOCAL',
  UNIQUE_LOCAL: 'UNIQUE_LOCAL',
  MULTICAST: 'MULTICAST',
  GLOBAL: 'GLOBAL'
}

const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/

/** 解析 IPv4 为四段 0..255 的十进制；非法返回 null。 */
export function parseIpv4(text) {
  if (typeof text !== 'string') return null
  const match = IPV4_PATTERN.exec(text.trim())
  if (!match) return null
  const parts = match.slice(1).map((value) => Number(value))
  if (parts.some((value) => value > 255)) return null
  return parts
}

/**
 * 解析 IPv6。支持压缩写法（::）、IPv4 结尾（::ffff:192.168.0.1）与完整 8 组。
 * @returns { groups: number[], mapped: number[] | null } 或 null；groups 恒为 8 组。
 */
export function parseIpv6(text) {
  if (typeof text !== 'string') return null
  let value = text.trim()
  if (!value.includes(':')) return null
  // 剥离接口标识（如 fe80::1%eth0）。
  const zoneIndex = value.indexOf('%')
  if (zoneIndex >= 0) value = value.slice(0, zoneIndex)

  let mapped = null
  // IPv4 结尾：取最后一段作为 IPv4 处理，并折算为两组十六进制并入 IPv6。
  const lastColon = value.lastIndexOf(':')
  const tail = value.slice(lastColon + 1)
  const ipv4Tail = parseIpv4(tail)
  if (ipv4Tail) {
    mapped = ipv4Tail
    const high = ((ipv4Tail[0] << 8) + ipv4Tail[1]).toString(16)
    const low = ((ipv4Tail[2] << 8) + ipv4Tail[3]).toString(16)
    value = value.slice(0, lastColon + 1) + `${high}:${low}`
  }

  const doubleColon = value.indexOf('::')
  let head
  let tailGroups
  if (doubleColon >= 0) {
    if (value.indexOf('::', doubleColon + 1) >= 0) return null // 只允许一个 ::
    head = value.slice(0, doubleColon)
    tailGroups = value.slice(doubleColon + 2)
  } else {
    head = value
    tailGroups = null
  }

  const parseGroups = (segment) => {
    if (segment === '') return []
    return segment.split(':').map((group) => {
      if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return NaN
      return parseInt(group, 16)
    })
  }

  const headGroups = parseGroups(head)
  if (headGroups.some(Number.isNaN)) return null
  let all
  if (tailGroups === null) {
    all = headGroups
  } else {
    const tailList = parseGroups(tailGroups)
    if (tailList.some(Number.isNaN)) return null
    const missing = 8 - headGroups.length - tailList.length
    if (missing < 0) return null
    all = [...headGroups, ...Array(missing).fill(0), ...tailList]
  }
  if (all.length !== 8) return null
  return { groups: all, mapped }
}

/** 判断地址族；无法识别时抛出。 */
export function familyOf(text) {
  const parsed = parseIpv6(text)
  if (parsed) {
    if (parsed.mapped) return ADDRESS_FAMILIES.IPV4_MAPPED
    // ::ffff:0:0/96 之外，前 5 组为 0 且第 6 组为 ffff 的写法也视为内嵌 IPv4。
    const [a, b, c, d, e, f] = parsed.groups
    if (a === 0 && b === 0 && c === 0 && d === 0 && e === 0 && f === 0xffff) return ADDRESS_FAMILIES.IPV4_MAPPED
    return ADDRESS_FAMILIES.IPV6
  }
  if (parseIpv4(text)) return ADDRESS_FAMILIES.IPV4
  throw new Error(`无法识别的地址：${text}`)
}

/** 规范化为标准文本形式（IPv6 压缩零段、小写十六进制）。 */
export function normalizeAddress(text) {
  const ipv4 = parseIpv4(text)
  if (ipv4) return ipv4.join('.')
  const parsed = parseIpv6(text)
  if (!parsed) throw new Error(`无法识别的地址：${text}`)
  // IPv4 内嵌：前 5 组为 0、第 6 组为 ffff 时，规范化为 ::ffff:a.b.c.d。
  if (parsed.mapped) {
    const [a, b, c, d, e, f] = parsed.groups
    if (a === 0 && b === 0 && c === 0 && d === 0 && e === 0 && f === 0xffff) {
      return `::ffff:${parsed.mapped.join('.')}`
    }
  }
  const groups = parsed.groups.map((group) => group.toString(16))
  // 找到最长的一段连续零，压缩为 ::（RFC 5952：长度相同时取最前）。
  let bestStart = -1
  let bestLength = 0
  let currentStart = -1
  let currentLength = 0
  for (let index = 0; index < groups.length; index += 1) {
    if (groups[index] === '0') {
      if (currentStart < 0) currentStart = index
      currentLength += 1
      if (currentLength > bestLength) {
        bestStart = currentStart
        bestLength = currentLength
      }
    } else {
      currentStart = -1
      currentLength = 0
    }
  }
  let result
  if (bestLength < 2) {
    result = groups.join(':')
  } else {
    const head = groups.slice(0, bestStart).join(':')
    const tail = groups.slice(bestStart + bestLength).join(':')
    result = `${head}::${tail}`
  }
  return result
}

/** 判定地址作用域（IPv4 与 IPv6 统一）。 */
export function scopeOf(text) {
  const ipv4 = parseIpv4(text)
  if (ipv4) {
    const value = addressToInt(ipv4)
    if (value >>> 24 === 127) return ADDRESS_SCOPES.LOOPBACK
    if (value >>> 24 === 224 || (value >>> 24 === 239)) return ADDRESS_SCOPES.MULTICAST
    if (value >>> 16 === 0xa9fe) return ADDRESS_SCOPES.LINK_LOCAL // 169.254.0.0/16
    if ((value >>> 24) === 10 || (value >>> 20) === 0xac1 || (value >>> 16) === 0xc0a8) return ADDRESS_SCOPES.UNIQUE_LOCAL
    return ADDRESS_SCOPES.GLOBAL
  }
  const parsed = parseIpv6(text)
  if (!parsed) throw new Error(`无法识别的地址：${text}`)
  const [first] = parsed.groups
  const allZeroExceptLast = parsed.groups.slice(0, 7).every((group) => group === 0)
  if (allZeroExceptLast && (parsed.groups[7] === 1 || parsed.groups[7] === 0)) return ADDRESS_SCOPES.LOOPBACK
  if ((first & 0xff00) === 0xff00) return ADDRESS_SCOPES.MULTICAST
  if ((first & 0xffc0) === 0xfe80) return ADDRESS_SCOPES.LINK_LOCAL
  if ((first & 0xfe00) === 0xfc00) return ADDRESS_SCOPES.UNIQUE_LOCAL
  return ADDRESS_SCOPES.GLOBAL
}

/**
 * 两个地址是否等价：按数值的 8 组 IPv6 形式比较，忽略书写形式（压缩、大小写、
 * IPv4 内嵌写法）。IPv4 会按其 IPv4-mapped 形式对齐后比较，因此
 * ::ffff:192.168.0.1 与 ::ffff:c0a8:1 等价。不同地址族之间不等价。
 */
export function equals(left, right) {
  const leftFamily = familyOf(left)
  const rightFamily = familyOf(right)
  if ((leftFamily === ADDRESS_FAMILIES.IPV4) !== (rightFamily === ADDRESS_FAMILIES.IPV4)) return false
  return toGroups(left).join(':') === toGroups(right).join(':')
}

function toGroups(text) {
  const ipv4 = parseIpv4(text)
  if (ipv4) return ipv4ToGroups(ipv4)
  const parsed = parseIpv6(text)
  if (!parsed) throw new Error(`无法识别的地址：${text}`)
  return parsed.mapped ? ipv4ToGroups(parsed.mapped) : parsed.groups
}

function ipv4ToGroups(parts) {
  return [0, 0, 0, 0, 0, 0xffff, (parts[0] << 8) + parts[1], (parts[2] << 8) + parts[3]]
}

/** 判断地址是否环回。 */
export function isLoopback(text) {
  return scopeOf(text) === ADDRESS_SCOPES.LOOPBACK
}

/** 把地址按 host:port 规则格式化；IPv6 必须加方括号。 */
export function formatHostPort(host, port) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`端口不在 0..65535：${port}`)
  const family = familyOf(host)
  const normalized = normalizeAddress(host)
  return family === ADDRESS_FAMILIES.IPV4 ? `${normalized}:${port}` : `[${normalized}]:${port}`
}

/** 解析 host:port，兼容带方括号的 IPv6。 */
export function parseHostPort(text) {
  const value = String(text ?? '').trim()
  const bracket = /^\[(.+)\]:(\d+)$/.exec(value)
  if (bracket) return { host: normalizeAddress(bracket[1]), port: Number(bracket[2]) }
  const simple = /^(.+):(\d+)$/.exec(value)
  if (simple && !simple[1].includes(':')) return { host: normalizeAddress(simple[1]), port: Number(simple[2]) }
  throw new Error(`无法解析 host:port：${text}`)
}

/**
 * 双栈监听计划：白皮书要求各模块与接口均支持 IPv6。
 * 单机同时监听 IPv6 与 IPv4（IPv6 双栈套接字默认接受 IPv4-mapped 连接），
 * 因此一个监听套接字即可覆盖两族；若显式要求独立套接字则分别给出。
 */
export function dualStackPlan(options = {}) {
  const port = Number(options.port ?? 0)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`端口不在 0..65535：${port}`)
  const v6Only = Boolean(options.v6Only)
  if (v6Only) {
    return {
      listeners: [
        { host: '::', port, family: ADDRESS_FAMILIES.IPV6, accepts: [ADDRESS_FAMILIES.IPV6] },
        { host: '0.0.0.0', port, family: ADDRESS_FAMILIES.IPV4, accepts: [ADDRESS_FAMILIES.IPV4] }
      ]
    }
  }
  return {
    listeners: [
      { host: '::', port, family: ADDRESS_FAMILIES.IPV6, accepts: [ADDRESS_FAMILIES.IPV6, ADDRESS_FAMILIES.IPV4_MAPPED] }
    ]
  }
}

function addressToInt(parts) {
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]
}
