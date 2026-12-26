/**
 * 连接串与链路参数。
 *
 * 写法沿用平台的「协议:传输://主机:端口?参数」：
 *
 * ```
 * iec-60870-5-104:tcp://10.0.0.9:2404?common-address=1&t1-ms=15000
 * ```
 *
 * 参数只接受标准里那几个（k / w / t0..t3）与公共地址，多写一个键就报错：
 * 104 的参数写错不会「稍微慢一点」，而是「总召唤永远等不到确认」，
 * 静默落默认值在现场极难查。时间参数既可以写毫秒（`t1-ms`），
 * 也可以按标准写秒（`t1`），两者同时出现按毫秒优先并报冲突。
 */

export interface Iec104Settings {
  readonly host: string
  readonly port: number
  /** 公共地址（ASDU 里的 CA，1..65535）。 */
  readonly commonAddress: number
  /** 发送窗口 k：未确认 I 帧上限。 */
  readonly k: number
  /** 接收窗口 w：收到多少帧必须确认。 */
  readonly w: number
  /** t0：建链超时。 */
  readonly connectTimeoutMs: number
  /** t1：发送后等确认的超时。 */
  readonly t1Ms: number
  /** t2：收到 I 帧后最迟确认时间。 */
  readonly t2Ms: number
  /** t3：空闲多久发 TESTFR。 */
  readonly t3Ms: number
  /** 命令回执等待上限（`command-timeout-ms`，缺省等于 t1）。 */
  readonly commandTimeoutMs: number
  /**
   * 遥控/设定值是否走「选择 → 执行」两阶段。
   *
   * 默认 true：标准要求能选的必须选，子站也会把「只执行不选择」当非法命令拒掉。
   * 少数只支持直接执行的装置（多为老 RTU）可以关掉，但那样就没有「先验证再动手」
   * 的保护 —— 一旦执行被拒，现场只会看到一个失败，不会知道是选择阶段就能查出来的问题。
   */
  readonly selectBeforeOperate: boolean
}

export class Iec104SettingsError extends Error {
  readonly code = 'INVALID_CONNECTION'

  constructor(message: string) {
    super(message)
    this.name = 'Iec104SettingsError'
  }
}

const DEFAULTS = {
  port: 2404,
  commonAddress: 1,
  k: 12,
  w: 8,
  connectTimeoutMs: 10_000,
  t1Ms: 15_000,
  t2Ms: 10_000,
  t3Ms: 20_000,
} as const

const KNOWN_KEYS = new Set([
  'common-address',
  'k',
  'w',
  't0-ms',
  't1-ms',
  't2-ms',
  't3-ms',
  't1',
  't2',
  't3',
  'select-before-operate',
  'command-timeout-ms',
])

function intOf(raw: string, key: string, min: number, max: number): number {
  if (!/^\d+$/u.test(raw.trim())) {
    throw new Iec104SettingsError(`连接参数 ${key} 必须是整数：${raw}`)
  }
  const value = Number(raw.trim())
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Iec104SettingsError(`连接参数 ${key} 必须在 ${min}..${max}：${raw}`)
  }
  return value
}

/** 拆 `[::1]:2404` / `10.0.0.9:2404` / `10.0.0.9`。 */
function authorityOf(authority: string): { host: string; port: number } {
  const trimmed = authority.replace(/\/+$/u, '')
  if (trimmed === '') {
    throw new Iec104SettingsError('连接串缺少主机（例如 iec-60870-5-104:tcp://10.0.0.9:2404）')
  }
  if (trimmed.startsWith('[')) {
    const end = trimmed.indexOf(']')
    if (end < 0) throw new Iec104SettingsError(`IPv6 地址缺少右方括号：${trimmed}`)
    const host = trimmed.slice(1, end)
    const rest = trimmed.slice(end + 1)
    const port = rest.startsWith(':') ? intOf(rest.slice(1), 'port', 1, 65535) : DEFAULTS.port
    return { host, port }
  }
  const colon = trimmed.lastIndexOf(':')
  if (colon < 0) return { host: trimmed, port: DEFAULTS.port }
  return { host: trimmed.slice(0, colon), port: intOf(trimmed.slice(colon + 1), 'port', 1, 65535) }
}

