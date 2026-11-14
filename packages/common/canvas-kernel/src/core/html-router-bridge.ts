import { HTML_LIVE_MESSAGE } from '../template/html-symbol.mjs'

export type HtmlRouteNavigationMethod = 'push' | 'replace'
export type HtmlRouteValue = string | null | Array<string | null>

export interface HtmlRouteLocation {
  name?: string
  path?: string
  params?: Record<string, HtmlRouteValue>
  query?: Record<string, HtmlRouteValue>
  hash?: string
}

export interface HtmlRouteNavigation {
  method: HtmlRouteNavigationMethod
  to: HtmlRouteLocation
}

export interface HtmlRouteNavigationResult {
  accepted: boolean
  error?: string
  route?: unknown
}

export interface HtmlRouteConfirmation {
  name: string | null
  path: string
  fullPath: string
  hash: string
  params: Record<string, HtmlRouteValue>
  query: Record<string, HtmlRouteValue>
}

export type HtmlRouteNavigator = (
  navigation: HtmlRouteNavigation,
  signal: AbortSignal
) => Promise<HtmlRouteNavigationResult>

const RESERVED_KEYS = new Set(['__proto__', 'prototype', 'constructor'])
const MAX_LOCATION_BYTES = 64 * 1024
const MAX_FIELDS = 200

function plainRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new Error(`${label}必须是有界纯对象`)
  }
  return value as Record<string, unknown>
}

