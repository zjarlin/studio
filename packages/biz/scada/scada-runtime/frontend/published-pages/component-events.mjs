const HOME_NODE_ID = 'home_0'
const HOME_ROUTES = new Set(['/system/user', '/infra/config'])
const MAX_EVENT_ARGS = 16
const MAX_JSON_DEPTH = 8

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function isJsonValue(value, depth = 0) {
  if (depth > MAX_JSON_DEPTH) return false
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (Array.isArray(value)) return value.every((item) => isJsonValue(item, depth + 1))
  if (!isPlainObject(value)) return false
  return Object.values(value).every((item) => isJsonValue(item, depth + 1))
}

function normalizedEvent(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return undefined
  const isNormalizedShape = payload.type === undefined || payload.type === 'component-event'
  if (!isNormalizedShape) return undefined
  if (typeof payload.nodeId !== 'string' || !payload.nodeId) return undefined
  if (typeof payload.event !== 'string' || !payload.event) return undefined
  if (!Array.isArray(payload.args) || payload.args.length > MAX_EVENT_ARGS) return undefined
  if (!isJsonValue(payload.args)) return undefined
  return { nodeId: payload.nodeId, event: payload.event, args: payload.args }
}

/**
 * 把 HTML 图元通过 canvas-kernel 回流的 CHANGE 收敛成宿主可消费的组件事件。
 * 图元只能声明事件名和 JSON 参数，不能携带函数或任意模板。
 */
export function componentEvent(payload) {
  const normalized = normalizedEvent(payload)
  if (normalized) return normalized
  if (payload?.type !== 'CHANGE') return undefined
  if (typeof payload.nodeId !== 'string' || !payload.nodeId) return undefined
  const value = payload.value
  if (!isPlainObject(value)) return undefined
  if (value.source !== 'component' || typeof value.event !== 'string' || !value.event) {
    return undefined
  }
  if (!Array.isArray(value.args) || value.args.length > MAX_EVENT_ARGS) return undefined
  if (!isJsonValue(value.args)) return undefined
  return { nodeId: payload.nodeId, event: value.event, args: value.args }
}

/** 首页图元的路由白名单；未知事件和未知路径都留在页面内，不做导航。 */
export function homeOpenTarget(payload) {
  const event = componentEvent(payload)
  if (!event || event.nodeId !== HOME_NODE_ID || event.event !== 'open') return undefined
  const target = event.args[0]
  if (target === 'settings' || HOME_ROUTES.has(target)) return target
  return undefined
}

export const homeOverviewRoutes = Object.freeze([...HOME_ROUTES])
