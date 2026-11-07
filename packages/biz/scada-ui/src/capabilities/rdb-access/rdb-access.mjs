// 关系库交互能力（白皮书 §5.5.4）：支持多种连接方式、通讯类型、作用域与作用时机。
// 内核负责连接描述与 URL 构建、同步/异步查询选择、作用域校验与作用时机调度；
// 纯计算，不接触 DOM、真实数据库与后端。

/** 连接方式：ODBC 与各数据库专有连接。 */
export const CONNECTIONS = [
  { code: 'ODBC', label: 'ODBC', defaultPort: null, driver: 'odbc' },
  { code: 'SQLITE', label: 'SQLite', defaultPort: null, driver: 'sqlite' },
  { code: 'SQLSERVER', label: 'SQLServer', defaultPort: 1433, driver: 'sqlserver' },
  { code: 'MYSQL', label: 'MySql', defaultPort: 3306, driver: 'mysql' },
  { code: 'ORACLE', label: 'Oracle', defaultPort: 1521, driver: 'oracle' },
  { code: 'POSTGRESQL', label: 'PostgreSQL', defaultPort: 5432, driver: 'postgresql' }
]

/** 通讯类型：同步、异步。 */
export const COMM_TYPES = { SYNC: 'SYNC', ASYNC: 'ASYNC' }

/** 作用域：任意脚本作用域均可交互。 */
export const SCRIPT_SCOPES = { DATABASE: 'DATABASE', CLIENT_GLOBAL: 'CLIENT_GLOBAL', WINDOW: 'WINDOW', COMPONENT: 'COMPONENT' }

/** 作用时机：单次、周期、条件触发、时间调度。 */
export const TRIGGER_KINDS = {
  ONCE: 'ONCE',
  PERIODIC: 'PERIODIC',
  CONDITIONAL: 'CONDITIONAL',
  SCHEDULED: 'SCHEDULED'
}

const CONNECTION_MAP = new Map(CONNECTIONS.map((item) => [item.code, item]))
const SCOPE_SET = new Set(Object.values(SCRIPT_SCOPES))
const TRIGGER_SET = new Set(Object.values(TRIGGER_KINDS))

/**
 * 规范化连接描述并构建连接 URL。
 * @param config { connection, host?, port?, database, user?, options? }
 */
export function buildConnection(config) {
  const connection = requireText(config?.connection, '连接描述缺少连接方式').toUpperCase()
  const spec = CONNECTION_MAP.get(connection)
  if (!spec) throw new Error(`未知连接方式：${config?.connection}`)
  const database = requireText(config?.database, '连接描述缺少数据库名')
  const port = config?.port ?? spec.defaultPort
  if (port !== null && (!Number.isInteger(Number(port)) || Number(port) < 1 || Number(port) > 65535)) {
    throw new Error(`端口不合法：${config?.port}`)
  }
  const host = config?.host ?? 'localhost'
  const options = config?.options ?? {}
  const query = Object.entries(options)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&')
  const suffix = query ? `?${query}` : ''
  // 各专有连接的 URL 形态；ODBC 走 DSN。
  const url = (() => {
    switch (connection) {
      case 'ODBC':
        return `jdbc:odbc:${database}${suffix}`
      case 'SQLITE':
        return `jdbc:sqlite:${database}`
      case 'SQLSERVER':
        return `jdbc:sqlserver://${host}:${port};databaseName=${database}${query ? `;${query.replace(/&/g, ';')}` : ''}`
      case 'MYSQL':
        return `jdbc:mysql://${host}:${port}/${database}${suffix}`
      case 'ORACLE':
        return `jdbc:oracle:thin:@${host}:${port}:${database}`
      case 'POSTGRESQL':
        return `jdbc:postgresql://${host}:${port}/${database}${suffix}`
      default:
        throw new Error(`未实现的连接方式：${connection}`)
    }
  })()
  return { connection, driver: spec.driver, host, port, database, url }
}

