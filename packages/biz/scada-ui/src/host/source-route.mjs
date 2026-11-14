import { computed, reactive, readonly, ref } from 'vue'
import { RouterLink, matchedRouteKey, routeLocationKey, routerKey } from 'vue-router'

const RESERVED_KEYS = new Set(['__proto__', 'prototype', 'constructor'])
const MAX_FIELDS = 200
const MAX_ROUTES = 2000
const routeRecords = new Map()

/** 路由记录只保留稳定身份与可匹配路径，绝不携带组件、守卫或元数据。 */
function sourceRouteRecord(name, path) {
  const key = String(name) + '\u0000' + path
  let record = routeRecords.get(key)
  if (!record) {
    record = Object.freeze({ name: name ?? null, path })
    routeRecords.set(key, record)
  }
  return record
}

function plainObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new Error(label + '必须是有界纯对象')
  }
  return value
}

function routeFields(value, label) {
  const source = plainObject(value, label)
  const entries = Object.entries(source)
  if (entries.length > MAX_FIELDS) throw new Error(label + '字段过多')
  const result = {}
  for (const [key, entry] of entries) {
    if (!key || key.length > 256 || RESERVED_KEYS.has(key) || /[\x00-\x1f\x7f]/.test(key)) throw new Error(label + '含无效字段')
    if (Array.isArray(entry)) {
      const valid = entry.length <= MAX_FIELDS && entry.every(item => item === null || typeof item === 'string')
      if (!valid) throw new Error(label + '必须为文本、空值或文本数组')
      result[key] = [...entry]
    } else {
      if (entry !== null && typeof entry !== 'string') throw new Error(label + '必须为文本、空值或文本数组')
      result[key] = entry
    }
  }
  return result
}

function routeNames(value) {
  if (value == null) return {}
  const source = plainObject(value, '宿主路由目录')
  const entries = Object.entries(source)
  if (entries.length > MAX_ROUTES) throw new Error('宿主路由目录过大')
  const result = {}
  for (const [name, path] of entries) {
    if (!name || name.length > 256 || RESERVED_KEYS.has(name)) throw new Error('宿主路由名称无效')
    if (typeof path !== 'string' || path.length > 8192 || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) throw new Error('宿主路由路径无效')
    result[name] = path
  }
  return result
}

/** 只拷贝 URL 可见字段，绝不携带路由组件、守卫或认证对象。 */
export function normalizeSourceRouteSnapshot(value) {
  if (value == null) return null
  const source = plainObject(value, '宿主路由快照')
  if (source.version !== 1) throw new Error('宿主路由快照格式无效')
  function text(field) {
    if (typeof source[field] !== 'string' || source[field].length > 8192) throw new Error('宿主路由字段无效：' + field)
    return source[field]
  }
  if (source.name !== null && typeof source.name !== 'string') throw new Error('宿主路由名称无效')
  const snapshot = {
    version: 1,
    name: source.name,
    path: text('path'),
    fullPath: text('fullPath'),
    hash: text('hash'),
    params: routeFields(source.params, '宿主路由参数'),
    query: routeFields(source.query, '宿主路由查询参数'),
    routeNames: routeNames(source.routeNames)
  }
  if (JSON.stringify(snapshot).length > 65536) throw new Error('宿主路由快照过大')
  return snapshot
}

function emptySnapshot() {
  return { version: 1, name: null, path: '', fullPath: '', hash: '', params: {}, query: {}, routeNames: {} }
}

function splitLocation(value) {
  const hashIndex = value.indexOf('#')
  const beforeHash = hashIndex >= 0 ? value.slice(0, hashIndex) : value
  const queryIndex = beforeHash.indexOf('?')
  const path = queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash
  const queryText = queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : ''
  const hash = hashIndex >= 0 ? value.slice(hashIndex) : ''
  const query = {}
  for (const [key, entry] of new URLSearchParams(queryText)) {
    if (RESERVED_KEYS.has(key)) throw new Error('图元查询参数含保留字段')
    const previous = query[key]
    if (previous === undefined) query[key] = entry
    else if (Array.isArray(previous)) previous.push(entry)
    else query[key] = [String(previous), entry]
  }
  return { path, query, hash }
}

