import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import type { systemServices } from '../system/index.ts'
import { reviewIdentity } from './identity-review.ts'

export const identifier = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)
const identity = {tenant: identifier, user: identifier}
const credentials = z.strictObject({...identity, password: z.string().min(1)})
const fields = {...identity, user: identifier.refine(value => value.toLowerCase() !== 'admin'), role: z.enum(['operator','viewer'])}
const password = z.string().min(8).max(128)
const create = z.strictObject({...fields, password})
const update = z.strictObject({...fields, password: password.optional(), enabled: z.boolean(), reviewed:z.literal(true).optional()})
const page = z.object({o: z.coerce.number().int().min(0).default(0), s: z.coerce.number().int().min(1).max(100).default(20)})
const digest = (text: string) => createHash('sha256').update(text).digest()
type Principal = {user: string; tenant: string; role: 'admin' | 'viewer' | 'operator'}
export type Login = {principal: Readonly<Principal>; revision: number}
type Row = {username: string; tenant: string; account_role: 'viewer' | 'operator'; enabled: number; pending?:number}
const summary = (row: Row) => ({user: row.username, tenant: row.tenant, role: row.account_role, enabled: !!row.enabled, pending:row.pending ? true : undefined})
const reply = (data: unknown, status = 200) => Response.json(data, {status, headers:{'Cache-Control':'no-store'}})
const error = (code: number, msg: string) => reply({code,msg},code)

export class Accounts {
  private readonly secret: Buffer | undefined
  constructor(private readonly db: HostDatabase, adminPassword: string | undefined, private readonly system: ReturnType<typeof systemServices>) {
    this.secret = adminPassword === undefined ? undefined : digest(adminPassword)
  }

  async authenticate(req: Request): Promise<Login | undefined> {
    const input = req.headers.get('content-type')?.split(';')[0] === 'application/json'
      ? await req.json().catch(() => null)
      : {tenant:'default', user:'admin', password:await req.text()}
    const parsed = credentials.safeParse(input)
    if (!parsed.success) return
    const {tenant,user,password} = parsed.data
    if (user === 'admin') {
      if (this.secret === undefined || tenant !== 'default' || !timingSafeEqual(digest(password), this.secret)) return
      return {principal:Object.freeze({tenant,user,role:'admin'}),revision:0}
    }
    const [row] = await this.db.query<Row & {password_hash:string;revision:number}>(
      'SELECT account_role,password_hash,revision FROM studio_account WHERE tenant=? AND username=? AND enabled=1', [tenant,user])
    if (!row?.password_hash || !await Bun.password.verify(password,row.password_hash)) { return }
    if (!await this.system.roles.enabled(row.account_role) || !await this.system.tenants.allowed(tenant)) { return }
    return {principal:Object.freeze({tenant,user,role:row.account_role}),revision:row.revision}
  }

  async valid({principal,revision}: Login) {
    if (principal.role === 'admin') return true
    if (!await this.system.roles.enabled(principal.role) || !await this.system.tenants.allowed(principal.tenant)) { return false }
    const rows = await this.db.query('SELECT 1 FROM studio_account WHERE tenant=? AND username=? AND enabled=1 AND revision=?',
      [principal.tenant,principal.user,revision])
    return rows.length === 1
  }

  async manage(req: Request) {
    if (req.method === 'GET') {
      const query = Object.fromEntries(new URL(req.url).searchParams)
      if ('tenant' in query || 'user' in query) {
        const key = z.strictObject(identity).safeParse(query)
        if (!key.success) { return error(400,'请同时指定租户与账号') }
        try { return reply(await reviewIdentity(this.db,key.data.tenant,key.data.user)) }
        catch { return error(409,'无法读取历史授权，请核对迁移记录及组织数据') }
      }
      const params = page.safeParse(query)
      if (!params.success) return error(400,'分页参数不正确')
      const {o,s} = params.data
      const [count] = await this.db.query<{total:number|string}>('SELECT COUNT(*) AS total FROM studio_account')
      const rows = await this.db.query<Row>(`SELECT tenant,username,account_role,enabled,CASE WHEN password_hash='' THEN 1 ELSE 0 END AS pending
        FROM studio_account ORDER BY tenant,username LIMIT ? OFFSET ?`, [s,o])
      return reply({d:rows.map(summary), t:Number(count.total), p:{o,s}})
    }
    const editing = req.method === 'PATCH'
    const parsed = (editing ? update : create).safeParse(await req.json().catch(() => null))
    if (!parsed.success) return error(400,'请检查租户、账号、角色和密码长度（8 至 128 位），admin 为保留账号')
    const {tenant,user,role,password} = parsed.data
    const reviewed = 'reviewed' in parsed.data && parsed.data.reviewed
    if (reviewed) {
      try {
        if (!await reviewIdentity(this.db,tenant,user)) { return error(409,'未找到迁移记录') }
      } catch { return error(409,'历史授权不完整，请先核对迁移记录') }
    }
    const hash = password ? await Bun.password.hash(password, 'argon2id') : null
    const enabled = 'enabled' in parsed.data ? Number(parsed.data.enabled) : 1
    const canUpdatePending = enabled ? Boolean(hash && reviewed) : !hash
    const rows = editing
      ? await this.db.transaction(async tx => {
        if (role==='operator') {
          // 与插件角色写入按同一租户串行，避免切换全局角色时留下隐藏的成员关系。
          if (this.db.dialect==='postgres') { await tx.query('SELECT 1 FROM studio_tenant WHERE id=? FOR UPDATE',[tenant]) }
          const membership = await tx.query('SELECT 1 FROM studio_plugin_role_member WHERE tenant=? AND username=? LIMIT 1',[tenant,user])
          if (membership.length) { return null }
        }
        return tx.query<Row>(`UPDATE studio_account SET account_role=?,enabled=?,password_hash=COALESCE(?,password_hash),revision=revision+1
          WHERE tenant=? AND username=? AND (password_hash<>'' OR ?=1) RETURNING tenant,username,account_role,enabled`,
          [role,enabled,hash,tenant,user,Number(canUpdatePending)])
      })
      : await this.system.tenants.createAccount(tenant,tx => tx.query<Row>(`INSERT INTO studio_account(tenant,username,account_role,password_hash,enabled) VALUES(?,?,?,?,1)
          ON CONFLICT(tenant,username) DO NOTHING RETURNING tenant,username,account_role,enabled`, [tenant,user,role,hash]))
    if (editing && rows===null) { return error(409,'请先在插件角色中移除此账号，再改为全局操作员') }
    if (!rows) { return error(409,'租户不可用或账号数量已达上限') }
    if (editing && !rows.length && (await this.db.query(
      `SELECT 1 FROM studio_account WHERE tenant=? AND username=? AND password_hash=''`,[tenant,user])).length) {
      return error(409,'请同时启用迁移账号、设置新密码并确认已核对历史权限和同名画面授权')
    }
    if (!rows.length) return editing ? error(404,'账号不存在') : error(409,'该租户下账号已存在')
    return reply(summary(rows[0]),editing ? 200 : 201)
  }
}
