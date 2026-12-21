import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { z } from 'zod'

type Event = 'login' | 'logout' | 'operation'
type Principal = { tenant: string; user: string }
type Entry = {
  id: string | number; username: string | null; kind: Event; status: number
  module_name: string; method: string; route: string; ip: string
  client: string; trace_id: string; created_at: number | string
}
const pagination = z.object({
  pageNo: z.coerce.number().int().min(1).max(10_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(10),
  username: z.string().trim().max(64).regex(/^[^\x00]*$/).default(''),
})

// 只允许静态路径和模板入库，未知插件路径可能含有令牌、文件名或设备标识。
function routeOf(kind: Event, path: string): [string, string] {
  if (kind !== 'operation') { return ['登录认证', `/api/${kind}`] }
  if (path === '/api/accounts') { return ['账号管理', path] }
  if (path === '/api/plugin-roles') { return ['插件角色', path] }
  if (path === '/api/department-memberships') { return ['直属部门', path] }
  if (path === '/api/check' || path === '/api/upload') { return ['插件市场', path] }
  const market = /^\/api\/market\/[^/]+\/(install|disable|uninstall|auto-update)$/.exec(path)
  if (market) { return ['插件市场', `/api/market/:id/${market[1]}`] }
  if (/^\/api\/plugins\/system\/(dept|post|tenant|tenant-package|role)\/(create|update|delete)$/.test(path)) {
    return ['系统管理', path]
  }
  if (path.startsWith('/api/plugins/')) { return ['插件服务', '/api/plugins/*'] }
  return ['底座', '/api/*']
}

function clientOf(req: Request) {
  const agent = req.headers.get('user-agent') ?? ''
  if (agent.includes('Edg/')) { return 'Edge' }
  return /\b(Chrome|Firefox|Safari|Bun|curl)\//.exec(agent)?.[1] ?? '其他'
}

function project(row: Entry) {
  const common = {
    id: String(row.id), requestMethod: row.method, requestUrl: row.route,
    userIp: row.ip, userAgent: row.client, traceId: row.trace_id, createTime: Number(row.created_at),
  }
  const success = row.status >= 200 && row.status < 300
  if (row.kind !== 'operation') {
    return { ...common, username: row.username, logType: row.kind === 'login' ? 1 : 2, result: success ? 0 : 1 }
  }
  return {
    ...common, type: row.module_name, subType: row.method, userId: row.username, bizId: null,
    action: `${row.method} ${row.route} ${success ? '成功' : '失败'} (${row.status})`,
  }
}

export class Audit {
  constructor(private readonly db: HostDatabase) {}

  async init() {
    const id = this.db.dialect === 'sqlite' ? 'INTEGER PRIMARY KEY' : 'BIGSERIAL PRIMARY KEY'
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_audit (
      id ${id}, tenant TEXT NOT NULL, username TEXT, kind TEXT NOT NULL, status INTEGER NOT NULL,
      module_name TEXT NOT NULL, method TEXT NOT NULL, route TEXT NOT NULL, ip TEXT NOT NULL,
      client TEXT NOT NULL, trace_id TEXT NOT NULL, created_at BIGINT NOT NULL
    )`)
    await this.db.query('CREATE INDEX IF NOT EXISTS studio_audit_page ON studio_audit(tenant,kind,id DESC)')
  }

  async record(kind: Event, req: Request, ip: string, principal: Principal | undefined, status: number) {
    const [moduleName, route] = routeOf(kind, new URL(req.url).pathname)
    const values = [principal?.tenant ?? 'default', principal?.user ?? null, kind, status,
      moduleName, req.method, route, ip, clientOf(req), crypto.randomUUID(), Date.now()]
    await this.db.query(`INSERT INTO studio_audit
      (tenant,username,kind,status,module_name,method,route,ip,client,trace_id,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`, values)
  }

  async page(kind: 'login_log' | 'operate_log', tenant: string, query: URLSearchParams): Promise<Response> {
    const parsed = pagination.safeParse({
      ...Object.fromEntries(query), username: query.get('username__like') ?? query.get('username') ?? '',
    })
    if (!parsed.success) {
      return Response.json({ code: 400, msg: '请检查日志分页参数和用户名' }, { status: 400 })
    }
    const { pageNo, pageSize, username } = parsed.data
    const filter = kind === 'login_log' ? "kind IN ('login','logout')" : "kind='operation'"
    const values = [tenant]
    let where = `tenant=? AND ${filter}`
    if (username) {
      where += " AND LOWER(username) LIKE LOWER(?) ESCAPE '!'"
      values.push(`%${username.replace(/[!%_]/g, '!$&')}%`)
    }
    const [count] = await this.db.query<{ total: string | number }>(`SELECT COUNT(*) AS total FROM studio_audit WHERE ${where}`, values)
    const direction = query.get('orderDirection')?.toLowerCase() === 'asc' ? 'ASC' : 'DESC'
    const rows = await this.db.query<Entry>(`SELECT * FROM studio_audit WHERE ${where} ORDER BY id ${direction} LIMIT ? OFFSET ?`,
      [...values, pageSize, (pageNo - 1) * pageSize])
    return Response.json({ list: rows.map(project), total: Number(count.total) })
  }
}