/** 校验通讯类型。 */
export function validateCommType(type) {
  const value = requireText(type, '通讯类型缺失').toUpperCase()
  if (!Object.values(COMM_TYPES).includes(value)) throw new Error(`未知通讯类型：${type}`)
  return value
}

/**
 * 组装一次关系库交互请求：连接、语句、通讯类型与作用域。
 * 在任意脚本作用域均支持交互，因此作用域必须是已知作用域之一。
 * @param request { connection, sql, commType?, scope? }
 */
export function buildQuery(request, config) {
  const connection = buildConnection(config)
  const sql = requireText(request?.sql, '交互缺少 SQL 语句')
  const commType = validateCommType(request?.commType ?? COMM_TYPES.SYNC)
  const scope = requireText(request?.scope ?? SCRIPT_SCOPES.DATABASE, '交互缺少作用域').toUpperCase()
  if (!SCOPE_SET.has(scope)) throw new Error(`未知脚本作用域：${request?.scope}`)
  return { connection, sql, commType, scope }
}

/**
 * 判定作用时机是否应在本轮触发。
 * @param trigger { kind, intervalMillis?, condition?, atMillis? }
 * @param state   触发器运行状态；调用方持有并回传
 * @param context { now, conditionResult? }
 */
export function evaluateTrigger(trigger, state = {}, context = {}) {
  const kind = requireText(trigger?.kind, '作用时机缺失').toUpperCase()
  if (!TRIGGER_SET.has(kind)) throw new Error(`未知作用时机：${trigger?.kind}`)
  const now = Number(context.now ?? Date.now())
  switch (kind) {
    case TRIGGER_KINDS.ONCE: {
      if (state.fired) return { fire: false, state: { ...state, fired: true } }
      return { fire: true, state: { ...state, fired: true, lastAt: now } }
    }
    case TRIGGER_KINDS.PERIODIC: {
      const interval = Number(trigger?.intervalMillis)
      if (!Number.isFinite(interval) || interval <= 0) throw new Error('周期触发需要正的周期毫秒')
      const lastAt = state.lastAt ?? null
      if (lastAt === null) return { fire: true, state: { ...state, lastAt: now } }
      if (now - lastAt >= interval) return { fire: true, state: { ...state, lastAt: now } }
      return { fire: false, state: { ...state, lastAt } }
    }
    case TRIGGER_KINDS.CONDITIONAL: {
      const result = Boolean(context.conditionResult)
      // 仅在条件由假变真的上升沿触发一次，避免持续为真时反复执行。
      const previously = Boolean(state.conditionTrue)
      const fire = result && !previously
      return { fire, state: { ...state, conditionTrue: result, lastAt: fire ? now : state.lastAt ?? null } }
    }
    case TRIGGER_KINDS.SCHEDULED: {
      const atMillis = Number(trigger?.atMillis)
      if (!Number.isFinite(atMillis)) throw new Error('时间调度需要目标时间毫秒')
      const nextAt = state.nextAt ?? atMillis
      // 到达计划时间即触发，并按日推进下一次（每 24 小时一次）。
      if (now >= nextAt) return { fire: true, state: { ...state, nextAt: nextAt + 24 * 60 * 60 * 1000, lastAt: now } }
      return { fire: false, state: { ...state, nextAt } }
    }
    default:
      throw new Error(`未实现的作用时机：${kind}`)
  }
}

/**
 * 批量评估一组触发器：返回本轮应触发的时机与其更新后的状态。
 */
export function evaluateTriggers(triggers, states = {}, context = {}) {
  const fired = []
  const nextStates = {}
  ;(triggers ?? []).forEach((trigger, index) => {
    const outcome = evaluateTrigger(trigger, states[index] ?? {}, context)
    nextStates[index] = outcome.state
    if (outcome.fire) fired.push({ index, trigger })
  })
  return { fired, states: nextStates }
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
