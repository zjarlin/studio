export const serialDefaults = {
  'serial.baud-rate': 9600,
  'serial.data-bits': 8,
  'serial.stop-bits': 1,
  'serial.parity': 'none',
  'default-unit-identifier': 1
} as const

export type ConnectionParameter = keyof typeof serialDefaults

function splitAddress(address: string) {
  const queryStart = address.indexOf('?')
  return {
    base: queryStart < 0 ? address : address.slice(0, queryStart),
    options: new URLSearchParams(queryStart < 0 ? '' : address.slice(queryStart + 1))
  }
}

export function isSerialConnection(address: string) {
  return splitAddress(address).base.includes(':serial://')
}

export function serialPort(address: string) {
  const { base } = splitAddress(address)
  const marker = ':serial://'
  const start = base.indexOf(marker)
  if (start < 0) {
    return ''
  }
  const port = base.slice(start + marker.length)
  // 手写地址尚未完成转义时，继续显示原值，避免中断表单渲染。
  try {
    return decodeURIComponent(port)
  } catch {
    return port
  }
}

export function connectionParameter(address: string, key: ConnectionParameter) {
  return splitAddress(address).options.get(key) ?? serialDefaults[key]
}

export function updateConnectionParameter(address: string, key: ConnectionParameter, value: string | number) {
  return updateConnectionOption(address, key, value)
}

export function connectionOption(address: string, key: string) {
  return splitAddress(address).options.get(key)
}

export function connectionTransport(address: string) {
  const schemeEnd = splitAddress(address).base.indexOf('://')
  if (schemeEnd < 0) {
    return undefined
  }
  const schemes = address.slice(0, schemeEnd).split(':')
  if (schemes[0] === 'opc.tcp') {
    return 'tcp'
  }
  return schemes.length > 1 ? schemes.at(-1) : undefined
}

export function updateConnectionOption(address: string, key: string, value: string | number | boolean | undefined) {
  const { base, options } = splitAddress(address)
  if (value === undefined || value === '') {
    options.delete(key)
  } else {
    options.set(key, String(value))
  }
  const query = options.toString()
  return query ? `${base}?${query}` : base
}

export function updateSerialPort(address: string, port: string) {
  const { base } = splitAddress(address)
  const marker = ':serial://'
  const start = base.indexOf(marker)
  if (start < 0) {
    return address
  }
  // 保留原查询参数，串口名中的 URI 分隔符需要转义。
  const encodedPort = encodeURI(port).replaceAll('?', '%3F').replaceAll('#', '%23')
  return `${base.slice(0, start + marker.length)}${encodedPort}${address.slice(base.length)}`
}

export function tcpEndpoint(address: string) {
  const { base } = splitAddress(address)
  const match = /^(.*:tcp:\/\/)(\[[^\]]*\]|[^:/?#]*)(?::(\d*))?$/.exec(base)
  if (!match) return undefined
  return { prefix: match[1], host: match[2], port: Number(match[3] || 502) }
}

export function updateTcpEndpoint(address: string, host: string, port: number) {
  const endpoint = tcpEndpoint(address)
  if (!endpoint) return address
  const { base } = splitAddress(address)
  return `${endpoint.prefix}${host.trim()}:${port}${address.slice(base.length)}`
}

export function validTcpEndpoint(address: string) {
  const endpoint = tcpEndpoint(address)
  return !!endpoint && !!endpoint.host && !/[\s/?#@]/.test(endpoint.host) &&
    Number.isInteger(endpoint.port) && endpoint.port > 0 && endpoint.port <= 65535
}