function relativeLocation(value, currentPath) {
  if (value.startsWith('?')) return currentPath + value
  if (value.startsWith('#')) return currentPath + value
  if (value.startsWith('/')) return value
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value) || value.startsWith('//')) throw new Error('图元只能导航到应用内路径')
  const base = currentPath.endsWith('/') ? currentPath : currentPath.slice(0, currentPath.lastIndexOf('/') + 1)
  const url = new URL(value, 'http://source-route.invalid' + base)
  return url.pathname + url.search + url.hash
}

/** 字符串位置先按 Vue Router 的字符串语义拆开，后续与对象位置共用同一套校验。 */
function stringLocation(value, currentPath) {
  if (value.length < 1 || value.length > 8192 || /[\x00-\x1f\x7f]/.test(value)) throw new Error('图元只能导航到应用内路径')
  return splitLocation(relativeLocation(value, currentPath))
}

function appPath(value) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 8192 || /[\x00-\x1f\x7f]/.test(value) || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    throw new Error('图元只能导航到应用内路径')
  }
  let decoded = value
  for (let index = 0; index < 2; index += 1) {
    try {
      decoded = decodeURIComponent(decoded)
    } catch {
      throw new Error('图元导航路径编码无效')
    }
  }
  if (decoded.startsWith('//') || decoded.split(/[?#]/, 1)[0].split('/').some(segment => segment === '..')) {
    throw new Error('图元导航路径不能越过应用根目录')
  }
  return value
}

function interpolatePath(pattern, params) {
  let missingRequired = false
  let optionalRemoved = false
  const path = pattern.replace(/:([A-Za-z0-9_]+)(?:\([^)]*\))?([?*+])?/g, (_match, name, modifier) => {
    const value = params[name]
    if (value === undefined || value === null || value === '') {
      if (modifier === '?' || modifier === '*') {
        optionalRemoved = true
        return ''
      }
      missingRequired = true
      return ''
    }
    const values = Array.isArray(value) ? value : [value]
    return values.map(item => encodeURIComponent(String(item))).join('/')
  })
  if (missingRequired) throw new Error('缺少命名路由参数')
  const normalized = optionalRemoved ? path.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/' : path
  if (!normalized.startsWith('/') || normalized.startsWith('//') || normalized.includes('\\')) throw new Error('图元只能导航到应用内路径')
  return normalized
}

function stringifyQuery(query) {
  const parts = []
  for (const [key, value] of Object.entries(query)) {
    const values = Array.isArray(value) ? value : [value]
    for (const entry of values) {
      const encodedKey = encodeURIComponent(key)
      if (entry === null) parts.push(encodedKey)
      else parts.push(encodedKey + '=' + encodeURIComponent(String(entry)))
    }
  }
  return parts.length ? '?' + parts.join('&') : ''
}

function resolveLocation(input, current) {
  let source
  if (typeof input === 'string') {
    const parsed = stringLocation(input, current.path)
    source = { path: parsed.path, query: parsed.query, hash: parsed.hash }
  } else {
    source = plainObject(input, '路由目标')
  }
  const allowed = new Set(['name', 'path', 'params', 'query', 'hash'])
  if (Object.keys(source).some(key => !allowed.has(key))) throw new Error('路由目标含未授权字段')
  if (source.name !== undefined && (typeof source.name !== 'string' || !source.name)) throw new Error('路由名称无效')
  if (source.path !== undefined && typeof source.path !== 'string') throw new Error('路由路径无效')
  const inheritedPath = (source.name === undefined) === (source.path === undefined) && (source.query !== undefined || source.hash !== undefined)
  if ((source.name === undefined) === (source.path === undefined) && !inheritedPath) throw new Error('路由目标必须且只能指定name或path')

  const params = source.params === undefined ? {} : routeFields(source.params, '路由参数')
  const query = source.query !== undefined
    ? routeFields(source.query, '路由查询参数')
    : (inheritedPath ? current.query : {})
  const hash = source.hash !== undefined
    ? source.hash
    : (inheritedPath ? current.hash : '')
  if (typeof hash !== 'string' || (hash && !hash.startsWith('#') && !hash.startsWith('%23'))) throw new Error('路由片段无效')

  let name = null
  let path = ''
  let pattern = null
  if (source.name !== undefined) {
    pattern = current.routeNames[source.name]
    if (!pattern) throw new Error('宿主路由不存在：' + source.name)
    name = source.name
    path = interpolatePath(pattern, params)
  } else {
    const located = inheritedPath ? stringLocation(current.path + stringifyQuery(query) + hash, current.path) : stringLocation(source.path, current.path)
    path = located.path
    if (path === current.path && current.name) {
      name = current.name
      pattern = current.routeNames[name] ?? null
    }
  }
  appPath(path)

  const fullPath = path + stringifyQuery(query) + hash
  const record = sourceRouteRecord(name, pattern ?? (name === current.name ? current.path : path))
  const resolvedParams = name ? params : (path === current.path ? current.params : {})
  return {
    ...(name ? { name } : {}),
    path,
    fullPath,
    hash,
    params: resolvedParams,
    query,
    matched: [record],
    href: fullPath
  }
}

