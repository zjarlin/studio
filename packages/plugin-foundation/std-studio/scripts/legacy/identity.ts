import { createHash } from 'node:crypto'
import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import type { Database } from '@zjarlin/plugin-sdk/backend'
import { identifier } from '../../backend/service/accounts.ts'
import { runMigration, type Options } from './cli.ts'
import { readIdentity } from './identity-source.ts'

type Snapshot = Awaited<ReturnType<typeof readIdentity>>

async function checkTarget(tx:Database,pg:boolean,options:Options,count:number) {
  const tenant = options.targetTenant
  const exists = async (name:string) => (await tx.query(pg
    ? 'SELECT 1 WHERE to_regclass(?) IS NOT NULL'
    : 'SELECT 1 FROM sqlite_master WHERE name=?',[name])).length > 0
  if (await exists('system_users') || await exists('system_dept')) { throw Error('目标库含旧系统表，拒绝写入') }
  if (pg && options.apply) {
    await tx.query('LOCK TABLE studio_tenant,studio_account IN SHARE ROW EXCLUSIVE MODE')
  }
  const [row] = await tx.query<{account_count:number|null}>('SELECT account_count FROM studio_tenant WHERE id=?',[tenant])
  if (!row) { throw Error('请先在目标底座创建租户') }
  if (row.account_count !== null && Number(row.account_count)<count) { throw Error('目标租户账号额度不足，请先调整额度') }
  if ((await tx.query('SELECT 1 FROM studio_account WHERE tenant=? LIMIT 1',[tenant])).length) { throw Error('目标租户已有账号，拒绝覆盖') }
  if (await exists('studio_legacy_identity') && (await tx.query('SELECT 1 FROM studio_legacy_identity WHERE tenant=? LIMIT 1',[tenant])).length) {
    throw Error('目标租户已有账号迁移记录，拒绝重复导入')
  }
  return exists('studio_legacy_org_id')
}

async function mappedSnapshot(tx:Database,options:Options,data:Snapshot,hasMapping:boolean,pg:boolean) {
  const ids = new Map<string,string>()
  if (hasMapping) {
    if (pg && options.apply) { await tx.query('LOCK TABLE studio_legacy_org_id,studio_department,studio_post IN SHARE MODE') }
    for (const [kind,table] of [['dept','studio_department'],['post','studio_post']]) {
      const rows = await tx.query<{old_id:string;target:string}>(`SELECT m.old_id,CAST(t.id AS TEXT) AS target
        FROM studio_legacy_org_id m JOIN ${table} t ON t.tenant=m.tenant AND t.id=m.new_id
        WHERE m.tenant=? AND m.source_tenant=? AND m.kind=?`,[options.targetTenant,options.sourceTenant,kind])
      for (const row of rows) { ids.set(`${kind}:${row.old_id}`,row.target) }
    }
  }
  const resolve = (kind:string,id:string) => {
    const target = ids.get(`${kind}:${id}`)
    if (!target) { throw Error(`缺少组织映射 ${kind}:${id}，请先迁移组织并核对租户`) }
    return target
  }
  return {
    users:data.users.map(user => ({...user,targetDepartments:user.departments.map(id => resolve('dept',id)),
      targetPosts:user.posts.map(id => resolve('post',id))})),
    roles:data.roles.map(role => ({...role,targetScopeDepartments:role.scopeDepartments.map(id => resolve('dept',id))})),
  }
}

async function write(tx:Database,options:Options,data:Snapshot,names:string[]) {
  const {sourceTenant,targetTenant:tenant} = options
  await tx.query(`CREATE TABLE IF NOT EXISTS studio_legacy_identity(
    tenant TEXT NOT NULL,source_tenant TEXT NOT NULL,kind TEXT NOT NULL,old_id TEXT NOT NULL,payload TEXT NOT NULL,
    PRIMARY KEY(tenant,kind,old_id))`)
  for (const [kind,rows] of [['user',data.users],['role',data.roles]] as const) {
    for (const row of rows) {
      await tx.query('INSERT INTO studio_legacy_identity(tenant,source_tenant,kind,old_id,payload) VALUES(?,?,?,?,?)',
        [tenant,sourceTenant,kind,row.id,JSON.stringify(row)])
    }
  }
  for (const username of names) {
    await tx.query(`INSERT INTO studio_account(tenant,username,password_hash,account_role,enabled) VALUES(?,?,'','viewer',0)`,[tenant,username])
  }
  const [result] = await tx.query<{accounts:string;history:string}>(`SELECT
    (SELECT COUNT(*) FROM studio_account WHERE tenant=? AND enabled=0 AND password_hash='' AND account_role='viewer') AS accounts,
    (SELECT COUNT(*) FROM studio_legacy_identity WHERE tenant=?) AS history`,[tenant,tenant])
  if (Number(result.accounts)!==names.length || Number(result.history)!==data.users.length+data.roles.length) {
    throw Error('账号或历史关系写入数量异常，已回滚')
  }
}

export async function migrate(source:HostDatabase,target:HostDatabase,options:Options) {
  const {sourceTenant,targetTenant,apply} = options
  if (!identifier.safeParse(targetTenant).success) { throw Error('请核对目标租户 MIGRATION_TENANT') }
  const data = await readIdentity(source,sourceTenant)
  const all = data.users.map(user => user.username)
  if (!all.length || new Set(all).size!==all.length || all.some(name => !identifier.safeParse(name).success)) {
    throw Error('源租户无用户、账号重复或不符合底座的 1 至 64 位字母、数字、下划线和短横线限制')
  }
  const names = all.filter(name => name.toLowerCase()!=='admin')
  const pg = target.dialect==='postgres'
  return target.transaction(async tx => {
    const hasMapping = await checkTarget(tx,pg,options,names.length)
    const snapshot = await mappedSnapshot(tx,options,data,hasMapping,pg)
    const sha256 = createHash('sha256').update(JSON.stringify(['identity-v1',sourceTenant,targetTenant,snapshot])).digest('hex')
    if (apply!==undefined && apply!==sha256) { throw Error('预检摘要不一致，请重新核对源账号、权限关系和目标组织映射') }
    if (apply) { await write(tx,options,snapshot,names) }
    return {mode:apply?'已写入':'仅预检',sourceTenant,targetTenant,sha256,users:all.length,accounts:names.length,roles:data.roles.length}
  })
}

if (import.meta.main) { await runMigration('账号',migrate) }
