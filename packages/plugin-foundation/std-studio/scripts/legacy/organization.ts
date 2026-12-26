import { createHash } from 'node:crypto'
import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import type { Database } from '@zjarlin/plugin-sdk/backend'
import { z } from 'zod'
import { runMigration, type Options } from './cli.ts'
import { department, post } from '../../backend/system/organization.ts'

const identifier = z.string().regex(/^[1-9]\d{0,18}$/).refine(id => BigInt(id) <= 9223372036854775807n)
const timestamp = z.string().transform(text => {
  if (/^\d{13}$/.test(text)) { return Number(text) }
  const iso = text.replace(' ','T')
  return Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : iso+'Z')
}).pipe(z.number().int())
const fields = {id:identifier,created:timestamp,updated:timestamp.nullable()}
const deptRow = department.extend({...fields,parentId:z.union([identifier,z.literal('0')]).nullable()})
const postRow = post.extend(fields)
type Dept = z.infer<typeof deptRow>
type Post = z.infer<typeof postRow>

function ordered(rows:Dept[]) {
  const children = new Map<string,Dept[]>()
  const result:Dept[] = []
  for (const row of rows) {
    if (!row.parentId || row.parentId === '0') { result.push(row); continue }
    const siblings = children.get(row.parentId) ?? []
    siblings.push(row)
    children.set(row.parentId,siblings)
  }
  for (const parent of result) {
    for (const child of children.get(parent.id) ?? []) { result.push(child) }
  }
  if (result.length !== rows.length) { throw Error('部门存在循环、缺失或跨租户的父节点') }
  return result
}

async function read(source:HostDatabase,tenant:string) {
  return source.transaction(async db => {
    if (source.dialect === 'postgres') {
      await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY')
      await db.query("SET LOCAL TIME ZONE 'UTC'")
    }
    const columns = source.dialect === 'postgres'
      ? `SELECT column_name AS name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='system_post'`
      : 'PRAGMA table_info(system_post)'
    const names = await db.query<{name:string}>(columns)
    if (!names.length || names.some(c => c.name === 'tenant_id')) { throw Error('岗位表不符合旧版全局岗位结构，请核对源库') }
    const common = `CAST(id AS TEXT) AS id,name,sort,status,CAST(create_time AS TEXT) AS created,CAST(update_time AS TEXT) AS updated`
    const departments = deptRow.array().safeParse(await db.query(`SELECT ${common},phone,email,
      CAST(parent_id AS TEXT) AS "parentId",CAST(leader_user_id AS TEXT) AS "leaderUserId"
      FROM system_dept WHERE tenant_id=? ORDER BY system_dept.id`,[tenant]))
    if (!departments.success) { throw Error('部门字段不符合底座约束，请检查名称、负责人编号、联系方式、状态及时间') }
    if (!departments.data.length) { throw Error('源租户没有部门，不能仅凭全局岗位判断租户归属') }
    const posts = postRow.array().safeParse(await db.query(`SELECT ${common},code,remark FROM system_post ORDER BY system_post.id`))
    if (!posts.success) { throw Error('岗位字段不符合底座约束，请检查编码、名称、状态及时间') }
    if (new Set(posts.data.map(row => row.code)).size !== posts.data.length) { throw Error('源库岗位编码重复') }
    return {departments:ordered(departments.data),posts:posts.data}
  })
}

async function checkTarget(tx:Database,dialect:HostDatabase['dialect'],tenant:string,apply:boolean) {
  const legacy = dialect === 'postgres' ? `SELECT 1 WHERE to_regclass('system_dept') IS NOT NULL`
    : `SELECT 1 FROM sqlite_master WHERE name='system_dept'`
  if ((await tx.query(legacy)).length) { throw Error('目标库含旧系统部门表，拒绝写入') }
  if (apply && dialect === 'postgres') { await tx.query('LOCK TABLE studio_department,studio_post IN SHARE ROW EXCLUSIVE MODE') }
  if (!(await tx.query('SELECT 1 FROM studio_tenant WHERE id=?',[tenant])).length) { throw Error('请先在目标底座创建租户') }
  for (const table of ['studio_department','studio_post']) {
    if ((await tx.query(`SELECT 1 FROM ${table} WHERE tenant=? LIMIT 1`,[tenant])).length) { throw Error('目标租户已有组织数据，拒绝覆盖') }
  }
  const mapping = dialect === 'postgres' ? `SELECT 1 WHERE to_regclass('studio_legacy_org_id') IS NOT NULL`
    : `SELECT 1 FROM sqlite_master WHERE name='studio_legacy_org_id'`
  if ((await tx.query(mapping)).length && (await tx.query('SELECT 1 FROM studio_legacy_org_id WHERE tenant=? LIMIT 1',[tenant])).length) {
    throw Error('目标租户已有迁移映射，拒绝重复导入')
  }
}

