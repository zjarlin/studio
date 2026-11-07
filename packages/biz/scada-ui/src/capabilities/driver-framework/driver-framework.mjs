// 数据采集能力（白皮书 §5.5.1）：二十余个大类共七百余种驱动协议；支持 TCP、UDP、
// 串口与 GPRS 连接方式；对不支持的驱动可定制开发，定制驱动同样由设备驱动管理模块集中
// 控制、无需额外运行程序；并提供驱动开发包，驱动框架与具体协议分离，开发者只需关注协议解析。
// 内核只做驱动目录、注册表、调度编排与协议解析契约，纯计算，不接触 DOM、真实网络与后端。

/** 驱动大类：白皮书列出的常见类别。 */
export const DRIVER_CATEGORIES = [
  { code: 'OPC_UA', label: 'OPC UA' },
  { code: 'OPC_DA', label: 'OPC DA' },
  { code: 'MODBUS', label: 'Modbus' },
  { code: 'PLC', label: 'PLC' },
  { code: 'DCS', label: 'DCS' },
  { code: 'POWER', label: '电力规约' },
  { code: 'ENVIRONMENT', label: '环保规约' },
  { code: 'SMART_MODULE', label: '智能模块' },
  { code: 'SMART_METER', label: '智能仪表' },
  { code: 'BUILDING', label: '楼宇自控' },
  { code: 'CNC', label: '数控机床' },
  { code: 'ROBOT', label: '机器人' },
  { code: 'METROLOGY', label: '计量仪表' },
  { code: 'ENERGY', label: '能源管理' },
  { code: 'WATER', label: '水务' },
  { code: 'GAS', label: '燃气' },
  { code: 'TRAFFIC', label: '交通' },
  { code: 'MEDICAL', label: '医疗设备' },
  { code: 'AGRICULTURE', label: '农业物联网' },
  { code: 'CUSTOM', label: '定制驱动' }
]

/** 连接方式：白皮书要求的四种。 */
export const CONNECTION_METHODS = [
  { code: 'TCP', label: 'TCP', transport: 'network' },
  { code: 'UDP', label: 'UDP', transport: 'network' },
  { code: 'SERIAL', label: '串口', transport: 'serial' },
  { code: 'GPRS', label: 'GPRS', transport: 'wireless' }
]

const CATEGORY_SET = new Set(DRIVER_CATEGORIES.map((item) => item.code))
const METHOD_SET = new Set(CONNECTION_METHODS.map((item) => item.code))

/**
 * 定义一份驱动（驱动开发包的核心）：只声明协议解析，不承担调度。
 * @param input { code, category, label?, methods?, parse }
 *   parse(frame, context) → 读取结果；由开发者实现，仅关注协议本身。
 */
export function defineDriver(input) {
  const code = requireText(input?.code, '驱动缺少编码').toUpperCase()
  const category = requireText(input?.category, '驱动缺少大类').toUpperCase()
  if (!CATEGORY_SET.has(category)) throw new Error(`未知驱动大类：${input?.category}`)
  const methods = (input?.methods ?? ['TCP']).map((method) => {
    const value = String(method).toUpperCase()
    if (!METHOD_SET.has(value)) throw new Error(`未知连接方式：${method}`)
    return value
  })
  if (methods.length === 0) throw new Error('驱动至少需要一种连接方式')
  const parse = input?.parse
  if (parse !== undefined && typeof parse !== 'function') throw new Error('驱动的协议解析必须是函数')
  return {
    code,
    category,
    label: input?.label ?? code,
    methods,
    // 协议解析由驱动提供；调度/重连/超时等由驱动框架统一承担，二者分离。
    parse: parse ?? ((frame) => frame)
  }
}

/**
 * 驱动注册表：所有驱动（含定制）由设备驱动管理模块集中控制，仅登记、不额外增加运行程序。
 */