function safePath(value: unknown): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 8192 ||
      !value.startsWith('/') || value.startsWith('//') || value.includes('\\') ||
      /[\x00-\x1f\x7f]/.test(value)) {
    throw new Error('图元只能导航到应用内绝对路径')
  }
  let decoded = value
  for (let index = 0; index < 2; index += 1) {
    try { decoded = decodeURIComponent(decoded) } catch { throw new Error('图元导航路径编码无效') }
  }
  if (decoded.startsWith('//') || decoded.split(/[?#]/, 1)[0].split('/').some(segment => segment === '..')) {
    throw new Error('图元导航路径不能越过应用根目录')
  }
  return value
}

function routeFields(value: unknown, label: string): Record<string, HtmlRouteValue> {
  const source = plainRecord(value, label)
  const entries = Object.entries(source)
  if (entries.length > MAX_FIELDS) throw new Error(`${label}字段过多`)
  const result: Record<string, HtmlRouteValue> = {}
  for (const [key, raw] of entries) {
    if (!key || key.length > 256 || RESERVED_KEYS.has(key) || /[\x00-\x1f\x7f]/.test(key)) {
      throw new Error(`${label}含无效字段`)
    }
    if (Array.isArray(raw)) {
      if (raw.length > MAX_FIELDS || raw.some(item => item !== null && typeof item !== 'string')) {
        throw new Error(`${label}必须为文本、空值或文本数组`)
      }
      result[key] = [...raw] as Array<string | null>
    } else if (raw === null || typeof raw === 'string') {
      result[key] = raw
    } else {
      throw new Error(`${label}必须为文本、空值或文本数组`)
    }
  }
  return result
}

function stringLocation(raw: string): HtmlRouteLocation {
  const value = safePath(raw)
  const hashIndex = value.indexOf('#')
  const withoutHash = hashIndex >= 0 ? value.slice(0, hashIndex) : value
  const queryIndex = withoutHash.indexOf('?')
  const path = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash
  const queryText = queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : ''
  const hash = hashIndex >= 0 ? value.slice(hashIndex) : ''
  const query: Record<string, HtmlRouteValue> = {}
  for (const [key, entry] of new URLSearchParams(queryText)) {
    if (RESERVED_KEYS.has(key)) throw new Error('图元查询参数含保留字段')
    const previous = query[key]
    if (previous === undefined) query[key] = entry
    else if (Array.isArray(previous)) previous.push(entry)
    else query[key] = [String(previous), entry]
  }
  return { path: safePath(path), query, ...(hash ? { hash } : {}) }
}

/** 把图元发来的导航意图收敛成可结构化克隆、可审计的最小对象。 */
export function normalizeHtmlRouteNavigation(method: unknown, value: unknown): HtmlRouteNavigation {
  if (method !== 'push' && method !== 'replace') throw new Error('图元导航方法不受支持')
  let to: HtmlRouteLocation
  if (typeof value === 'string') {
    to = stringLocation(value)
  } else {
    const source = plainRecord(value, '图元导航目标')
    const allowed = new Set(['name', 'path', 'params', 'query', 'hash'])
    if (Object.keys(source).some(key => !allowed.has(key))) throw new Error('图元导航目标含未授权字段')
    if (source.name !== undefined && (typeof source.name !== 'string' || !source.name || source.name.length > 256)) {
      throw new Error('图元路由名称无效')
    }
    if (source.path !== undefined) safePath(source.path)
    if ((source.name === undefined) === (source.path === undefined)) throw new Error('图元导航必须且只能指定name或path')
    if (source.query !== undefined && plainRecord(source.query, '图元查询参数') && Object.keys(source.query as object).length > MAX_FIELDS) {
      throw new Error('图元查询参数过多')
    }
    to = {
      ...(source.name === undefined ? {} : { name: source.name as string }),
      ...(source.path === undefined ? {} : { path: source.path as string }),
      ...(source.params === undefined ? {} : { params: routeFields(source.params, '图元路径参数') }),
      ...(source.query === undefined ? {} : { query: routeFields(source.query, '图元查询参数') }),
      ...(source.hash === undefined ? {} : { hash: source.hash as string })
    }
    if (to.hash !== undefined && (typeof to.hash !== 'string' || to.hash.length > 8192 || (to.hash && !to.hash.startsWith('#') && !to.hash.startsWith('%23')) || /[\x00-\x1f\x7f]/.test(to.hash))) {
      throw new Error('图元路由片段无效')
    }
  }
  let encoded = ''
  try { encoded = JSON.stringify({ method, to }) } catch { throw new Error('图元导航目标必须是有界JSON') }
  if (encoded.length > MAX_LOCATION_BYTES) throw new Error('图元导航目标过大')
  return { method, to }
}

/** 宿主 Router 的目标在进入 iframe 前只保留 URL 可见字段。 */
export function normalizeHtmlRouteConfirmation(value: unknown): HtmlRouteConfirmation {
  const source = plainRecord(value, '宿主路由确认快照')
  const allowed = new Set(['name', 'path', 'fullPath', 'hash', 'params', 'query'])
  if (Object.keys(source).some(key => !allowed.has(key))) throw new Error('宿主路由确认快照含未授权字段')
  if (source.name !== null && (typeof source.name !== 'string' || !source.name || source.name.length > 256)) {
    throw new Error('宿主路由确认名称无效')
  }
  if (typeof source.path !== 'string') throw new Error('宿主路由确认路径无效')
  if (typeof source.fullPath !== 'string') throw new Error('宿主路由完整路径无效')
  safePath(source.path)
  safePath(source.fullPath)
  const hash = source.hash ?? ''
  if (typeof hash !== 'string' || hash.length > 8192 || (hash && !hash.startsWith('#') && !hash.startsWith('%23')) ||
      /[\x00-\x1f\x7f]/.test(hash)) {
    throw new Error('宿主路由确认片段无效')
  }
  const snapshot: HtmlRouteConfirmation = {
    name: source.name,
    path: source.path,
    fullPath: source.fullPath,
    hash,
    params: routeFields(source.params ?? {}, '宿主路由确认参数'),
    query: routeFields(source.query ?? {}, '宿主路由确认查询参数')
  }
  if (JSON.stringify(snapshot).length > MAX_LOCATION_BYTES) throw new Error('宿主路由确认快照过大')
  return snapshot
}

interface Pending {
  node: string
  source: Window
  controller: AbortController
  timer: ReturnType<typeof setTimeout>
  reply: (accepted: boolean, error?: string, route?: unknown) => void
}

interface PendingConfirmation {
  node: string
  source: Window
  timer: ReturnType<typeof setTimeout>
  resolve: (confirmed: boolean) => void
}

/** 仅接受本层 iframe 的受控导航请求；父层保留真实 Router 与全部守卫。 */
export function createHtmlRouterBridge(options: {
  frame: (node: string) => HTMLIFrameElement | undefined
  navigate: () => HtmlRouteNavigator | undefined
  enabled: () => boolean
  timeout?: number
  confirmTimeout?: number
}) {
  const pending = new Map<string, Pending>()
  const confirmations = new Map<string, PendingConfirmation>()
  let sequence = 0
  function release(key: string, entry: Pending) {
    if (pending.get(key) !== entry) return false
    pending.delete(key)
    clearTimeout(entry.timer)
    return true
  }
  function cancelNode(node?: string, message = '图元导航已取消') {
    for (const [key, item] of pending) {
      if (node !== undefined && item.node !== node) continue
      release(key, item)
      item.controller.abort(new Error(message))
      item.reply(false, message)
    }
    for (const [key, item] of confirmations) {
      if (node !== undefined && item.node !== node) continue
      if (confirmations.get(key) !== item) continue
      confirmations.delete(key)
      clearTimeout(item.timer)
      item.resolve(false)
    }
  }
  function handle(node: string, source: MessageEventSource | null, data: Record<string, unknown>): boolean {
    const frame = options.frame(node)
    if (!frame?.contentWindow || source !== frame.contentWindow) return false
    if (!['source-navigate', 'source-route-cancel', 'source-route-confirm-result'].includes(String(data.kind))) return false
    const requestId = data.requestId
    if (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(requestId)) return true
    const key = node + '\u0000' + requestId
    const target = frame.contentWindow
    if (data.kind === 'source-route-confirm-result') {
      const item = confirmations.get(key)
      if (!item || item.source !== target) return true
      confirmations.delete(key)
      clearTimeout(item.timer)
      item.resolve(data.confirmed === true)
      return true
    }
    const reply = (accepted: boolean, error?: string, route?: unknown) => {
      if (options.frame(node)?.contentWindow !== target || target.closed) return
      let resultRoute: unknown
      if (route !== undefined) {
        try {
          const encoded = JSON.stringify(route)
          if (encoded.length <= MAX_LOCATION_BYTES) resultRoute = JSON.parse(encoded)
        } catch {
          resultRoute = undefined
        }
      }
      try {
        target.postMessage({
          channel: HTML_LIVE_MESSAGE,
          kind: 'source-route-result',
          requestId,
          accepted,
          ...(error ? { error: String(error).slice(0, 4096) } : {}),
          ...(resultRoute === undefined ? {} : { route: resultRoute })
        }, '*')
      } catch (cause) {
        console.warn('[canvas] 图元导航响应无法送达', cause)
      }
    }
    if (data.kind === 'source-route-cancel') {
      const item = pending.get(key)
      if (item) {
        release(key, item)
        item.controller.abort(new Error('图元导航已取消'))
        item.reply(false, '图元导航已取消')
      }
      return true
    }
    if (pending.has(key)) return true
    const navigate = options.navigate()
    if (!options.enabled() || !navigate) {
      reply(false, '当前图元不可执行宿主导航')
      return true
    }
    if ([...pending.values()].filter(item => item.node === node).length >= 4) {
      reply(false, '图元并发导航请求过多')
      return true
    }
    let navigation: HtmlRouteNavigation
    try {
      navigation = normalizeHtmlRouteNavigation(data.method, data.to)
    } catch (error) {
      reply(false, error instanceof Error ? error.message : '图元导航请求格式无效')
      return true
    }
    const controller = new AbortController()
    const entry: Pending = {
      node,
      source: target,
      controller,
      timer: setTimeout(() => {
        release(key, entry)
        controller.abort(new Error('图元导航超时'))
        reply(false, '图元导航超时')
      }, options.timeout ?? 15000),
      reply
    }
    pending.set(key, entry)
    Promise.resolve().then(() => {
      controller.signal.throwIfAborted()
      if (!options.enabled() || options.frame(node)?.contentWindow !== target) throw new Error('图元运行状态或身份已改变')
      return navigate(navigation, controller.signal)
    }).then((result) => {
      if (!release(key, entry) || controller.signal.aborted) return
      if (!result || typeof result !== 'object' || typeof result.accepted !== 'boolean') throw new Error('宿主导航未返回有效结果')
      reply(result.accepted, result.error, result.route)
    }).catch((cause) => {
      if (!release(key, entry) || controller.signal.aborted) return
      reply(false, cause instanceof Error ? cause.message : '图元导航失败')
    })
    return true
  }

  function confirmNode(node: string, value: unknown, timeout = options.confirmTimeout ?? 5000): Promise<boolean> {
    const frame = options.frame(node)
    const target = frame?.contentWindow
    if (!target || target.closed || !options.enabled()) return Promise.resolve(true)
    let snapshot: HtmlRouteConfirmation
    try {
      snapshot = normalizeHtmlRouteConfirmation(value)
    } catch {
      return Promise.resolve(false)
    }
    const requestId = `confirm_${Date.now().toString(36)}_${(++sequence).toString(36)}`
    if (requestId.length > 100) return Promise.resolve(false)
    const key = node + '\u0000' + requestId
    return new Promise(resolve => {
      const item: PendingConfirmation = {
        node,
        source: target,
        timer: setTimeout(() => {
          if (confirmations.get(key) !== item) return
          confirmations.delete(key)
          resolve(false)
        }, timeout),
        resolve
      }
      confirmations.set(key, item)
      try {
        target.postMessage({
          channel: HTML_LIVE_MESSAGE,
          kind: 'source-route-confirm-request',
          requestId,
          sourceRoute: snapshot
        }, '*')
      } catch {
        confirmations.delete(key)
        clearTimeout(item.timer)
        resolve(false)
      }
    })
  }
  return {
    handle,
    cancelNode,
    confirmNode,
    pendingCount: () => pending.size,
    nodePendingCount: (node: string) => [...pending.values()].filter(item => item.node === node).length,
    confirmationPendingCount: () => confirmations.size
  }
}