async function write(tx:Database,options:Options,departments:Dept[],posts:Post[]) {
  const {sourceTenant,targetTenant:tenant} = options
  await tx.query(`CREATE TABLE IF NOT EXISTS studio_legacy_org_id(
    tenant TEXT NOT NULL,source_tenant TEXT NOT NULL,kind TEXT NOT NULL,old_id TEXT NOT NULL,new_id BIGINT NOT NULL,
    PRIMARY KEY(tenant,kind,old_id),UNIQUE(tenant,kind,new_id))`)
  const ids = new Map<string,string>()
  async function remember(kind:string,oldId:string,id:string|number) {
    if (!Number.isSafeInteger(Number(id))) { throw Error('目标编号超出底座可处理的范围') }
    await tx.query('INSERT INTO studio_legacy_org_id(tenant,source_tenant,kind,old_id,new_id) VALUES(?,?,?,?,?)',[tenant,sourceTenant,kind,oldId,id])
  }
  for (const row of departments) {
    const parent = row.parentId && row.parentId !== '0' ? ids.get(row.parentId) : null
    if (parent === undefined) { throw Error('父部门编号未映射') }
    const [saved] = await tx.query<{id:string}>(`INSERT INTO studio_department
      (tenant,name,sort,status,parent_id,leader_user_id,phone,email,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING CAST(id AS TEXT) AS id`,
      [tenant,row.name,row.sort??0,row.status,parent,row.leaderUserId??null,row.phone??null,row.email??null,row.created,row.updated??row.created])
    ids.set(row.id,saved.id)
    await remember('dept',row.id,saved.id)
  }
  for (const row of posts) {
    const [saved] = await tx.query<{id:string}>(`INSERT INTO studio_post
      (tenant,code,name,sort,status,remark,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?) RETURNING CAST(id AS TEXT) AS id`,
      [tenant,row.code,row.name??'',row.sort??0,row.status,row.remark??null,row.created,row.updated??row.created])
    await remember('post',row.id,saved.id)
  }
  for (const [table,expected] of [['studio_department',departments.length],['studio_post',posts.length],['studio_legacy_org_id',departments.length+posts.length]] as const) {
    const [count] = await tx.query<{n:number|string}>(`SELECT COUNT(*) AS n FROM ${table} WHERE tenant=?`,[tenant])
    if (Number(count.n) !== expected) { throw Error('写入后数量不一致，已回滚') }
  }
}

export async function migrate(source:HostDatabase,target:HostDatabase,options:Options) {
  const {sourceTenant,targetTenant,apply} = options
  if (!identifier.safeParse(sourceTenant).success || !z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/).safeParse(targetTenant).success) {
    throw Error('请指定旧租户数字编号 LEGACY_TENANT 和目标租户 MIGRATION_TENANT')
  }
  const data = await read(source,sourceTenant)
  const sha256 = createHash('sha256').update(JSON.stringify(['organization-v1',sourceTenant,targetTenant,data])).digest('hex')
  if (apply !== undefined && apply !== sha256) { throw Error('预检摘要不一致，请重新核对源数据与租户') }
  await target.transaction(async tx => {
    await checkTarget(tx,target.dialect,targetTenant,!!apply)
    if (apply) { await write(tx,options,data.departments,data.posts) }
  })
  return {mode:apply?'已写入':'仅预检',sourceTenant,targetTenant,sha256,departments:data.departments.length,posts:data.posts.length,postScope:'全局岗位'}
}

if (import.meta.main) { await runMigration('组织',migrate) }
