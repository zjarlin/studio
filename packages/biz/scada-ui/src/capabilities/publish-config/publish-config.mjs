// Web 发布配置与实时帧（白皮书 §5.7.2）：按 RealSCADA `WebServer`/`WebService` 逆向结果实现
// 发布配置 schema、浏览器运行时 `setting.js` 生成与 WebSocket 帧编解码。
// 纯函数内核，不接触 DOM、真实网络与后端。
//
// 证据：/opt/realscada-target/refs/web-publish-contract.md §2/§3。

/**
 * 发布配置默认值。<b>键名逐字取自 `webserver.dat`</b>。
 */
export const PUBLISH_CONFIG_DEFAULTS = Object.freeze({
  serverAddr: '',
  serverPort: 80,
  useWebPort: false,
  webPort: 80,
  dbPort: 0,
  dbAddr: '',
  httpOnly: false,
  useCaFile: false,
  execCyc: 500,
  runMode: 'Release',
  scaleMode: 'auto',
  textScaleMode: 'auto',
  pageTitle: 'RealSCADA',
  bodyBkColor: '#FFFFFF',
  bodyScroll: true,
  alarmPostUsed: false,
  bollMenuUsed: true,
  settingsFile: 'webserver.dat',
  // Web/手机分别限授权的两个计数上限（0 表示不限）。
  webLicenseLimit: 0,
  phoneLicenseLimit: 0
})

const CONFIG_KEYS = new Set(Object.keys(PUBLISH_CONFIG_DEFAULTS))

/** 生成默认名枚举表：WebService 端口绑定的几个可用模式。 */
export const RUN_MODES = ['Release', 'Debug']

/** 缩放模式：原实现有 auto/固定缩放两类。 */
export const SCALE_MODES = ['auto', 'none']

/**
 * 校验并归一化发布配置；未知键显式报错，避免拼错键名后发布行为静默不变。
 * @param input 键名同时接受 camelCase 与原名（大小写不敏感），例如 serverAddr/ServerAddr。
 */
export function normalizePublishConfig(input = {}) {
  const normalized = new Map()
  for (const [key, value] of Object.entries(input)) {
    const camel = key.charAt(0).toLowerCase() + key.slice(1)
    normalized.set(camel.toLowerCase(), { key: camel, value })
  }
  for (const { key } of normalized.values()) {
    if (!CONFIG_KEYS.has(key)) throw new Error(`未知发布配置键：${key}`)
  }
  const read = (key) => normalized.get(key.toLowerCase())?.value
  const merged = { ...PUBLISH_CONFIG_DEFAULTS }
  for (const key of CONFIG_KEYS) {
    const provided = read(key)
    if (provided !== undefined) merged[key] = provided
  }
  return {
    serverAddr: String(merged.serverAddr ?? ''),
    // 端口 0 表示未指定；其余必须为 1..65535。
    serverPort: portOrThrow(merged.serverPort, 'ServerPort'),
    useWebPort: Boolean(merged.useWebPort),
    webPort: portOrThrow(merged.webPort, 'webPort'),
    dbPort: integerOrZero(merged.dbPort, 'dbPort'),
    dbAddr: String(merged.dbAddr ?? ''),
    httpOnly: Boolean(merged.httpOnly),
    useCaFile: Boolean(merged.useCaFile),
    execCyc: positiveOr(merged.execCyc, 'ExecCyc'),
    runMode: enumOr(merged.runMode, RUN_MODES, 'RunMode'),
    scaleMode: enumOr(merged.scaleMode, SCALE_MODES, 'ScaleMode'),
    textScaleMode: enumOr(merged.textScaleMode, SCALE_MODES, 'TextScaleMode'),
    pageTitle: String(merged.pageTitle ?? ''),
    bodyBkColor: String(merged.bodyBkColor ?? ''),
    bodyScroll: Boolean(merged.bodyScroll),
    alarmPostUsed: Boolean(merged.alarmPostUsed),
    bollMenuUsed: Boolean(merged.bollMenuUsed),
    settingsFile: String(merged.settingsFile ?? 'webserver.dat'),
    webLicenseLimit: nonNegativeOr(merged.webLicenseLimit, 'Web 授权上限'),
    phoneLicenseLimit: nonNegativeOr(merged.phoneLicenseLimit, '手机授权上限')
  }
}

/**
 * 生成浏览器运行时 `setting.js`：原实现把配置注入页面全局变量，
 * 供前端在无后端查询时也能拿到服务器地址、执行周期与缩放等。
 */