function normalizedNavigation(resolved) {
  if (resolved.name) {
    return { name: resolved.name, params: resolved.params, query: resolved.query, hash: resolved.hash }
  }
  return { path: resolved.path, query: resolved.query, hash: resolved.hash }
}

function routeView(snapshot) {
  const recordPath = snapshot.name ? (snapshot.routeNames[snapshot.name] ?? snapshot.path) : snapshot.path
  return Object.freeze({
    name: snapshot.name,
    path: snapshot.path,
    fullPath: snapshot.fullPath,
    hash: snapshot.hash,
    params: Object.freeze({ ...snapshot.params }),
    query: Object.freeze({ ...snapshot.query }),
    matched: Object.freeze(snapshot.path ? [sourceRouteRecord(snapshot.name, recordPath)] : [])
  })
}

function snapshotFromConfirmation(value, routeNames) {
  const source = plainObject(value, '宿主导航确认快照')
  return normalizeSourceRouteSnapshot({
    version: 1,
    name: source.name ?? null,
    path: source.path,
    fullPath: source.fullPath,
    hash: source.hash,
    params: source.params ?? {},
    query: source.query ?? {},
    routeNames
  })
}

/** Vue Router 的旧式守卫使用 next 回调；新式守卫直接返回布尔值或 Promise。 */
function runSourceRouteGuard(guard, to, from) {
  return new Promise((resolve, reject) => {
    let settled = false
    const settle = (allowed) => {
      if (settled) return
      settled = true
      resolve(allowed)
    }
    const fail = (cause) => {
      if (settled) return
      settled = true
      reject(cause)
    }
    const next = (value) => {
      if (value === false) settle(false)
      else if (value === undefined || value === true) settle(true)
      else fail(new Error('图元路由守卫只支持返回布尔值或调用 next(false)/next()'))
    }
    let result
    try {
      result = guard(to, from, next)
    } catch (cause) {
      fail(cause)
      return
    }
    Promise.resolve(result).then((value) => {
      if (guard.length >= 3) {
        if (value === false) settle(false)
        else if (value !== undefined && value !== true) fail(new Error('图元路由守卫只支持返回布尔值'))
        return
      }
      if (value === false) settle(false)
      else if (value === undefined || value === true) settle(true)
      else fail(new Error('图元路由守卫只支持返回布尔值'))
    }, fail)
  })
}

