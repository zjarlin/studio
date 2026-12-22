import type { Login } from './accounts.ts'
import type { Manifest } from '../model/artifact.ts'
type RequestPrincipal = Login['principal'] & {readonly actions?:readonly string[]}
type Handler = (req: Request, principal: RequestPrincipal) => Response | Promise<Response>
type Route = {handler:Handler;path?:string;owner?:string;actions?:Manifest['scopedActions'];source?:string}

export function scopedPrincipal(principal:Login['principal'],route:Route,grants:string[],requestKey:string):RequestPrincipal {
  if (!route.owner || principal.role!=='viewer') { return principal }
  if (grants.includes(route.owner)) { return Object.freeze({...principal,role:'operator' as const}) }
  const allowed = route.actions?.filter(action=>grants.includes(`${route.owner}:${action.code}`)) ?? []
  if (!allowed.length) { return principal }
  const matches = allowed.some(action=>action.requests.includes(requestKey))
  return Object.freeze({...principal,role:matches ? 'operator' as const : 'viewer' as const,
    actions:Object.freeze(allowed.map(action=>action.code))})
}

export function pluginMethodStatus(
  method: string,
  path: string,
  origin: string | null,
  expected: string | readonly string[],
) {
  if (method === 'GET') return
  if (path.startsWith('/api/plugins/') || path.startsWith('/api/lowcode/')) {
    if (method === 'HEAD') return
    if (!['POST','PUT','PATCH','DELETE'].includes(method)) return 405
  } else if (method !== 'POST' && !(path === '/api/accounts' && method === 'PATCH')
    && !(path === '/api/agent/settings' && method === 'PUT')
    && !(path === '/api/agent/page-prompt' && method === 'PUT')
    && !(path === '/api/agent/pi-config' && method === 'PUT')
    && !(path === '/api/settings' && method === 'PUT')
    && !(path === '/api/role-views' && method === 'PUT')
    && !(path === '/api/role-permissions' && method === 'PUT')
    && !(path === '/api/menu-catalog' && method === 'PUT')
    && !(path === '/api/market/settings' && method === 'PUT')
    && !(path === '/api/views' && (method === 'PUT' || method === 'DELETE'))) return 405
  const allowed = typeof expected === 'string' ? [expected] : expected
  if (origin === null || !allowed.includes(origin)) return 403
}

export class PluginRoutes {
  private readonly handlers = new Map<string, Route>()

  register(path: string, handler: Handler, owner?:string,actions?:Manifest['scopedActions'],source?:string) {
    if (!/^\/[\w-]+(?:\/[\w-]+)*(?:\/\*)?$/.test(path) || this.handlers.has(path)) {
      throw new Error('非法或重复的插件路径')
    }
    const entry = {handler,path,owner,actions,source}
    this.handlers.set(path, entry)
    return () => {
      if (this.handlers.get(path) === entry) { this.handlers.delete(path) }
    }
  }

  resolve(path: string) {
    return this.match(path)?.handler
  }

  match(path:string) {
    const exact = this.handlers.get(path)
    if (exact) return exact
    // 只匹配完整路径段，优先使用更具体的子路由。
    for (let i = path.lastIndexOf('/'); i > 0; i = path.lastIndexOf('/', i - 1)) {
      const nested = this.handlers.get(path.slice(0,i) + '/*')
      if (nested) return nested
    }
  }
}