export function renderSettingJs(config) {
  const value = normalizePublishConfig(config)
  const lines = [
    '// 由 Web 发布服务生成：浏览器运行时配置（setting.js）',
    'window.__REALSCADA_SETTING__ = {',
    `  ServerAddr: ${JSON.stringify(value.serverAddr)},`,
    `  ServerPort: ${value.serverPort},`,
    `  UseWebPort: ${value.useWebPort},`,
    `  WebPort: ${value.webPort},`,
    `  ExecCyc: ${value.execCyc},`,
    `  RunMode: ${JSON.stringify(value.runMode)},`,
    `  ScaleMode: ${JSON.stringify(value.scaleMode)},`,
    `  TextScaleMode: ${JSON.stringify(value.textScaleMode)},`,
    `  PageTitle: ${JSON.stringify(value.pageTitle)},`,
    `  BodyBkColor: ${JSON.stringify(value.bodyBkColor)},`,
    `  BodyScroll: ${value.bodyScroll},`,
    `  AlarmPostUsed: ${value.alarmPostUsed},`,
    `  BollMenuUsed: ${value.bollMenuUsed}`,
    '}'
  ]
  return lines.join('\n') + '\n'
}

/**
 * 授权计数检查（白皮书 §5.7.2 的 Web/手机分别限授权）。
 * @param counts { web, phone, tag, instance, iodrv }
 * @param config 见 normalizePublishConfig
 * @returns { ok, exceeded: string[], remaining }
 */
export function checkLicense(counts, config = {}) {
  const value = normalizePublishConfig(config)
  const web = nonNegativeOr(counts?.web ?? 0, 'Web 客户端数')
  const phone = nonNegativeOr(counts?.phone ?? 0, '手机客户端数')
  const exceeded = []
  if (value.webLicenseLimit > 0 && web > value.webLicenseLimit) exceeded.push('WEB')
  if (value.phoneLicenseLimit > 0 && phone > value.phoneLicenseLimit) exceeded.push('PHONE')
  return {
    ok: exceeded.length === 0,
    exceeded,
    remaining: {
      web: value.webLicenseLimit > 0 ? Math.max(0, value.webLicenseLimit - web) : null,
      phone: value.phoneLicenseLimit > 0 ? Math.max(0, value.phoneLicenseLimit - phone) : null
    }
  }
}

/**
 * 实时帧类型。<b>数值取自原实现 WebSocket 文本帧</b>：`{"t":66}`、`{"t":1}`。
 */
export const FRAME_TYPES = {
  HEARTBEAT: 66,
  SCREEN: 1
}

/** 文本帧日志前缀（原实现 debug 输出）。 */
export const FRAME_LOG_PREFIX = { SEND: '[snd]', RECV: '[rcv]' }

/** 会话结束标记。 */
export const FRAME_CLOSE = '@-CLOS-@'

/**
 * 编码一条实时帧：`{"t":<type>,...}`；与原实现同构，宿主可直接下发。
 */
export function encodeFrame(type, payload = {}) {
  if (!Number.isInteger(Number(type))) throw new Error(`帧类型必须是整数：${type}`)
  return JSON.stringify({ t: Number(type), ...payload })
}

/**
 * 解析一条实时帧；非法 JSON、缺 `t` 都显式报错。
 */
export function decodeFrame(text) {
  const raw = String(text ?? '').trim()
  if (raw === FRAME_CLOSE) return { t: null, close: true, payload: {} }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new Error(`实时帧不是合法 JSON：${error.message}`)
  }
  if (!parsed || typeof parsed !== 'object' || !Number.isInteger(parsed.t)) throw new Error('实时帧缺少整数类型 t')
  const { t, ...payload } = parsed
  return { t, close: false, payload }
}

/** 编码带调试前缀的日志行（原实现 `[snd]`/`[rcv]`）。 */
export function formatFrameLog(direction, text) {
  const prefix = FRAME_LOG_PREFIX[String(direction).toUpperCase()]
  if (!prefix) throw new Error(`未知日志方向：${direction}`)
  return `${prefix}${text}`
}

function portOrThrow(value, message) {
  const number = Number(value)
  if (!Number.isInteger(number) || number < 1 || number > 65535) throw new Error(`${message} 必须是 1..65535 的整数：${value}`)
  return number
}

function nonNegativeOr(value, message) {
  const number = Number(value)
  if (!Number.isInteger(number) || number < 0) throw new Error(`${message} 必须是非负整数：${value}`)
  return number
}

function integerOrZero(value, message) {
  const number = Number(value ?? 0)
  if (!Number.isInteger(number) || number < 0) throw new Error(`${message} 必须是非负整数：${value}`)
  return number
}

function positiveOr(value, message) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) throw new Error(`${message} 必须为正数：${value}`)
  return number
}

function enumOr(value, allowed, message) {
  const text = String(value ?? '')
  if (!allowed.includes(text)) throw new Error(`未知 ${message}：${value}`)
  return text
}
