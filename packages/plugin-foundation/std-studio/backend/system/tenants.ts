import { randomInt } from 'node:crypto'
import type { Database } from '@zjarlin/plugin-sdk/backend'
import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { z } from 'zod'

type Kind = 'tenant' | 'tenant_package'
const tables = { tenant: 'studio_tenant', tenant_package: 'studio_tenant_package' }
const error = (code: number, msg: string) => Response.json({ code, msg }, { status: code })
const id = z.union([z.string(), z.number().int().positive().transform(String)]).pipe(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/))
const status = z.union([z.literal(0), z.literal(1), z.literal('0'), z.literal('1')]).transform(Number)
const common = z.object({ id: id.optional(), name: z.string().trim().min(1).max(128), status })
const packageInput = common.extend({ remark: z.string().max(1000).nullish() })
const empty = (value: unknown) => value === '' ? null : value
const time = z.union([
  z.number().int().nonnegative(), z.string().regex(/^\d{1,15}$/).transform(Number),
  z.string().regex(/^\d{4}-\d\d-\d\d[ T]/).transform(Date.parse),
]).pipe(z.number().int().min(0).max(8640000000000000))
const tenantInput = common.extend({
  contactName: z.string().max(128).nullish(), contactMobile: z.string().max(64).nullish(),
  packageId: z.preprocess(empty, id.nullish()),
  accountCount: z.preprocess(empty, z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]).pipe(z.number().int().min(0).max(2147483647)).nullish()),
  expireTime: z.preprocess(empty, time.nullish()),
})
const search = z.object({
  pageNo: z.coerce.number().int().min(1).max(10000000).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(10),
  name: z.string().trim().max(128).nullable(), status: status.nullable(),
})
const active = `t.status=1 AND (t.expire_time IS NULL OR t.expire_time>?)
  AND (t.package_id IS NULL OR EXISTS (SELECT 1 FROM studio_tenant_package p WHERE p.id=t.package_id AND p.status=1))`
type Row = { id: string; name: string; status: number; created: string | number; updated: string | number;
  contact_name: string | null; contact_mobile: string | null; package_id: string | null; account_count: number | null;
  expire_time: string | number | null; remark: string | null }

export class Tenants {
  constructor(private readonly db: HostDatabase) {}

