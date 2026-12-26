import type { Database } from '@zjarlin/plugin-sdk/backend'
import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { z } from 'zod'

const tables = {dept:'studio_department', post:'studio_post'} as const
type Kind = keyof typeof tables
const id = z.union([z.number(), z.string().regex(/^[1-9]\d*$/)]).transform(Number).pipe(z.number().int().positive())
const status = z.union([z.literal(0), z.literal(1), z.literal('0'), z.literal('1')]).transform(Number)
const base = {
  name: z.string().trim().min(1).max(128), status,
  sort: z.number().int().min(-2147483648).max(2147483647).nullish(),
}
export const department = z.strictObject({
  ...base,
  parentId: z.preprocess(value => value === '' || value === '0' || value === 0 ? null : value, id.nullish()),
  leaderUserId: z.union([z.string().trim().regex(/^([1-9]\d{0,18})?$/), id]).nullish(),
  phone: z.string().trim().regex(/^[+\d ()-]{0,32}$/).nullish(),
  email: z.union([z.email().max(254), z.literal('')]).nullish(),
})
export const post = z.strictObject({
  ...base, name: base.name.or(z.literal('')).nullish(),
  code: z.string().trim().min(1).max(64), remark: z.string().trim().max(1000).nullish(),
})
const paging = z.object({
  pageNo: z.coerce.number().int().min(1).max(10000000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(10),
  name: z.string().max(128).optional(), code: z.string().max(64).optional(), status: status.optional(),
  orderBy: z.enum(['id','name','sort','status','code','createTime','updateTime']).default('sort'),
  orderDirection: z.enum(['asc','desc']).default('asc'),
})
const error = (code: number, msg: string) => Response.json({code,msg},{status:code})
const notFound = () => error(404,'记录不存在或已删除')

export class Organization {
  constructor(private readonly db: HostDatabase) {}

  async init() {
    const key = this.db.dialect === 'postgres' ? 'BIGSERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT'
    const columns = `id ${key}, tenant TEXT NOT NULL, name TEXT NOT NULL, sort INTEGER NOT NULL,
      status INTEGER NOT NULL, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL`
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_department (${columns},
      parent_id BIGINT, leader_user_id TEXT, phone TEXT, email TEXT,
      UNIQUE(tenant,id), FOREIGN KEY(tenant,parent_id) REFERENCES studio_department(tenant,id))`)
    await this.db.query('CREATE INDEX IF NOT EXISTS studio_department_parent ON studio_department(tenant,parent_id)')
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_post (${columns},
      code TEXT NOT NULL, remark TEXT, UNIQUE(tenant,code))`)
  }

  async page(kind: Kind, tenant: string, query: URLSearchParams): Promise<Response> {
    const filters = Object.fromEntries([...query].filter(([,value]) => value !== ''))
    const params = paging.safeParse({
      ...filters,name:filters.name__like ?? filters.name,code:filters.code__like ?? filters.code,status:filters.status__eq ?? filters.status,
    })
    if (!params.success || (kind === 'dept' && params.data.orderBy === 'code')) {
      return error(400,'请检查分页参数、状态和排序字段')
    }
    const {name,code,status,pageSize,pageNo,orderBy,orderDirection} = params.data
    const conditions = ['tenant=?']
    const values: (string | number)[] = [tenant]
    for (const [column,text] of [['name',name],['code',kind === 'post' ? code : undefined]]) {
      if (!text) { continue }
      conditions.push(`LOWER(${column}) LIKE LOWER(?) ESCAPE '!'`)
      values.push(`%${text.replace(/[!_%]/g,'!$&')}%`)
    }
    if (status !== undefined) {
      conditions.push('status=?')
      values.push(status)
    }
    const from = `FROM ${tables[kind]} t WHERE ${conditions.join(' AND ')}`
    const order = {id:'id',name:'name',sort:'sort',status:'status',code:'code',createTime:'created_at',updateTime:'updated_at'}[orderBy]
    const extra = kind === 'post' ? 'code,remark' : `parent_id AS "parentId",leader_user_id AS "leaderUserId",phone,email,
      NOT EXISTS(SELECT 1 FROM studio_department c WHERE c.tenant=t.tenant AND c.parent_id=t.id) AS "leafFlag"`
    const [count] = await this.db.query<{total:string | number}>(`SELECT COUNT(*) AS total ${from}`,values)
    const rows = await this.db.query<Record<string,unknown>>(`SELECT id,name,sort,status,created_at,updated_at,${extra} ${from}
      ORDER BY ${order} ${orderDirection},id LIMIT ? OFFSET ?`,[...values,pageSize,(pageNo-1)*pageSize])
    const list = rows.map(({id,created_at,updated_at,...fields}) => ({
      ...fields,id:String(id),createTime:Number(created_at),updateTime:Number(updated_at),
      ...(kind === 'dept' ? {parentId:fields.parentId == null ? null : String(fields.parentId),leafFlag:!!fields.leafFlag} : {}),
    }))
    return Response.json({list,total:Number(count.total)})
  }

  async write(kind: Kind, tenant: string, req: Request): Promise<Response> {
    const url = new URL(req.url)
    const action = url.pathname.split('/').at(-1)
    if (action !== 'create' && action !== 'update' && action !== 'delete') { return notFound() }
    if (req.method !== {create:'POST',update:'PUT',delete:'DELETE'}[action]) { return error(405,'请求方法不正确') }
    const input = action === 'delete' ? {id:url.searchParams.get('id')} : await req.json().catch(() => null)
    const parsed = z.looseObject({id:action === 'create' ? z.undefined().optional() : id}).safeParse(input)
    if (!parsed.success) { return error(400,'请检查记录编号和请求格式') }
    const {id:key = null,...data} = parsed.data
    if (action === 'update') {
      delete data.leafFlag
      delete data.createTime
      delete data.updateTime
    }
    return this.db.transaction(async tx => {
      // SQLite 驱动串行执行事务，PostgreSQL 对同一租户与资源串行校验，防止并发调整形成循环。
      if (this.db.dialect === 'postgres') {
        await tx.query('SELECT pg_advisory_xact_lock(hashtext(?))',[`${tables[kind]}:${tenant}`])
      }
      if (key !== null) {
        const rows = await tx.query(`SELECT id FROM ${tables[kind]} WHERE tenant=? AND id=?`,[tenant,key])
        if (!rows.length) { return notFound() }
      }
      if (action === 'delete') {
        const children = kind === 'dept' && await tx.query('SELECT 1 FROM studio_department WHERE tenant=? AND parent_id=? LIMIT 1',[tenant,key])
        if (children && children.length) { return error(409,'请先移走或删除下级部门') }
        await tx.query(`DELETE FROM ${tables[kind]} WHERE tenant=? AND id=?`,[tenant,key])
        return Response.json(true)
      }
      return kind === 'dept' ? this.saveDepartment(tx,tenant,key,data) : this.savePost(tx,tenant,key,data)
    })
  }

  private async saveDepartment(tx: Database, tenant: string, key: number | null, data: unknown) {
    const result = department.safeParse(data)
    if (!result.success) { return error(400,'请填写部门名称，并检查状态、排序、上级部门、负责人编号、电话及邮箱格式') }
    const {name,sort,status,parentId,leaderUserId,phone,email} = result.data
    if (parentId) {
      const ancestors = await tx.query<{id:string | number}>(`WITH RECURSIVE chain(id,parent_id) AS (
        SELECT id,parent_id FROM studio_department WHERE tenant=? AND id=? UNION
        SELECT d.id,d.parent_id FROM studio_department d JOIN chain c ON d.id=c.parent_id WHERE d.tenant=?
      ) SELECT id FROM chain`,[tenant,parentId,tenant])
      if (!ancestors.length) { return error(400,'上级部门不存在') }
      if (ancestors.some(row => Number(row.id) === key)) { return error(409,'上级部门不能是自身或下级部门') }
    }
    const now = Date.now()
    const values = [name,sort ?? 0,status,parentId ?? null,leaderUserId ? String(leaderUserId) : null,phone || null,email || null,now]
    if (key === null) {
      const [row] = await tx.query<{id:string | number}>(`INSERT INTO studio_department
        (name,sort,status,parent_id,leader_user_id,phone,email,updated_at,created_at,tenant) VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING id`,[...values,now,tenant])
      return Response.json(String(row.id),{status:201})
    }
    await tx.query(`UPDATE studio_department SET name=?,sort=?,status=?,parent_id=?,leader_user_id=?,phone=?,email=?,updated_at=?
      WHERE tenant=? AND id=?`,[...values,tenant,key])
    return Response.json(true)
  }

  private async savePost(tx: Database, tenant: string, key: number | null, data: unknown) {
    const result = post.safeParse(data)
    if (!result.success) { return error(400,'请填写岗位编码，并检查名称、状态、排序和备注') }
    const {name,sort,status,code,remark} = result.data
    const duplicates = await tx.query('SELECT 1 FROM studio_post WHERE tenant=? AND code=? AND id<>?',[tenant,code,key ?? 0])
    if (duplicates.length) { return error(409,'该岗位编码已存在') }
    const now = Date.now()
    const values = [name ?? '',sort ?? 0,status,code,remark || null,now]
    if (key === null) {
      const [row] = await tx.query<{id:string | number}>(`INSERT INTO studio_post
        (name,sort,status,code,remark,updated_at,created_at,tenant) VALUES(?,?,?,?,?,?,?,?) RETURNING id`,[...values,now,tenant])
      return Response.json(String(row.id),{status:201})
    }
    await tx.query('UPDATE studio_post SET name=?,sort=?,status=?,code=?,remark=?,updated_at=? WHERE tenant=? AND id=?',[...values,tenant,key])
    return Response.json(true)
  }
}
