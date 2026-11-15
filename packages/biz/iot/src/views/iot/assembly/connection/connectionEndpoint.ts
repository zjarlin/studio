import type { DriverDescriptor } from '../shared/types'

export function networkEndpoint(address: string) {
  const match = /^([^/?#]+:\/\/)(\[[^\]]*\]|[^:/?#@]*)(?::(\d*))?((?:\/[^?#]*)?)(\?[^#]*)?$/.exec(
    address
  )
  if (!match || match[1].includes(':serial://')) return undefined
  return {
    prefix: match[1],
    host: match[2],
    port: match[3] ? Number(match[3]) : undefined,
    path: match[4],
    query: match[5] || ''
  }
}

export function setNetworkEndpoint(address: string, host: string, port?: number) {
  const endpoint = networkEndpoint(address)
  if (!endpoint) return address
  const hostname = host.trim()
  const authority = hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname
  return `${endpoint.prefix}${authority}${port === undefined ? '' : `:${port}`}${endpoint.path}${endpoint.query}`
}

export function validConnectionAddress(address: string) {
  const serial = /^([^/?#]+:serial:\/\/)([^?]*)(?:\?.*)?$/.exec(address)
  if (serial) return !!serial[2].trim()
  const endpoint = networkEndpoint(address)
  if (!endpoint) return false
  return (
    !!endpoint.host &&
    !/[\s/?#@]/.test(endpoint.host) &&
    (endpoint.port === undefined ||
      (Number.isInteger(endpoint.port) && endpoint.port > 0 && endpoint.port <= 65535))
  )
}

/** 示例只提供协议格式与默认参数，现场端点和认证信息必须由用户填写。 */
export function connectionDraft(driver: DriverDescriptor) {
  const example = driver.connectionExample || ''
  const at = example.indexOf('?')
  const base = at < 0 ? example : example.slice(0, at)
  const query = new URLSearchParams(at < 0 ? '' : example.slice(at + 1))
  const keys: string[] = []
  query.forEach((_value, key) => keys.push(key))
  for (const key of keys) {
    if (
      /username|password|client.?id|token|secret/i.test(key) ||
      driver.options.some((option) => option.name === key && option.secret)
    )
      query.delete(key)
  }
  const endpoint = networkEndpoint(base)
  const address = base.includes(':serial://')
    ? base.slice(0, base.indexOf('://') + 3)
    : endpoint
      ? setNetworkEndpoint(base, '', endpoint.port)
      : base.replace(/(:\/\/)[^/]+/, '$1')
  return query.size ? `${address}?${query}` : address
}

export function changeTransport(address: string, transport: string) {
  const marker = address.indexOf('://')
  if (marker < 0) return address
  const schemes = address.slice(0, marker).split(':')
  const serial = schemes.at(-1) === 'serial'
  if (schemes.length === 1) schemes.push(transport)
  else schemes[schemes.length - 1] = transport
  const suffix = serial || transport === 'serial' ? '' : address.slice(marker + 3).split('?')[0]
  const query = address.includes('?') ? address.slice(address.indexOf('?')) : ''
  return `${schemes.join(':')}://${suffix}${query}`
}