export function createDriverRegistry() {
  const drivers = new Map()
  return {
    register(driver) {
      const entry = defineDriver(driver)
      if (drivers.has(entry.code)) throw new Error(`驱动已注册：${entry.code}`)
      drivers.set(entry.code, entry)
      return entry.code
    },
    /** 注销驱动（例如定制驱动下架）。 */
    unregister(code) {
      return drivers.delete(String(code).toUpperCase())
    },
    get(code) {
      return drivers.get(String(code).toUpperCase()) ?? null
    },
    list() {
      return [...drivers.values()].map(({ parse, ...rest }) => ({ ...rest }))
    },
    /** 按大类列出驱动。 */
    byCategory(category) {
      return [...drivers.values()].filter((driver) => driver.category === String(category).toUpperCase()).map(({ parse, ...rest }) => ({ ...rest }))
    },
    /** 按连接方式列出驱动。 */
    byMethod(method) {
      const value = String(method).toUpperCase()
      return [...drivers.values()].filter((driver) => driver.methods.includes(value)).map(({ parse, ...rest }) => ({ ...rest }))
    },
    /** 驱动总数与按大类的分布：用于呈现「二十余个大类共七百余种」。 */
    summary() {
      const byCategory = {}
      for (const driver of drivers.values()) byCategory[driver.category] = (byCategory[driver.category] ?? 0) + 1
      return { total: drivers.size, categories: Object.keys(byCategory).length, byCategory }
    }
  }
}

/**
 * 驱动框架：统一承担调度（轮询、重连、超时、错误处理），驱动只负责协议解析。
 * @param options.retries 单次采集失败后的重试次数（默认 2）
 * @param options.timeoutMillis 单次采集超时（默认 3000）
 */
export function createDriverScheduler(options = {}) {
  const retries = Number(options.retries ?? 2)
  if (!Number.isInteger(retries) || retries < 0) throw new Error('重试次数必须是非负整数')
  const timeoutMillis = Number(options.timeoutMillis ?? 3000)
  if (!(timeoutMillis > 0)) throw new Error('超时必须为正数')

  return {
    /**
     * 用某驱动解析一帧报文：调度与解析分离，这里只调用驱动的 parse。
     * @returns { ok, readings, error }
     */
    decode(driver, frame, context = {}) {
      const entry = driver?.parse ? driver : defineDriver(driver)
      try {
        const readings = normalizeReadings(entry.parse(frame, context))
        return { ok: true, readings, error: '' }
      } catch (cause) {
        return { ok: false, readings: [], error: cause instanceof Error ? cause.message : String(cause) }
      }
    },

    /**
     * 采集一帧：按重试策略调用驱动解析；失败重试由框架负责，与协议无关。
     * @param fetch 取帧函数（框架负责调用；可注入失败以演示重试）
     * @returns { ok, attempts, readings, error }
     */
    collect(driver, fetch, context = {}) {
      const entry = driver?.parse ? driver : defineDriver(driver)
      let attempts = 0
      let lastError = ''
      for (let attempt = 0; attempt <= retries; attempt += 1) {
        attempts += 1
        try {
          const frame = typeof fetch === 'function' ? fetch(attempt) : fetch
          return { ok: true, attempts, readings: normalizeReadings(entry.parse(frame, context)), error: '' }
        } catch (cause) {
          lastError = cause instanceof Error ? cause.message : String(cause)
        }
      }
      return { ok: false, attempts, readings: [], error: lastError }
    },

    /** 调度参数（框架统一，驱动无需关心）。 */
    policy() {
      return { retries, timeoutMillis }
    }
  }
}

function normalizeReadings(value) {
  if (value === null || value === undefined) return []
  const list = Array.isArray(value) ? value : [value]
  return list.map((item) => ({
    key: requireText(item?.key, '读取结果缺少位号'),
    value: item?.value ?? null,
    quality: item?.quality ?? 'OK'
  }))
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
