import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { z } from 'zod'

type Event = 'login' | 'logout' | 'operation'
type Principal = { tenant: string; user: string }
type Entry = {
  id: string | number; username: string | null; kind: Event; status: number
  source: string; module_name: string; method: string; route: string; action: string
  target: string | null; biz_id: string | null; detail: string | null
  ip: string; client: string; trace_id: string; created_at: number | string
  expires_at: number | string
}
type OperationMeta = {
  source?: string
  route?: string
  action?: string
  target?: string
  bizId?: string
  detail?: unknown
}
type Source = { id: string; title?: string; icon?: string; order: number }

const DAY = 86_400_000
export const DEFAULT_OPERATION_LOG_TTL_MS = 30 * DAY

const builtinSources: readonly Source[] = [
  { id: 'shell', title: '底座操作', icon: 'operation', order: 0 },
  { id: 'login', title: '登录日志', icon: 'key', order: 10 },
  { id: 'runtime-crud', title: '运行期资源', icon: 'menu', order: 100 },
]

const pagination = z.object({
  pageNo: z.coerce.number().int().min(1).max(10_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(10),
  username: z.string().trim().max(64).regex(/^[^\x00]*$/).default(''),
  action: z.string().trim().max(128).regex(/^[^\x00]*$/).default(''),
})

const sourceId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const builtinSourceIds = new Set(builtinSources.map(source => source.id))

const pluginVerbs: Readonly<Record<string, string>> = {
  POST: '执行插件操作', PUT: '修改插件数据', PATCH: '修改插件数据', DELETE: '删除插件数据',
}
const shellVerbs: Readonly<Record<string, string>> = {
  POST: '执行系统操作', PUT: '修改系统数据', PATCH: '修改系统数据', DELETE: '删除系统数据',
}
const systemTargets: Readonly<Record<string, string>> = {
  dept: '部门', post: '岗位', tenant: '租户', 'tenant-package': '租户套餐', role: '角色',
}
const systemVerbs: Readonly<Record<string, string>> = { create: '新增', update: '修改', delete: '删除' }
const marketVerbs: Readonly<Record<string, string>> = {
  install: '安装插件', uninstall: '卸载插件', disable: '停用插件', 'auto-update': '切换插件自动更新',
}

/**
 * 底座自身写操作的业务名称。
 *
 * 操作日志的「操作内容」是给人看的，接口地址只在「请求地址」列出现；
 * 未登记的插件写请求由 `pluginVerbs` 兜底，也不会退回成 URL。
 */
function describeOperation(method: string, path: string): { module: string; action: string } | undefined {
  if (path === '/api/session/tenant') return { module: '会话', action: '切换租户' }
  if (path === '/api/settings') return { module: '个人设置', action: '保存个人设置' }
  if (path === '/api/views') return { module: '视图管理', action: method === 'DELETE' ? '删除视图' : '保存视图' }
  if (path === '/api/role-views') return { module: '视图管理', action: '保存角色视图权限' }
  if (path === '/api/role-permissions') return { module: '权限管理', action: '保存角色权限' }
  if (path === '/api/menu-catalog') return { module: '权限管理', action: '同步菜单目录' }
  if (path === '/api/accounts') return { module: '账号管理', action: method === 'POST' ? '新增账号' : '修改账号' }
  if (path === '/api/plugin-roles') return { module: '插件角色', action: '保存插件角色' }
  if (path === '/api/department-memberships') return { module: '直属部门', action: '保存直属部门' }
  if (path === '/api/check') return { module: '插件市场', action: '检查插件更新' }
  if (path === '/api/upload') return { module: '插件市场', action: '上传插件包' }
  if (path === '/api/agent/page-prompt') return { module: '页面助手', action: '保存页面提示词' }
  if (path === '/api/agent/pi-config') return { module: '页面助手', action: '保存模型配置' }
  const market = /^\/api\/market\/[^/]+\/(install|uninstall|disable|auto-update)$/.exec(path)
  if (market) return { module: '插件市场', action: marketVerbs[market[1]!]! }
  if (path.startsWith('/api/plugins/runtime-crud/')) {
    return { module: '运行期资源', action: shellVerbs[method] ?? '执行运行期资源操作' }
  }
  const system = /^\/api\/plugins\/system\/(dept|post|tenant|tenant-package|role)\/(create|update|delete)$/.exec(path)
  if (system) return { module: '系统管理', action: `${systemVerbs[system[2]!]}${systemTargets[system[1]!]}` }
  if (path.startsWith('/api/plugins/')) return { module: '插件服务', action: pluginVerbs[method] ?? '执行插件操作' }
  return { module: '底座', action: shellVerbs[method] ?? '执行系统操作' }
}

// 只允许静态路径和模板入库，未知插件路径可能含有令牌、文件名或设备标识。
function routeOf(kind: Event, path: string): [string, string] {
  if (kind !== 'operation') { return ['登录认证', `/api/${kind}`] }
  if (path === '/api/accounts') { return ['账号管理', path] }
  if (path === '/api/plugin-roles') { return ['插件角色', path] }
  if (path === '/api/department-memberships') { return ['直属部门', path] }
  if (path === '/api/check' || path === '/api/upload') { return ['插件市场', path] }
  const market = /^\/api\/market\/[^/]+\/(install|disable|uninstall|auto-update)$/.exec(path)
  if (market) { return ['插件市场', `/api/market/:id/${market[1]}`] }
  if (path.startsWith('/api/plugins/runtime-crud/')) { return ['运行期资源', '/api/plugins/runtime-crud/*'] }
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

function detailOf(value: unknown): string | null {
  if (value === undefined) return null
  try {
    const text = JSON.stringify(value)
    if (text === undefined) return null
    return text.length <= 8192 ? text : JSON.stringify({ truncated: true, bytes: text.length })
  } catch {
    return JSON.stringify({ unserializable: true })
  }
}

function parsedDetail(value: string | null): unknown {
  if (value === null) return null
  try { return JSON.parse(value) } catch { return value }
}

/** 旧版本把「方法 + 接口地址」直接写进操作内容；展示时改成业务名称，历史行也能立即变好读。 */
const legacyAction = /^(?:GET|HEAD|POST|PUT|PATCH|DELETE) \/\S*/
function actionOf(row: Entry): string {
  if (row.action && !legacyAction.test(row.action)) return row.action
  return describeOperation(row.method, row.route)?.action || row.action || ''
}

function project(row: Entry) {
  const success = row.status >= 200 && row.status < 300
  const common = {
    id: String(row.id), source: row.source, requestMethod: row.method, requestUrl: row.route,
    userIp: row.ip, userAgent: row.client, traceId: row.trace_id, createTime: Number(row.created_at),
    expiresAt: Number(row.expires_at), result: success ? 0 : 1,
  }
  if (row.kind !== 'operation') {
    const action = row.kind === 'logout' ? '退出登录' : success ? '登录成功' : '登录失败'
    return { ...common, username: row.username, userId: row.username, target: null, action, logType: row.kind === 'login' ? 1 : 2 }
  }
  return {
    ...common, type: row.module_name, subType: row.method || row.source, userId: row.username,
    bizId: row.biz_id, target: row.target, detail: parsedDetail(row.detail),
    action: actionOf(row) || `${row.method} ${row.route} ${success ? '成功' : '失败'} (${row.status})`,
  }
}

export class Audit {
  private readonly sources = new Map<string, Source>()
  private readonly now: () => number
  private readonly ttlMs: number
  /** 插件 id → 制品显示名；由宿主用市场清单提供，保证 tab 与插件名一致。 */
  private titleOf: (source: string) => string | undefined = () => undefined

  constructor(private readonly db: HostDatabase, options: { now?: () => number; ttlMs?: number } = {}) {
    this.now = options.now ?? Date.now
    this.ttlMs = options.ttlMs ?? DEFAULT_OPERATION_LOG_TTL_MS
    if (!Number.isSafeInteger(this.ttlMs) || this.ttlMs < 1) throw new Error('操作日志 TTL 必须是正整数毫秒')
    for (const source of builtinSources) this.sources.set(source.id, source)
  }

  async init() {
    const id = this.db.dialect === 'sqlite' ? 'INTEGER PRIMARY KEY' : 'BIGSERIAL PRIMARY KEY'
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_audit (
      id ${id}, tenant TEXT NOT NULL, username TEXT, kind TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'shell',
      status INTEGER NOT NULL, module_name TEXT NOT NULL, method TEXT NOT NULL, route TEXT NOT NULL,
      action TEXT NOT NULL DEFAULT '', target TEXT, biz_id TEXT, detail TEXT,
      ip TEXT NOT NULL, client TEXT NOT NULL, trace_id TEXT NOT NULL,
      created_at BIGINT NOT NULL, expires_at BIGINT NOT NULL DEFAULT 0
    )`)
    const columns = new Set(await this.columnNames())
    for (const [name, definition] of [
      ['source', "TEXT NOT NULL DEFAULT 'shell'"],
      ['action', "TEXT NOT NULL DEFAULT ''"],
      ['target', 'TEXT'],
      ['biz_id', 'TEXT'],
      ['detail', 'TEXT'],
      ['expires_at', 'BIGINT NOT NULL DEFAULT 0'],
    ] as const) {
      if (!columns.has(name)) await this.db.query(`ALTER TABLE studio_audit ADD COLUMN ${name} ${definition}`)
    }
    await this.db.query("UPDATE studio_audit SET source='login' WHERE kind IN ('login','logout') AND source='shell'")
    await this.db.query('UPDATE studio_audit SET expires_at=created_at+? WHERE expires_at=0', [this.ttlMs])
    await this.db.query('CREATE INDEX IF NOT EXISTS studio_audit_page ON studio_audit(tenant,kind,id DESC)')
    await this.db.query('CREATE INDEX IF NOT EXISTS studio_audit_source_page ON studio_audit(tenant,source,id DESC)')
    await this.db.query('CREATE INDEX IF NOT EXISTS studio_audit_expiry ON studio_audit(expires_at)')
    await this.purgeExpired()
  }

  private async columnNames(): Promise<string[]> {
    if (this.db.dialect === 'sqlite') {
      const rows = await this.db.query<{ name: string }>("PRAGMA table_info('studio_audit')")
      return rows.map(row => row.name)
    }
    const rows = await this.db.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='studio_audit'",
    )
    return rows.map(row => row.column_name)
  }

  /** 宿主提供插件显示名（制品清单的 name）；插件注册的标题只作兜底。 */
  setSourceTitleResolver(resolve: (source: string) => string | undefined) {
    this.titleOf = resolve
  }

  private titleFor(id: string): string {
    const registered = this.sources.get(id)
    if (builtinSourceIds.has(id)) return registered?.title ?? id
    return this.titleOf(id)?.trim() || registered?.title || id
  }

  /**
   * 注册插件日志 tab；来源标识由宿主固定为插件 id，插件只能覆盖图标和排序，
   * 避免插件把 tab 命名成别的插件或内置分类。
   */
  registerSource(owner: string, input: { title?: string; icon?: string; order?: number }): () => void {
    if (!sourceId.test(owner)) throw new Error('非法插件日志来源标识')
    if (builtinSourceIds.has(owner)) throw new Error('不能覆盖内置操作日志来源')
    const title = input.title === undefined ? undefined : input.title.trim()
    if (title !== undefined && (!title || title.length > 64)) throw new Error('操作日志来源标题必须是 1 至 64 个字符')
    const order = input.order === undefined ? 100 : Number(input.order)
    if (!Number.isFinite(order)) throw new Error('操作日志来源排序必须是数字')
    const source: Source = {
      id: owner, order,
      ...(title ? { title } : {}),
      ...(input.icon?.trim() ? { icon: input.icon.trim().slice(0, 64) } : {}),
    }
    this.sources.set(owner, source)
    return () => {
      if (this.sources.get(owner) === source) this.sources.delete(owner)
    }
  }

  async listSources(tenant: string): Promise<Source[]> {
    await this.purgeExpired()
    const now = this.now()
    const rows = await this.db.query<{ source: string }>(
      `SELECT DISTINCT source FROM studio_audit
       WHERE tenant=? AND expires_at>? AND kind='operation' ORDER BY source`, [tenant, now])
    const observed = new Set(rows.map(row => row.source).filter(source => sourceId.test(source)))
    for (const source of this.sources.keys()) observed.add(source)
    const sources = [...observed].map(id => ({
      id,
      title: this.titleFor(id),
      ...(this.sources.get(id)?.icon ? { icon: this.sources.get(id)!.icon } : {}),
      order: this.sources.get(id)?.order ?? 1000,
    }))
    return sources.sort((left, right) => left.order - right.order || left.title.localeCompare(right.title))
  }

  async record(kind: Event, req: Request, ip: string, principal: Principal | undefined, status: number, meta: OperationMeta = {}) {
    const path = new URL(req.url).pathname
    const [routeModule, fallbackRoute] = routeOf(kind, path)
    const described = kind === 'operation' ? describeOperation(req.method, path) : undefined
    const route = meta.route ?? fallbackRoute
    const moduleName = described?.module ?? routeModule
    const source = meta.source ?? (kind === 'operation' ? 'shell' : 'login')
    const success = status >= 200 && status < 300
    // 操作内容永远是业务名称，接口地址只出现在「请求地址」列。
    const action = kind === 'operation'
      ? meta.action?.trim() || described?.action || `${req.method} ${route} ${success ? '成功' : '失败'} (${status})`
      : ''
    const createdAt = this.now()
    await this.db.query(`INSERT INTO studio_audit
      (tenant,username,kind,source,status,module_name,method,route,action,target,biz_id,detail,ip,client,trace_id,created_at,expires_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
      principal?.tenant ?? 'default', principal?.user ?? null, kind, source, status,
      moduleName, req.method, route, action, meta.target ?? null, meta.bizId ?? null,
      detailOf(meta.detail), ip, clientOf(req), crypto.randomUUID(), createdAt, createdAt + this.ttlMs,
    ])
  }

  /** SDK `std:operation-log.record` 的宿主实现；TTL 始终由宿主策略决定。 */
  async recordOperation(owner: string, principal: Principal, entry: {
    action: string; target?: string; bizId?: string; result?: 'success' | 'failure'; detail?: unknown
  }, req?: Request) {
    if (!sourceId.test(owner)) throw new Error('非法插件日志来源标识')
    const action = entry.action.trim()
    if (!action) throw new Error('操作日志内容不能为空')
    const path = req ? new URL(req.url).pathname : ''
    const [, route] = routeOf('operation', path)
    const createdAt = this.now()
    await this.db.query(`INSERT INTO studio_audit
      (tenant,username,kind,source,status,module_name,method,route,action,target,biz_id,detail,ip,client,trace_id,created_at,expires_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
      principal.tenant, principal.user, 'operation', owner, entry.result === 'failure' ? 500 : 200,
      '插件服务', req?.method ?? '', req ? route : '', action.slice(0, 255),
      entry.target?.slice(0, 512) ?? null, entry.bizId?.slice(0, 255) ?? null, detailOf(entry.detail),
      '', req ? clientOf(req) : '插件', crypto.randomUUID(), createdAt, createdAt + this.ttlMs,
    ])
  }

  async purgeExpired(now = this.now()) {
    await this.db.query('DELETE FROM studio_audit WHERE expires_at<=?', [now])
  }

  async page(kind: 'login_log' | 'operate_log', tenant: string, query: URLSearchParams): Promise<Response> {
    const source = kind === 'operate_log' ? query.get('source')?.trim() : undefined
    const where = ['tenant=?', kind === 'login_log' ? "kind IN ('login','logout')" : "kind='operation'"]
    const values: (string | number)[] = [tenant]
    if (source) {
      if (!sourceId.test(source)) return Response.json({ code: 400, msg: '操作日志来源标识不合法' }, { status: 400 })
      where.push('source=?')
      values.push(source)
    }
    return this.pageWhere(where, values, query)
  }

  async pageSource(source: string, tenant: string, query: URLSearchParams): Promise<Response> {
    if (!sourceId.test(source)) return Response.json({ code: 400, msg: '操作日志来源标识不合法' }, { status: 400 })
    const values: (string | number)[] = [tenant]
    if (source === 'login') return this.pageWhere(['tenant=?', "kind IN ('login','logout')"], values, query)
    values.push(source)
    return this.pageWhere(['tenant=?', "kind='operation'", 'source=?'], values, query)
  }

  private async pageWhere(initial: readonly string[], initialValues: (string | number)[], query: URLSearchParams): Promise<Response> {
    await this.purgeExpired()
    const parsed = pagination.safeParse({
      ...Object.fromEntries(query),
      username: query.get('username__like') ?? query.get('username') ?? '',
      action: query.get('action__like') ?? query.get('action') ?? '',
    })
    if (!parsed.success) {
      return Response.json({ code: 400, msg: '请检查日志分页参数、用户名或操作内容' }, { status: 400 })
    }
    const { pageNo, pageSize, username, action } = parsed.data
    const values = [...initialValues, this.now()]
    const where = [...initial, 'expires_at>?']
    if (username) {
      where.push("LOWER(username) LIKE LOWER(?) ESCAPE '!'")
      values.push(`%${username.replace(/[!%_]/g, '!$&')}%`)
    }
    if (action) {
      where.push("LOWER(action) LIKE LOWER(?) ESCAPE '!'")
      values.push(`%${action.replace(/[!%_]/g, '!$&')}%`)
    }
    const condition = where.join(' AND ')
    const [count] = await this.db.query<{ total: string | number }>(`SELECT COUNT(*) AS total FROM studio_audit WHERE ${condition}`, values)
    const direction = query.get('orderDirection')?.toLowerCase() === 'asc' ? 'ASC' : 'DESC'
    const rows = await this.db.query<Entry>(`SELECT * FROM studio_audit WHERE ${condition} ORDER BY id ${direction} LIMIT ? OFFSET ?`,
      [...values, pageSize, (pageNo - 1) * pageSize])
    return Response.json({ list: rows.map(project), total: Number(count.total) })
  }
}
