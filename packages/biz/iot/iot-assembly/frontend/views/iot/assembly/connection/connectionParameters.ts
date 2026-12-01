/**
 * 串口表单的字段与默认值。
 *
 * 键名用**库里的规范名**（`plc4x-ts` 的 `transportParametersOf()` 与驱动
 * `connectionParameters` 声明的就是这些），不是 Kotlin 时期的 `serial.baud-rate` 那一套。
 * 两套键名同时可读（见 {@link parameterAliases}），但**只写规范名**：否则同一条连接里
 * `serial.baud-rate=9600` 与界面新填的 `baud-rate=19200` 会并存，读哪一个是运气。
 */
export const serialDefaults = {
  'baud-rate': 9600,
  'data-bits': 8,
  'stop-bits': 1,
  parity: 'none',
  'unit-id': 1
} as const

export type ConnectionParameter = keyof typeof serialDefaults

/**
 * 规范名 → 存量写法。读的时候按顺序找，写的时候只用规范名并把旧键删掉。
 *
 * 这些键都进过数据库（Kotlin 侧 `serial.baud-rate`、平台早期的 `default-unit-identifier`），
 * 只写规范名而读不到旧值，症状是「打开老连接，波特率显示 9600，实际存的是 19200」。
 */
const parameterAliases: Readonly<Record<string, readonly string[]>> = {
  'baud-rate': ['serial.baud-rate'],
  'data-bits': ['serial.data-bits'],
  'stop-bits': ['serial.stop-bits'],
  parity: ['serial.parity'],
  // `station` **故意不收**：它只对 Modbus 是 `unit-id` 的别名，而对三菱 / FINS 是
  // 该协议自己的规范参数名。收进来会让 MC 连接里的 `station` 被当成 Modbus 从站地址，
  // 页面上的「从站地址」框凭空冒出一个三菱站号。库侧（`parsePlcUri`）仍按协议判定，
  // 这里只服务界面显示，宁可少认一个别名。
  'unit-id': ['default-unit-identifier', 'unit-identifier', 'unitid', 'slave-id', 'slave'],
  'byte-order': ['default-payload-byte-order', 'format'],
}

function splitAddress(address: string) {
  const queryStart = address.indexOf('?')
  return {
    base: queryStart < 0 ? address : address.slice(0, queryStart),
    options: new URLSearchParams(queryStart < 0 ? '' : address.slice(queryStart + 1))
  }
}

/**
 * 三种写法都要认：
 * - 存量式 `modbus-rtu:serial:///dev/ttyUSB0`（协议 + 传输两段）；
 * - 规范式 `modbus-rtu:///dev/ttyUSB0`（没有 authority，三斜杠）；
 * - Windows 的 `modbus-rtu://COM3`（authority 位就是设备名，PLC4X 同形）。
 *
 * 只认 `:serial://` 会让新建的连接（草稿来自库里的规范示例）拿不到串口表单：
 * 用户在界面上根本填不了波特率。
 *
 * 串口协议判定不在这里做：调用方（`ConnectionOptions` / `ModbusConnectionParameters`）
 * 已经先按 `protocolCode` 筛过 `modbus-rtu` / `modbus-ascii`，这里只回答「地址长什么样」。
 * 因此 `modbus-tcp://COM3` 这种错地址会落到串口分支，但那条连接根本不会问到本函数。
 */