export function parseIec104Connection(connectionString: string, timeoutMs = 0): Iec104Settings {
  const text = connectionString.trim()
  const schemeEnd = text.indexOf('://')
  if (schemeEnd < 0) {
    throw new Iec104SettingsError(`连接串必须是 协议://主机:端口 形式：${connectionString}`)
  }
  const scheme = text.slice(0, schemeEnd)
  const transport = scheme.includes(':') ? (scheme.split(':').pop() ?? '') : ''
  if (transport !== '' && transport.toLowerCase() !== 'tcp') {
    throw new Iec104SettingsError(`104 只走 TCP，不认传输段 ${transport}`)
  }
  const rest = text.slice(schemeEnd + 3)
  const queryAt = rest.indexOf('?')
  const authority = queryAt < 0 ? rest : rest.slice(0, queryAt)
  const { host, port } = authorityOf(authority)

  const params = new Map<string, string>()
  if (queryAt >= 0) {
    for (const part of rest.slice(queryAt + 1).split('&')) {
      if (part === '') continue
      const eq = part.indexOf('=')
      if (eq < 0) throw new Iec104SettingsError(`连接参数缺少等号：${part}`)
      const key = decodeURIComponent(part.slice(0, eq)).toLowerCase()
      if (!KNOWN_KEYS.has(key)) {
        throw new Iec104SettingsError(`104 不接受连接参数 ${key}（可用：${[...KNOWN_KEYS].join(' / ')}）`)
      }
      if (params.has(key)) throw new Iec104SettingsError(`连接参数 ${key} 重复`)
      params.set(key, decodeURIComponent(part.slice(eq + 1)))
    }
  }

  const millis = (key: string, secondsKey: string, fallback: number): number => {
    const ms = params.get(key)
    const seconds = params.get(secondsKey)
    if (ms !== undefined && seconds !== undefined) {
      throw new Iec104SettingsError(`连接参数 ${key} 与 ${secondsKey} 只能写一个`)
    }
    if (ms !== undefined) return intOf(ms, key, 1, 86_400_000)
    if (seconds !== undefined) return intOf(seconds, secondsKey, 1, 86_400) * 1000
    return fallback
  }

  const k = params.has('k') ? intOf(params.get('k') ?? '', 'k', 1, 32767) : DEFAULTS.k
  const w = params.has('w') ? intOf(params.get('w') ?? '', 'w', 1, 32767) : DEFAULTS.w
  if (w > k) {
    // 标准要求 w ≤ k；w > k 时对端可能在确认前就被迫停发，表现为吞吐忽然掉到零。
    throw new Iec104SettingsError(`接收窗口 w 不能大于发送窗口 k：w=${w}, k=${k}`)
  }
  const t1Ms = millis('t1-ms', 't1', DEFAULTS.t1Ms)
  const t2Ms = millis('t2-ms', 't2', DEFAULTS.t2Ms)
  const t3Ms = millis('t3-ms', 't3', DEFAULTS.t3Ms)
  if (t2Ms >= t1Ms) {
    throw new Iec104SettingsError(`t2 必须小于 t1：t2=${t2Ms}ms, t1=${t1Ms}ms`)
  }
  if (t3Ms <= t1Ms) {
    throw new Iec104SettingsError(`t3 必须大于 t1：t3=${t3Ms}ms, t1=${t1Ms}ms`)
  }
  const connectTimeoutMs = params.has('t0-ms')
    ? intOf(params.get('t0-ms') ?? '', 't0-ms', 1, 600_000)
    : timeoutMs > 0
      ? Math.round(timeoutMs)
      : DEFAULTS.connectTimeoutMs

  const selectRaw = params.get('select-before-operate')
  let selectBeforeOperate = true
  if (selectRaw !== undefined) {
    const flag = selectRaw.trim().toLowerCase()
    if (flag === 'true' || flag === '1' || flag === 'yes') selectBeforeOperate = true
    else if (flag === 'false' || flag === '0' || flag === 'no') selectBeforeOperate = false
    else throw new Iec104SettingsError(`连接参数 select-before-operate 只接受 true/false：${selectRaw}`)
  }
  // 命令等待上限单独给一个键：t1 是链路级超时（15s 起），遥控现场常常要更久才回执。
  const commandTimeoutMs = params.has('command-timeout-ms')
    ? intOf(params.get('command-timeout-ms') ?? '', 'command-timeout-ms', 100, 600_000)
    : t1Ms

  return {
    host,
    port,
    commonAddress: params.has('common-address')
      ? intOf(params.get('common-address') ?? '', 'common-address', 1, 65535)
      : DEFAULTS.commonAddress,
    k,
    w,
    connectTimeoutMs,
    t1Ms,
    t2Ms,
    t3Ms,
    selectBeforeOperate,
    commandTimeoutMs,
  }
}

