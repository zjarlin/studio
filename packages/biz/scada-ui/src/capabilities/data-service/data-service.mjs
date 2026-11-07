// 数据服务能力（白皮书 §5.5.2）：对外提供标准工业规约与高速数据服务接口。
// 标准工业规约采用公版协议、无需适配；高速数据服务接口含 WebService、REST API，以及
// 采用自主研发通讯协议、通讯快且安全性高的 CommServer。内核负责服务目录、REST 端点构建、
// 接口选择与鉴权校验；纯计算，不接触 DOM、真实网络与后端。

/** 服务类别：标准工业规约与高速数据服务接口。 */
export const SERVICE_CLASSES = { STANDARD: 'STANDARD', HIGH_SPEED: 'HIGH_SPEED' }

/** 对外数据服务接口目录。 */
export const DATA_SERVICES = [
  { code: 'OPC_UA', label: 'OPC UA', serviceClass: 'STANDARD', adapted: false, protocol: 'opcua', secure: true, transport: 'tcp', requiresToken: false },
  { code: 'OPC_DA', label: 'OPC DA', serviceClass: 'STANDARD', adapted: false, protocol: 'opcda', secure: false, transport: 'dcom', requiresToken: false },
  { code: 'MODBUS', label: 'ModBus', serviceClass: 'STANDARD', adapted: false, protocol: 'modbus', secure: false, transport: 'tcp', requiresToken: false },
  { code: 'HJ212', label: 'HJ212', serviceClass: 'STANDARD', adapted: false, protocol: 'hj212', secure: false, transport: 'tcp', requiresToken: false },
  { code: 'IEC104', label: 'IEC104', serviceClass: 'STANDARD', adapted: false, protocol: 'iec104', secure: false, transport: 'tcp', requiresToken: false },
  { code: 'WEBSERVICE', label: 'WebService', serviceClass: 'HIGH_SPEED', adapted: true, protocol: 'soap', secure: true, transport: 'http', requiresToken: true },
  { code: 'REST_API', label: 'REST API', serviceClass: 'HIGH_SPEED', adapted: true, protocol: 'rest', secure: true, transport: 'http', requiresToken: true },
  { code: 'COMMSERVER', label: 'CommServer', serviceClass: 'HIGH_SPEED', adapted: true, protocol: 'comm', secure: true, transport: 'tcp', proprietary: true, requiresToken: true }
]

const SERVICE_MAP = new Map(DATA_SERVICES.map((item) => [item.code, item]))

/** 按类别列出服务：标准工业规约 / 高速数据服务接口。 */
export function servicesOf(serviceClass) {
  const value = requireText(serviceClass, '服务类别缺失').toUpperCase()
  if (!Object.values(SERVICE_CLASSES).includes(value)) throw new Error(`未知服务类别：${serviceClass}`)
  return DATA_SERVICES.filter((item) => item.serviceClass === value).map((item) => ({ ...item }))
}

/** 标准工业规约无需适配即可使用。 */
export function standardServices() {
  return servicesOf(SERVICE_CLASSES.STANDARD)
}

/** 高速数据服务接口：WebService、REST API 与自研 CommServer。 */
export function highSpeedServices() {
  return servicesOf(SERVICE_CLASSES.HIGH_SPEED)
}

/** 获取服务定义。 */
export function describeService(code) {
  const service = SERVICE_MAP.get(String(code).toUpperCase())
  return service ? { ...service } : null
}

/**
 * 构建 REST API 端点：以资源路径与查询参数组织只读数据服务。
 * @param resource 资源名（如 realtime / history / statistics / alarms）
 * @param options  { basePath, params, prefix }
 */
export function buildRestEndpoint(resource, options = {}) {
  const name = requireText(resource, 'REST 资源名缺失')
  if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(name)) throw new Error(`非法资源名：${resource}`)
  const basePath = options.basePath ?? '/iot-platform/admin-api/data'
  const prefix = options.prefix ?? ''
  const params = Object.entries(options.params ?? {})
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&')
  const path = `${basePath}${prefix ? `/${prefix}` : ''}/${name}`
  return { service: 'REST_API', method: 'GET', path, query: params, url: params ? `${path}?${params}` : path }
}

/**
 * 为一个场景选择服务接口：标准规约优先用于设备/第三方系统对接；对速度与保密性有要求时
 * 用自研 CommServer；一般业务系统用 REST/WebService。
 * @param requirement { standard?, speed?, confidential?, adapted? }
 * @returns { service, reason }
 */
export function selectService(requirement = {}) {
  const standard = Boolean(requirement.standard)
  const confidential = Boolean(requirement.confidential)
  const speed = Boolean(requirement.speed)
  if (standard) {
    return { service: 'OPC_UA', reason: '标准工业规约，无需适配即可使用' }
  }
  if (confidential || speed) {
    return { service: 'COMMSERVER', reason: '对速度与保密性有要求，采用自研协议的高速接口' }
  }
  if (requirement.adapted === false) {
    return { service: 'OPC_UA', reason: '无需适配，使用公版协议' }
  }
  return { service: 'REST_API', reason: '一般业务系统对接，REST 降低使用难度' }
}

/**
 * 鉴权校验：CommServer 与高速接口要求令牌；标准规约按公版协议自行处理安全。
 * @param code 服务编码；@param credential { token?, allowedTokens? }
 */
export function authorizeService(code, credential = {}) {
  const service = describeService(code)
  if (!service) throw new Error(`未知数据服务：${code}`)
  // 标准公版协议（OPC UA/OPC DA/ModBus/HJ212/IEC104）无需本层鉴权；
  // 高速数据服务接口（WebService/REST API/CommServer）要求访问令牌。
  if (!service.requiresToken) {
    return { allowed: true, reason: '公版协议无需本层鉴权' }
  }
  const token = credential?.token
  if (!token) return { allowed: false, reason: '缺少访问令牌' }
  const allowed = credential?.allowedTokens
  if (Array.isArray(allowed) && !allowed.includes(token)) return { allowed: false, reason: '令牌不被接受' }
  // CommServer 采用自研协议，要求令牌且不透明传输令牌内容。
  if (service.proprietary && String(token).length < 8) {
    return { allowed: false, reason: 'CommServer 令牌长度不足' }
  }
  return { allowed: true, reason: '' }
}

/** 服务能力摘要：类别、是否需适配与安全属性。 */
export function capabilitySummary() {
  const summary = {}
  for (const service of DATA_SERVICES) {
    summary[service.code] = { serviceClass: service.serviceClass, adapted: service.adapted, secure: service.secure }
  }
  return summary
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
