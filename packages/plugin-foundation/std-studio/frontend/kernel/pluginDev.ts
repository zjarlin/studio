import { z } from 'zod'

/** 查询参数名：只对管理员生效，未提供时继续加载数据库里的已安装制品。 */
export const pluginDevQuery = 'pluginDev'
export const pluginDevEndpoint = '/__std-plugin-dev'

/**
 * 调试入口的缓存戳：`<entry>?t=<戳>&import`。
 *
 * 用 Vite 认的 `t`（immutable/版本戳）：Vite 只把 `t` 当自己的缓存/转换版本戳，
 * 其他查询串会被忽略；入口改 `t` 后，子模块继承的 `?t=` 也一起更新。
 */
export function devEntryUrl(entry: string, origin: string, stamp: number = Date.now()): string {
  const url = new URL(entry, origin)
  url.searchParams.set('t', String(stamp))
  // Vite 的 importAnalysis 对入口模块注入 `import.meta.hot = createHotContext(import.meta.url)`；
  // 只有 `?import` 查询串才会让 `import.meta.url` 带上它，HMR 图里才认得出这条入口。
  url.searchParams.set('import', '')
  return url.href
}

/**
 * 单调递增的模块戳：同一毫秒内连点两次重载不能给出同一个 `t`，否则 ESM 直接复用旧模块实例。
 * 供 loader 的调试会话使用，纯函数便于测试。
 */
export function makeDevStampClock(now: () => number = Date.now): () => number {
  let last = 0
  return () => {
    last = Math.max(now(), last + 1)
    return last
  }
}

export const pluginDevDescriptor = z.object({
  id: z.string().regex(/^std-plugin-[a-z0-9-]+$/),
  name: z.string(),
  version: z.string(),
  entry: z.string().startsWith('/').refine((value) => !value.startsWith('//')),
  routes: z.array(z.string().startsWith('/')),
  requires: z.array(z.string().regex(/^std-plugin-[a-z0-9-]+$/)).default([]),
  optional: z.array(z.string().regex(/^std-plugin-[a-z0-9-]+$/)).default([]),
})

export type PluginDevDescriptor = z.infer<typeof pluginDevDescriptor>

export interface ActivePluginDev extends PluginDevDescriptor {
  origin: string
  /** 本次调试会话的时间戳：拼进入口 URL 的 `?t=`，让浏览器重新加载整张模块图。 */
  stamp?: number
}

export interface PluginDependencyItem {
  id: string
  active: boolean
  frontend: boolean
  requires: readonly string[]
  optional: readonly string[]
}

/**
 * 调试目标自身是否可用：
 * - 未安装：仍按源码调试（本地 Vite 还没上传制品时也能调）；
 * - 已安装但被市场停用：拒绝，不能让 `pluginDev` 绕过停用把页面挂回来。
 */
export interface PluginDevTargetState {
  id: string
  name: string
  installed: boolean
  enabled: boolean
}

export function pluginDevDisabledReason(
  root: { id: string },
  items: readonly PluginDevTargetState[],
): string | undefined {
  const self = items.find((item) => item.id === root.id)
  if (self && self.installed && !self.enabled) {
    return `插件「${self.name}」已停用，启用后才能继续源码调试`
  }
  return undefined
}

/**
 * 计算调试插件的依赖闭包：
 * - 调试目标被停用时整体拒绝；
 * - `requires` 必须是已激活插件，缺失时不加载调试插件；
 * - `optional` 只在该插件已激活时加载；
 * - 依赖的依赖继续按同一规则展开，返回顺序满足先依赖后依赖方。
 * 这里只决定要加载哪些前端模块，不改变壳后端已激活插件。
 */
