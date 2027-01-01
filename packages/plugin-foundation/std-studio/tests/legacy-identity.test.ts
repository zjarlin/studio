import { expect, test } from 'bun:test'
import { openDatabase, type HostDatabase } from '@zjarlin/plugin-sdk/host'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { ArtifactRepository } from '../backend/service/artifact-repository.ts'
import { Accounts } from '../backend/service/accounts.ts'
import { systemServices } from '../backend/system/index.ts'
import { Organization } from '../backend/system/organization.ts'
import { migrate } from '../scripts/legacy/identity.ts'

const options = { sourceTenant:'7', targetTenant:'default' }
const user = '9182736455667788991'
const role = '9182736455667788992'
const dept = '9182736455667788993'
const post = '9182736455667788994'
const memory = 'sqlite::memory:'

async function openEmpty(url:string) {
  if (url !== memory && !/^postgres(ql)?:\/\//.test(url)) { throw Error('只支持内存库或临时 PostgreSQL 库') }
  if (url !== memory && !/^\/studio_[a-z_]+\d+$/.test(new URL(url).pathname)) { throw Error('请指定临时测试库') }
  const db = await openDatabase(url, { postgresDriver, bunSqliteDriver })
  try {
    if (db.dialect === 'postgres' && (await db.query('SELECT 1 FROM information_schema.tables WHERE table_schema=current_schema() LIMIT 1')).length) {
      throw Error('测试数据库必须为空')
    }
    return db
  } catch (error) {
    await db.close()
    throw error
  }
}

async function seed(source:HostDatabase) {
  await source.query('CREATE TABLE system_users(id BIGINT PRIMARY KEY,tenant_id BIGINT,username TEXT,status INTEGER,password TEXT)')
  await source.query(`INSERT INTO system_users VALUES (?,7,'worker',0,'legacy-secret'),(1,7,'admin',0,'legacy-admin'),(2,8,'other',0,NULL)`,[user])
  await source.query(`CREATE TABLE system_role(id BIGINT PRIMARY KEY,tenant_id BIGINT,code TEXT,name TEXT,status INTEGER,data_scope INTEGER,data_scope_dept_ids TEXT)`)
  await source.query(`INSERT INTO system_role VALUES (?,7,'super_admin','管理员',0,2,?),(2,8,'other','其他',0,1,NULL)`,[role,`[${dept}]`])
  await source.query('CREATE TABLE system_menu(id BIGINT PRIMARY KEY,permission TEXT,status INTEGER)')
  await source.query("INSERT INTO system_menu VALUES (3,'system:user:update',0)")
  await source.query('CREATE TABLE role_menu_mapping(role_id BIGINT,menu_id BIGINT)')
  await source.query('INSERT INTO role_menu_mapping VALUES (?,3)',[role])
  for (const [kind,id] of Object.entries({dept,post,role})) {
    await source.query(`CREATE TABLE system_user_${kind}(user_id BIGINT,${kind}_id BIGINT)`)
    await source.query(`INSERT INTO system_user_${kind} VALUES (?,?)`,[user,id])
  }
}

async function fixture(run:(source:HostDatabase,target:HostDatabase,accounts:Accounts)=>Promise<void>,sourceUrl=memory,targetUrl=memory) {
  const source = await openEmpty(sourceUrl)
  try {
    await seed(source)
    const target = await openEmpty(targetUrl)
    try {
      await new ArtifactRepository(target).initialize()
      const system = systemServices(target)
      await system.roles.init()
      await system.tenants.init()
      await system.pluginRoles.init()
      await new Organization(target).init()
      await target.query(`INSERT INTO studio_department(tenant,name,sort,status,created_at,updated_at) VALUES ('default','部门',1,0,1,1)`)
      await target.query(`INSERT INTO studio_post(tenant,code,name,sort,status,created_at,updated_at) VALUES ('default','OP','岗位',1,0,1,1)`)
      await target.query(`CREATE TABLE studio_legacy_org_id(tenant TEXT,source_tenant TEXT,kind TEXT,old_id TEXT,new_id BIGINT)`)
      await target.query(`INSERT INTO studio_legacy_org_id VALUES ('default','7','dept',?,1),('default','7','post',?,1)`,[dept,post])
      await run(source,target,new Accounts(target,'new-admin',system))
    } finally { await target.close() }
  } finally { await source.close() }
}

test('旧账号仅生成停用的访客，保留历史权限与精确编号但不导入密码或覆盖管理员',async () => {
  await fixture(async (source,target,accounts) => {
    const preview = await migrate(source,target,options)
    expect(preview).toMatchObject({users:2,accounts:1,roles:1})
    expect(preview.sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(await target.query('SELECT username FROM studio_account')).toHaveLength(0)
    const apply = {...options,apply:preview.sha256}
    await migrate(source,target,apply)
    const rows = await target.query('SELECT tenant,username,account_role,enabled,password_hash FROM studio_account')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({tenant:'default',username:'worker',account_role:'viewer',enabled:0})
    const history = await target.query<{kind:string;old_id:string;payload:string}>(
      `SELECT kind,old_id,payload FROM studio_legacy_identity WHERE tenant='default' AND source_tenant='7' ORDER BY kind,old_id`)
    expect(history.map(row => [row.kind,row.old_id])).toEqual([['role',role],['user','1'],['user',user]])
    expect(JSON.stringify(history)).toContain('system:user:update')
    expect(JSON.parse(String(history[0].payload))).toMatchObject({scopeDepartments:[dept],targetScopeDepartments:['1']})
    expect(JSON.stringify([rows,history,preview])).not.toContain('legacy-')
    const login = (user:string,password:string) => accounts.authenticate(new Request('http://localhost/login',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({tenant:'default',user,password}),
    }))
    expect(await login('admin','legacy-admin')).toBeUndefined()
    expect((await login('admin','new-admin'))?.principal.role).toBe('admin')
    await expect(migrate(source,target,apply)).rejects.toThrow()
    const review = async (tenant:string) => (await accounts.manage(new Request(`http://localhost/api/accounts?tenant=${tenant}&user=worker`))).json()
    expect(await review('other')).toBeNull()
    expect(await review('default')).toMatchObject({id:user,sourceTenant:'7',departments:['部门 (#1)'],posts:['岗位 (#1)'],
      roles:[{code:'super_admin',permissions:['system:user:update'],departments:['部门 (#1)']}]})
    const enable = (password?:string,reviewed?:true,enabled=true) => accounts.manage(new Request('http://localhost/api/accounts',{
      method:'PATCH',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({tenant:'default',user:'worker',role:'viewer',enabled,password,reviewed}),
    }))
    expect((await enable()).status).toBe(409)
    const password = crypto.randomUUID()
    expect((await enable(password)).status).toBe(409)
    expect((await enable(password,undefined,false)).status).toBe(409)
    expect((await enable(password,true)).status).toBe(200)
    expect((await login('worker',password))?.principal.role).toBe('viewer')
    expect(await login('worker','legacy-secret')).toBeUndefined()
  },process.env.IDENTITY_SOURCE_URL,process.env.IDENTITY_TARGET_URL)
})

test('权限变动使摘要失效，跨租户角色、重复账号和组织映射丢失拒绝导入',async () => {
  await fixture(async (source,target) => {
    const {sha256} = await migrate(source,target,options)
    await source.query("UPDATE system_menu SET permission='system:user:delete'")
    await expect(migrate(source,target,{...options,apply:sha256})).rejects.toThrow()
    await source.query('UPDATE system_user_role SET role_id=2')
    await expect(migrate(source,target,options)).rejects.toThrow()
    await source.query('UPDATE system_user_role SET role_id=?',[role])
    await source.query("INSERT INTO system_users VALUES (4,7,'worker',0,NULL)")
    await expect(migrate(source,target,options)).rejects.toThrow()
    await source.query('DELETE FROM system_users WHERE id=4')
    await target.query("DELETE FROM studio_legacy_org_id WHERE kind='post'")
    await expect(migrate(source,target,options)).rejects.toThrow()
    expect(await target.query('SELECT username FROM studio_account')).toHaveLength(0)
  })
})

test('第二个账号写入失败整批回滚，解除故障后原摘要可重试',async () => {
  await fixture(async (source,target) => {
    await source.query("INSERT INTO system_users VALUES (4,7,'second',0,NULL)")
    const {sha256} = await migrate(source,target,options)
    await target.query(`CREATE TRIGGER reject_second BEFORE INSERT ON studio_account
      WHEN EXISTS(SELECT 1 FROM studio_account) BEGIN SELECT RAISE(ABORT,'写入失败'); END`)
    const apply = {...options,apply:sha256}
    await expect(migrate(source,target,apply)).rejects.toThrow()
    expect(await target.query('SELECT username FROM studio_account')).toHaveLength(0)
    await target.query('DROP TRIGGER reject_second')
    await migrate(source,target,apply)
    expect(await target.query('SELECT username FROM studio_account')).toHaveLength(2)
  })
})