export function isSerialConnection(address: string) {
  const { base } = splitAddress(address)
  if (base.includes(':serial://')) return true
  if (/^[A-Za-z][\w.-]*:\/\/\//u.test(base)) return true
  return /^[A-Za-z][\w.-]*:\/\/COM\d+$/iu.test(base)
}

/**
 * 地址里的串口设备名，按 **serialport 要的写法** 显示。
 *
 * 三种地址写法给出的「设备名部分」并不一样，显示值必须收敛成同一个：
 * `modbus-rtu:///dev/ttyUSB0` → `/dev/ttyUSB0`（Unix 绝对路径保留斜杠）、
 * `modbus-rtu://COM3` 与 `modbus-rtu:///COM3` → `COM3`。
 *
 * 只去掉「Linux 路径前那个多余斜杠」会让用户在串口框里看到 `dev/ttyUSB0`，
 * 一眼以为设备名配错了；反过来给 Windows 补斜杠会得到 `/COM3`，那是另一台设备。
 */
export function serialPort(address: string) {
  const { base } = splitAddress(address)
  const marker = base.includes(':serial://') ? ':serial://' : '://'
  const start = base.indexOf(marker)
  if (start < 0) {
    return ''
  }
  const port = base.slice(start + marker.length)
  // 手写地址尚未完成转义时，继续显示原值，避免中断表单渲染。
  let decoded = port
  try {
    decoded = decodeURIComponent(port)
  } catch {
    decoded = port
  }
  // 只有斜杠 = 草稿还没填设备：返回空串，输入框才能显示占位提示而不是一个 `/`。
  if (/^\/*$/u.test(decoded)) return ''
  const windows = /^\/?(COM\d+)$/iu.exec(decoded)
  return windows === null ? decoded : windows[1]!
}

/** 读参数：先按规范名找，再按存量写法找，都没有才回落到默认值。 */
export function connectionParameter(address: string, key: ConnectionParameter) {
  const { options } = splitAddress(address)
  const canonical = options.get(key)
  if (canonical !== null) return canonical
  for (const alias of parameterAliases[key] ?? []) {
    const legacy = options.get(alias)
    if (legacy !== null) return legacy
  }
  return serialDefaults[key]
}

/**
 * 写参数：**只写规范名**，并把该参数的存量写法一并删掉。
 *
 * 不删旧键就会同时存在 `serial.baud-rate=9600` 与 `baud-rate=19200`；
 * 后端按「规范名优先」读，但别的地方（例如按字面查 `serial.baud-rate` 的旧代码、
 * 运维肉眼比对）看到的是另一个值 —— 这种「两个值都像真的」最难查。
 */
export function updateConnectionParameter(address: string, key: ConnectionParameter, value: string | number) {
  let next = updateConnectionOption(address, key, value)
  for (const alias of parameterAliases[key] ?? []) {
    next = updateConnectionOption(next, alias, undefined)
  }
  return next
}

/**
 * 读任意键（不限于串口表单那五个）；认别名、**不**回落到默认值。
 *
 * 双向都要通：调用方可能按规范名问（`unit-id`），也可能按存量名问
 * （`default-unit-identifier`、`serial.baud-rate`）。问哪一个都必须得到同一个值 ——
 * 否则「页面显示 7、后端按 1 采」这类分歧会一直存在到现场。
 */
export function connectionOption(address: string, key: string) {
  const { options } = splitAddress(address)
  const group = parameterGroupOf(key)
  for (const name of group) {
    const value = options.get(name)
    if (value !== null) return value
  }
  return null
}

/** 一个参数的「规范名 + 全部别名」，按规范名优先。没有别名表时只有自己。 */
function parameterGroupOf(key: string): readonly string[] {
  const canonicalOfAlias = Object.entries(parameterAliases).find(([, aliases]) =>
    aliases.includes(key)
  )?.[0]
  const canonical = canonicalOfAlias ?? key
  return [canonical, ...(parameterAliases[canonical] ?? [])]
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

/**
 * 写回串口设备名。
 *
 * 斜杠的数量由**用户填的内容**决定，不由旧地址决定：
 * - `/dev/ttyUSB0` 这种绝对路径必须落成三斜杠（`modbus-rtu:///dev/ttyUSB0`），
 *   两斜杠会被 `new URL` 解析成 `host=dev, path=/ttyUSB0`，串口层拿到的是错的设备名；
 * - `COM3` 这种 Windows 设备名两斜杠就够（`modbus-rtu://COM3`），多补一条会让用户在
 *   地址栏里看到自己刚填的值被改写成另一个形状。
 *
 * 空值落成 `protocol://`：既不是 `protocol:///`（那是一个空路径），也不是留着旧设备名。
 */
export function updateSerialPort(address: string, port: string) {
  const { base } = splitAddress(address)
  const marker = base.includes(':serial://') ? ':serial://' : '://'
  const start = base.indexOf(marker)
  if (start < 0) {
    return address
  }
  const head = base.slice(0, start + marker.length)
  const query = address.slice(base.length)
  const trimmed = port.trim()
  // 设备名里的 URI 分隔符要转义，否则 `?` 之后的查询参数会被截断。
  const name = encodeURI(trimmed.replace(/^\/+/, '')).replaceAll('?', '%3F').replaceAll('#', '%23')
  if (name === '') return `${head}${query}`
  // 斜杠按「填的是什么」决定：Windows 设备名（`COM3`）**不能**带斜杠 ——
  // `modbus-rtu:///COM3` 虽然也能解析，但与用户填的值形状不符，看起来像被改过；
  // 绝对路径必须有；其余沿用旧地址的形状，避免每敲一次字就重写一遍前缀。
  const rest = base.slice(start + marker.length)
  const windows = /^COM\d+$/iu.test(trimmed)
  const slash = windows ? '' : trimmed.startsWith('/') || rest.startsWith('/') ? '/' : ''
  return `${head}${slash}${name}${query}`
}