export function pluginDevDependencies<T extends PluginDependencyItem>(
  root: Pick<PluginDevDescriptor, 'id' | 'requires' | 'optional'>,
  items: readonly T[],
): { items: T[]; missingRequired: string[] } {
  const byId = new Map(items.map((item) => [item.id, item]))
  const state = new Map<string, 'visiting' | 'done'>([[root.id, 'done']])
  const ordered: T[] = []
  const missingRequired = new Set<string>()

  function visit(id: string, required: boolean): void {
    const current = state.get(id)
    if (current === 'done') {
      return
    }
    if (current === 'visiting') {
      return
    }
    const item = byId.get(id)
    if (!item?.active) {
      if (required) missingRequired.add(id)
      return
    }
    state.set(id, 'visiting')
    for (const dependency of item.requires) visit(dependency, true)
    for (const dependency of item.optional) visit(dependency, false)
    state.set(id, 'done')
    if (item.frontend) ordered.push(item)
  }

  for (const dependency of root.requires) visit(dependency, true)
  for (const dependency of root.optional) visit(dependency, false)
  return { items: ordered, missingRequired: [...missingRequired] }
}

function loopback(hostname: string): boolean {
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]'
}

/** 读取并校验 `pluginDev` 来源。只允许与宿主同主机或回环地址。 */
export function readPluginDevOrigin(href: string): string | undefined {
  const page = new URL(href)
  const raw = page.searchParams.get(pluginDevQuery)?.trim()
  if (!raw) {
    return undefined
  }
  let target: URL
  try {
    target = new URL(raw)
  } catch {
    throw Error('pluginDev 必须是完整的 HTTP(S) 来源地址')
  }
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) {
    throw Error('pluginDev 必须是无凭据的 HTTP(S) 来源地址')
  }
  if (target.pathname !== '/' || target.search || target.hash) {
    throw Error('pluginDev 只填写来源地址，不包含路径、查询或片段')
  }
  if (target.hostname !== page.hostname && !loopback(target.hostname)) {
    throw Error('pluginDev 必须与宿主同主机或位于回环地址')
  }
  return target.origin
}

export function pluginDevHmrEntryUrl(origin: string): string {
  return `${origin.replace(/\/+$/, '')}/@vite/client`
}

export async function loadPluginDev(origin: string, fetcher: typeof fetch = fetch): Promise<ActivePluginDev> {
  // 清单也带时间戳：调试服务会在开发时改 `entry` / `routes`，不能吃浏览器缓存。
  const endpoint = new URL(pluginDevEndpoint, origin)
  endpoint.searchParams.set('t', String(Date.now()))
  const response = await fetcher(endpoint, { cache: 'no-store' })
  if (!response.ok) {
    throw Error(`插件调试服务返回 HTTP ${response.status}`)
  }
  const descriptor = pluginDevDescriptor.parse(await response.json())
  const entry = new URL(descriptor.entry, origin)
  if (entry.origin !== origin) {
    throw Error('插件调试入口必须位于调试服务同源地址')
  }
  return { ...descriptor, origin }
}

function routePattern(route: string): string {
  return route.split('/').map((part) => {
    if (part === '*') return '.*'
    if (part.startsWith(':')) return '[^/]+'
    return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }).join('/')
}

/** 判断一个浏览器请求是否属于调试插件的后端路由。 */
export function matchesPluginDevRoute(pathname: string, routes: readonly string[]): boolean {
  return routes.some((route) => new RegExp(`^/api/plugins${routePattern(route)}$`).test(pathname))
}

/**
 * 把调试插件的相对 API 请求转到本地 Vite 开发服务；壳自己的 `/api/*` 不经过这里。
 * `nativeFetch` 由调用方注入，测试可以直接验证转发目标。
 */
export function createPluginDevFetch(
  nativeFetch: typeof fetch,
  dev: Pick<ActivePluginDev, 'origin' | 'routes'>,
  scopeOrigin: string,
): (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> {
  return (input, init) => {
    const raw = input instanceof Request ? input.url : input instanceof URL ? input.href : String(input)
    const url = new URL(raw, scopeOrigin)
    if (url.origin !== scopeOrigin || !matchesPluginDevRoute(url.pathname, dev.routes)) {
      return nativeFetch(input, init)
    }
    const target = new URL(`${url.pathname}${url.search}`, dev.origin)
    if (input instanceof Request) {
      return nativeFetch(new Request(target, input))
    }
    return nativeFetch(target, init)
  }
}
