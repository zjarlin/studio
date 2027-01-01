import { expect, test } from 'bun:test'
import { openDatabase, type HostDatabase } from '@zjarlin/plugin-sdk/host'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { ArtifactRepository } from '../backend/service/artifact-repository.ts'
import { PluginRoles } from '../backend/system/plugin-roles.ts'
import { Tenants } from '../backend/system/tenants.ts'

const plugins = [{id:'std-plugin-scada',name:'组态'},{id:'std-plugin-iot',name:'采集'}]
const url = 'http://localhost/api/plugin-roles'
const create = {tenant:'default',code:'editor',name:'画面编辑',enabled:true,plugins:[plugins[0].id],users:['worker'],revision:0}

async function fixture(connection:string,run:(db:HostDatabase,roles:PluginRoles,save:(input:unknown)=>Promise<number>)=>Promise<void>) {
  if (connection!=='sqlite::memory:' && !/^postgres(?:ql)?:\/\/.+\/studio_test_plugin_roles_\d+$/.test(connection)) {
    throw Error('插件角色测试必须使用独立临时数据库')
  }
  const db = await openDatabase(connection, { postgresDriver, bunSqliteDriver })
  try {
    if (db.dialect==='postgres' && (await db.query('SELECT 1 FROM information_schema.tables WHERE table_schema=current_schema() LIMIT 1')).length) {
      throw Error('插件角色测试库必须为空')
    }
    await new ArtifactRepository(db).initialize()
    await db.query(`INSERT INTO studio_account(tenant,username,password_hash,account_role,enabled) VALUES
      ('default','worker','unused','viewer',1), ('default','other','unused','viewer',1), ('default','staff','unused','operator',1),
      ('west','worker','unused','viewer',1), ('west','westOnly','unused','viewer',1)`)
    await new Tenants(db).init()
    const roles = new PluginRoles(db)
    await roles.init()
    await roles.init()
    const save = async (input:unknown) => (await roles.manage(new Request(url,{method:'POST',body:JSON.stringify(input)}),plugins)).status
    await run(db,roles,save)
  } finally { await db.close() }
}

test('插件角色按租户授权、合并权限，同版本仅一次写入，成员变动撤销新旧会话',async () => {
  await fixture(process.env.STD_PLUGIN_ROLE_TEST_DATABASE_URL ?? 'sqlite::memory:',async (db,roles,save)=>{
    const revision = async (user:string,tenant='default') => (await db.query<{revision:number}>(
      'SELECT revision FROM studio_account WHERE tenant=? AND username=?',[tenant,user]))[0].revision
    const list = (tenant:string) => roles.manage(new Request(`${url}?tenant=${tenant}`),plugins)
    expect((await list('')).status).toBe(400)
    expect((await list('absent')).status).toBe(404)
    for (const fields of [{code:'Viewer'},{code:'operator'},{code:'admin'},{users:['westOnly']},{users:['staff']},
      {users:['worker','worker']},{plugins:['std-plugin-other']},{plugins:[]},{role:'admin'},{remove:true}]) {
      expect(await save({...create,...fields})).toBe(400)
    }
    expect(await revision('worker')).toBe(1)
    expect((await Promise.all([save(create),save(create)])).sort()).toEqual([200,409])
    const {tenant,...expected} = create
    expect(await (await list(tenant)).json()).toEqual({roles:[{...expected,revision:1}],plugins,users:['other','worker']})
    expect(await roles.operators(tenant,'worker')).toEqual([plugins[0].id])
    expect(await roles.operators('west','worker')).toEqual([])
    expect(await revision('worker','west')).toBe(1)
    expect(await save({...create,tenant:'west',plugins:[plugins[1].id]})).toBe(200)
    expect(await save({...create,code:'multiple',plugins:plugins.map(p=>p.id)})).toBe(200)
    expect(await roles.operators(tenant,'worker')).toEqual(['std-plugin-iot','std-plugin-scada'])
    expect(await save({...create,code:'multiple',revision:1,enabled:false})).toBe(200)
    expect(await roles.operators(tenant,'worker')).toEqual([plugins[0].id])
    const replace = {...create,users:['other'],revision:1}
    expect((await Promise.all([save(replace),save(replace)])).sort()).toEqual([200,409])
    expect(await revision('worker')).toBe(5)
    expect(await revision('other')).toBe(2)
    expect(await roles.operators(tenant,'worker')).toEqual([])
    expect(await roles.operators(tenant,'other')).toEqual([plugins[0].id])
    await db.query(`UPDATE studio_account SET enabled=0 WHERE username='other'`)
    expect(await roles.operators(tenant,'other')).toEqual([])
    const remove = {tenant,code:create.code,revision:2,remove:true}
    expect(await save(remove)).toBe(200)
    expect(await save(remove)).toBe(409)
    expect(await revision('other')).toBe(3)
    expect(await roles.operators('west','worker')).toEqual([plugins[1].id])
  })
})

test('变更会话失败时角色、成员及旧权限整批回滚',async () => {
  await fixture('sqlite::memory:',async (db,roles,save)=>{
    expect(await save(create)).toBe(200)
    await db.query(`CREATE TRIGGER reject_revision BEFORE UPDATE ON studio_account BEGIN SELECT RAISE(ABORT,'会话写入失败'); END`)
    const replace = {...create,users:['other'],plugins:[plugins[1].id],revision:1}
    await expect(save(replace)).rejects.toThrow()
    expect(await roles.operators(create.tenant,'worker')).toEqual(create.plugins)
    expect(await roles.operators(create.tenant,'other')).toEqual([])
    await db.query('DROP TRIGGER reject_revision')
    expect(await save(replace)).toBe(200)
  })
})