  async init() {
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_tenant_package (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, status INTEGER NOT NULL CHECK (status IN (0,1)),
      remark TEXT, created BIGINT NOT NULL, updated BIGINT NOT NULL)`)
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_tenant (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, status INTEGER NOT NULL CHECK (status IN (0,1)),
      contact_name TEXT, contact_mobile TEXT, package_id TEXT REFERENCES studio_tenant_package(id),
      account_count INTEGER, expire_time BIGINT, created BIGINT NOT NULL, updated BIGINT NOT NULL)`)
    await this.ensure('default')
    const now = Date.now()
    await this.db.query(`INSERT INTO studio_tenant(id,name,status,created,updated)
      SELECT DISTINCT tenant,tenant,1,CAST(? AS BIGINT),CAST(? AS BIGINT) FROM studio_account WHERE 1=1 ON CONFLICT(id) DO NOTHING`, [now, now])
  }

  async ensure(tenant: string, tx: Database = this.db) {
    const now = Date.now()
    await tx.query(`INSERT INTO studio_tenant(id,name,status,created,updated) VALUES(?,?,1,?,?) ON CONFLICT(id) DO NOTHING`,
      [tenant, tenant, now, now])
  }

  async allowed(tenant: string) {
    const rows = await this.db.query(`SELECT 1 FROM studio_tenant t WHERE t.id=? AND ${active}`, [tenant, Date.now()])
    return rows.length === 1
  }

  private async lock(tx: Database, kind: Kind, key: string) {
    const lock = this.db.dialect === 'postgres' ? ' FOR UPDATE' : ''
    const rows = await tx.query(`SELECT id FROM ${tables[kind]} WHERE id=?${lock}`, [key])
    return rows.length === 1
  }

  async createAccount<T>(tenant: string, insert: (tx: Database) => Promise<T>): Promise<T | undefined> {
    return this.db.transaction(async tx => {
      await this.ensure(tenant, tx)
      await this.lock(tx, 'tenant', tenant)
      const rows = await tx.query(`SELECT 1 FROM studio_tenant t WHERE t.id=? AND ${active}
        AND (t.account_count IS NULL OR t.account_count>(SELECT COUNT(*) FROM studio_account WHERE tenant=t.id))`, [tenant, Date.now()])
      if (rows.length === 0) { return undefined }
      return insert(tx)
    })
  }

  async page(kind: Kind, tenant: string, query: URLSearchParams) {
    if (tenant !== 'default') { return error(403, '只有平台管理员可查看租户和套餐') }
    const parsed = search.safeParse({ ...Object.fromEntries(query), name: query.get('name__like') ?? query.get('name'),
      status: query.get('status__eq') ?? query.get('status') })
    if (!parsed.success) { return error(400, '请检查分页、名称和状态参数') }
    const { pageNo, pageSize, name, status } = parsed.data
    const params: (number | string)[] = []
    let where = `FROM ${tables[kind]} WHERE 1=1`
    if (name) {
      where += ` AND LOWER(name) LIKE LOWER(?) ESCAPE '!'`
      params.push(`%${name.replace(/[!_%]/g, '!$&')}%`)
    }
    if (status !== null) {
      where += ' AND status=?'
      params.push(status)
    }
    const [count] = await this.db.query<{ total: string | number }>(`SELECT COUNT(*) AS total ${where}`, params)
    const rows = await this.db.query<Row>(`SELECT * ${where} ORDER BY created DESC,id LIMIT ? OFFSET ?`,
      [...params, pageSize, (pageNo - 1) * pageSize])
    const list = rows.map(row => ({
      id: row.id, name: row.name, status: row.status, createTime: Number(row.created), updateTime: Number(row.updated),
      ...(kind === 'tenant_package' ? { remark: row.remark } : {
        contactName: row.contact_name, contactMobile: row.contact_mobile, packageId: row.package_id,
        accountCount: row.account_count, expireTime: row.expire_time === null ? null : Number(row.expire_time),
      }),
    }))
    return Response.json({ list, total: Number(count.total) })
  }

  async write(kind: Kind, tenant: string, req: Request) {
    if (tenant !== 'default') { return error(403, '只有平台管理员可管理租户和套餐') }
    const url = new URL(req.url)
    const action = url.pathname.split('/').pop()
    if (action === 'delete' && req.method === 'DELETE') {
      const key = id.safeParse(url.searchParams.get('id'))
      if (!key.success) { return error(400, '编号无效') }
      return this.remove(kind, key.data)
    }
    const create = action === 'create' && req.method === 'POST'
    if (!create && !(action === 'update' && req.method === 'PUT')) { return error(405, '请求方法错误') }
    const input = kind === 'tenant' ? tenantInput : packageInput
    const parsed = input.safeParse(await req.json().catch(() => null))
    if (!parsed.success) { return error(400, '请检查名称、状态、套餐编号、账号额度和过期时间') }
    const key = create ? String(randomInt(100000000000, 1000000000000)) : parsed.data.id
    if (!key) { return error(400, '缺少编号') }
    if (kind === 'tenant' && key === 'default') { return error(409, '默认租户受保护，不允许修改') }
    return this.db.transaction(async tx => {
      if (!create && !await this.lock(tx, kind, key)) { return error(404, '记录不存在') }
      const fields = kind === 'tenant' ? 'contact_name,contact_mobile,package_id,account_count,expire_time' : 'remark'
      const data = parsed.data
      const values: (string | number | null)[] = [data.name, data.status]
      if (kind === 'tenant') {
        const info = data as z.infer<typeof tenantInput>
        if (info.packageId && !await this.lock(tx, 'tenant_package', info.packageId)) { return error(409, '租户套餐不存在') }
        if (info.accountCount != null && info.accountCount < await this.accountCount(tx, key)) {
          return error(409, '账号额度不能低于现有账号数')
        }
        values.push(info.contactName ?? null, info.contactMobile ?? null, info.packageId ?? null, info.accountCount ?? null, info.expireTime ?? null)
      } else {
        values.push((data as z.infer<typeof packageInput>).remark ?? null)
      }
      const now = Date.now()
      if (create) {
        const placeholders = values.map(() => '?').join(',')
        await tx.query(`INSERT INTO ${tables[kind]}(name,status,${fields},created,updated,id) VALUES(${placeholders},?,?,?)`, [...values, now, now, key])
      } else {
        const assignments = fields.split(',').map(field => `${field}=?`).join(',')
        await tx.query(`UPDATE ${tables[kind]} SET name=?,status=?,${assignments},updated=? WHERE id=?`, [...values, now, key])
        const filter = kind === 'tenant' ? 'tenant=?' : 'tenant IN (SELECT id FROM studio_tenant WHERE package_id=?)'
        await tx.query(`UPDATE studio_account SET revision=revision+1 WHERE ${filter}`, [key])
      }
      return Response.json(create ? key : true)
    })
  }

  private async accountCount(tx: Database, tenant: string) {
    const [count] = await tx.query<{ total: string | number }>('SELECT COUNT(*) AS total FROM studio_account WHERE tenant=?', [tenant])
    return Number(count.total)
  }

  private async remove(kind: Kind, key: string) {
    if (kind === 'tenant' && key === 'default') { return error(409, '默认租户不允许删除') }
    return this.db.transaction(async tx => {
      if (!await this.lock(tx, kind, key)) { return error(404, '记录不存在') }
      const usage = kind === 'tenant' ? 'studio_account WHERE tenant=?' : 'studio_tenant WHERE package_id=?'
      const rows = await tx.query(`SELECT 1 FROM ${usage} LIMIT 1`, [key])
      if (rows.length) { return error(409, kind === 'tenant' ? '租户下还有账号，不能删除' : '套餐已分配给租户，不能删除') }
      await tx.query(`DELETE FROM ${tables[kind]} WHERE id=?`, [key])
      return Response.json(true)
    })
  }
}