/** 源码包专用提供者：真实宿主负责匹配与守卫，沙箱只持有 URL 快照和受限导航面。 */
export function installSourceRouteProvider(app, scada) {
  let snapshot = emptySnapshot()
  const route = reactive({ name: null, path: '', fullPath: '', hash: '', params: {}, query: {}, matched: [] })
  const ready = ref(false)
  const error = ref('宿主路由不可用')
  let active = true
  let removeRouteConfirm
  const readyWaiters = new Set()
  const activeRouteRecord = {
    leaveGuards: new Set(),
    updateGuards: new Set()
  }
  const publicRoute = readonly(route)
  const currentRoute = computed(() => publicRoute)
  function isReady() {
    if (ready.value) return Promise.resolve()
    if (!active) return Promise.reject(new Error('图元已卸载'))
    return new Promise((resolve, reject) => readyWaiters.add({ resolve, reject }))
  }
  const facade = Object.freeze({
    currentRoute,
    options: Object.freeze({
      linkActiveClass: 'router-link-active',
      linkExactActiveClass: 'router-link-exact-active'
    }),
    push(to) {
      return navigate('push', to)
    },
    replace(to) {
      return navigate('replace', to)
    },
    resolve(to) {
      return resolveLocation(to, snapshot)
    },
    hasRoute(name) {
      return typeof name === 'string' && Object.prototype.hasOwnProperty.call(snapshot.routeNames, name)
    },
    isReady() {
      return isReady()
    }
  })

  app.provide(routeLocationKey, publicRoute)
  app.provide(routerKey, facade)
  app.provide(matchedRouteKey, computed(() => activeRouteRecord))
  app.component('RouterLink', RouterLink)
  app.config.globalProperties.$route = publicRoute
  app.config.globalProperties.$router = facade

  function receive(message) {
    if (!active) return
    let next = null
    try {
      next = normalizeSourceRouteSnapshot(message?.sourceRoute)
      error.value = next ? '' : String(message?.sourceRouteError || '宿主路由不可用')
    } catch (cause) {
      error.value = '宿主路由不可用：' + (cause instanceof Error ? cause.message : String(cause))
    }
    ready.value = next !== null
    if (next) {
      for (const waiter of readyWaiters) waiter.resolve()
      readyWaiters.clear()
    }
    snapshot = next ?? emptySnapshot()
    const recordPath = snapshot.name ? (snapshot.routeNames[snapshot.name] ?? snapshot.path) : snapshot.path
    const matched = snapshot.path ? [sourceRouteRecord(snapshot.name, recordPath)] : []
    Object.assign(route, {
      name: snapshot.name,
      path: snapshot.path,
      fullPath: snapshot.fullPath,
      hash: snapshot.hash,
      params: snapshot.params,
      query: snapshot.query,
      matched
    })
  }

  async function confirm(toSnapshot) {
    const sameView = (toSnapshot.name ?? null) === (snapshot.name ?? null) && toSnapshot.path === snapshot.path
    const guards = sameView ? activeRouteRecord.updateGuards : activeRouteRecord.leaveGuards
    const to = routeView(toSnapshot)
    const from = routeView(snapshot)
    for (const guard of [...guards]) {
      if (!await runSourceRouteGuard(guard, to, from)) return false
    }
    return true
  }

  async function confirmExternal(value) {
    if (!active) return false
    if (!ready.value) return true
    const target = snapshotFromConfirmation(value, snapshot.routeNames)
    if (!target) throw new Error('宿主导航确认快照无效')
    return confirm(target)
  }

  async function navigate(method, to) {
    if (!ready.value) throw new Error('宿主路由不可用')
    const resolved = resolveLocation(to, snapshot)
    if (!resolved.matched.length) throw new Error('宿主路由尚未匹配')
    const next = await scada.navigate(method, normalizedNavigation(resolved))
    const normalized = normalizeSourceRouteSnapshot(next)
    if (!normalized) throw new Error('宿主未返回路由快照')
    if (!Object.keys(normalized.routeNames).length) normalized.routeNames = { ...snapshot.routeNames }
    receive({ sourceRoute: normalized })
    return undefined
  }

  scada.onMessage(receive)
  if (typeof scada.onRouteConfirm === 'function') removeRouteConfirm = scada.onRouteConfirm(confirmExternal)
  receive(scada.latest)
  return {
    route: publicRoute,
    router: facade,
    ready: readonly(ready),
    error: readonly(error),
    // 与宿主的页面身份一致：普通 query/hash 更新保留叶组件状态。
    viewKey: computed(() => JSON.stringify([route.name, route.path])),
    dispose() {
      active = false
      for (const waiter of readyWaiters) waiter.reject(new Error('图元已卸载'))
      readyWaiters.clear()
      ready.value = false
      if (removeRouteConfirm) removeRouteConfirm()
      removeRouteConfirm = undefined
      activeRouteRecord.leaveGuards.clear()
      activeRouteRecord.updateGuards.clear()
      snapshot = emptySnapshot()
      Object.assign(route, { name: null, path: '', fullPath: '', hash: '', params: {}, query: {}, matched: [] })
    }
  }
}