/**
 * 连接参数声明：给界面表单用的那一份。
 *
 * 默认值**直接取上面的 `DEFAULTS`**，理由与 plc4x 驱动声明相同：两处各写一份数字，
 * 就会出现「界面占位 15s、解析器缺省 10s」这种只有现场抓包才看得出的漂移。
 *
 * 为什么没有秒制 `t1` / `t2` / `t3`：解析器认它们（标准写法），但与 `t*-ms` 同时
 * 出现就判冲突。表单里两个都渲染，必然有人各填一个 —— 只留毫秒，秒制留给手写连接串。
 *
 * `command-timeout-ms` 不声明默认值：解析器的缺省是「等于 t1」，写死一个数字就与
 * t1 脱钩了；界面留空 = 跟随 t1。
 */
export interface Iec104ParameterSpec {
  /** 规范名（与连接串里的键逐字一致）。 */
  readonly name: string
  /** 中文标题，表单直接取。 */
  readonly title: string
  readonly kind: 'int' | 'bool'
  /** `undefined` 表示「不填就走解析器里的默认」。 */
  readonly default?: string | number | boolean
  readonly min?: number
  readonly max?: number
  readonly description?: string
}

export const IEC104_CONNECTION_PARAMETERS: readonly Iec104ParameterSpec[] = [
  {
    name: 'common-address',
    title: '公共地址（CA）',
    kind: 'int',
    default: DEFAULTS.commonAddress,
    min: 1,
    max: 65535,
    description: 'ASDU 里的公共地址；一条连接对应一个子站。',
  },
  {
    name: 'k',
    title: '发送窗口 k',
    kind: 'int',
    default: DEFAULTS.k,
    min: 1,
    max: 32767,
    description: '未确认 I 帧上限；超过就停发。',
  },
  {
    name: 'w',
    title: '接收窗口 w',
    kind: 'int',
    default: DEFAULTS.w,
    min: 1,
    max: 32767,
    description: '收到多少帧必须确认；标准要求 w ≤ k。',
  },
  {
    name: 't0-ms',
    title: '建链超时 t0（毫秒）',
    kind: 'int',
    default: DEFAULTS.connectTimeoutMs,
    min: 1,
    max: 600000,
    description: 'TCP 握手到 STARTDT 确认的最长等待。',
  },
  {
    name: 't1-ms',
    title: '确认超时 t1（毫秒）',
    kind: 'int',
    default: DEFAULTS.t1Ms,
    min: 1,
    max: 86400000,
    description: '发出 I 帧后等确认的超时；超时即判定链路不可用。',
  },
  {
    name: 't2-ms',
    title: '确认间隔 t2（毫秒）',
    kind: 'int',
    default: DEFAULTS.t2Ms,
    min: 1,
    max: 86400000,
    description: '收到 I 帧后最迟多久回确认；必须小于 t1。',
  },
  {
    name: 't3-ms',
    title: '空闲测试 t3（毫秒）',
    kind: 'int',
    default: DEFAULTS.t3Ms,
    min: 1,
    max: 86400000,
    description: '链路上多久没有报文就发 TESTFR；必须大于 t1。',
  },
  {
    name: 'select-before-operate',
    title: '遥控先选择后执行',
    kind: 'bool',
    default: true,
    description: '关掉只对不支持选择的老板子有意义；关掉后执行被拒就查不出原因。',
  },
  {
    name: 'command-timeout-ms',
    title: '命令回执超时（毫秒）',
    kind: 'int',
    min: 100,
    max: 600000,
    description: '遥控与设定值的回执等待；留空等于 t1。',
  },
]
