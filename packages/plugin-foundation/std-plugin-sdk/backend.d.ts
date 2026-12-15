import type { PluginContext } from './index.js'
export { definePlugin } from './index.js'
export interface Database {
  query<T>(sql: string, values?: readonly (string | number | Uint8Array | null)[]): Promise<T[]>
}
export declare function db(ctx: PluginContext): Database
export type Principal = Readonly<{
  user: string
  tenant: string
  role?: 'admin' | 'operator' | 'viewer'
  actions?: readonly string[]
}>
export declare function http(ctx: PluginContext, path: string, handler: (request: Request, principal: Principal) => Response | Promise<Response>): void
