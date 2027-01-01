import { expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { openDatabase } from '@zjarlin/plugin-sdk/host'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { ArtifactRepository } from '../backend/service/artifact-repository.ts'
import { PluginRoutes } from '../backend/service/routes.ts'
import { systemServices } from '../backend/system/index.ts'

const url = 'http://localhost/api/department-memberships'
const account = {tenant:'default',user:'worker'}

async function setup() {
  const db = await openDatabase('sqlite::memory:', { postgresDriver, bunSqliteDriver })
  await new ArtifactRepository(db).initialize()
  await db.query(`INSERT INTO studio_account(tenant,username,password_hash,account_role,enabled) VALUES
    ('default','worker','unused','viewer',1), ('west','worker','unused','viewer',1)`)
  const ctx = new Context()
  ctx.provide('std:db',db)
  ctx.provide('std:http',new PluginRoutes())
  const system = systemServices(db)
  const fiber = await ctx.plugin(system.plugin)
  expect(fiber.state).toBe(2)
  await db.query(`INSERT INTO studio_department(id,tenant,name,sort,status,created_at,updated_at) VALUES
    (1,'default','一部',1,1,0,0), (2,'default','二部',2,0,0,0), (3,'west','西部',1,1,0,0)`)
  const service = ctx.get('std:departments') as typeof system.departments.directory
  const read = (tenant='default',user='worker') => system.departments.manage(new Request(`${url}?tenant=${tenant}&user=${user}`))
  const save = (departmentIds:string[],revision:number,tenant='default') => system.departments.manage(new Request(url,{
    method:'POST',body:JSON.stringify({...account,tenant,departmentIds,revision}),
  }))
  async function close() {
    await fiber.dispose()
    await db.close()
  }
  return {db,service,read,save,close}
}

test('只读服务按租户隔离同名账号，非法成员不写入，同版本仅允许一次更新',async () => {
  const {service,read,save,close} = await setup()
  try {
    expect(Object.isFrozen(service)).toBe(true)
    expect(Object.keys(service).sort()).toEqual(['list','memberships'])
    expect(await service.list('default')).toEqual([{id:'1',name:'一部'}])
    expect(await service.list('west')).toEqual([{id:'3',name:'西部'}])
    expect((await read('default','absent')).status).toBe(404)
    for (const ids of [['1','1'],['1','2'],['1','3'],['0'],['01'],['9']]) {
      expect((await save(ids,1)).status).toBe(400)
    }
    expect(await (await read()).json()).toEqual({departments:[
      {id:'1',name:'一部',enabled:true},{id:'2',name:'二部',enabled:false},
    ],departmentIds:[],revision:1})
    const results = await Promise.all([save(['1'],1),save(['1'],1)])
    expect(results.map(result=>result.status).sort()).toEqual([200,409])
    expect(await results.find(result=>result.ok)!.json()).toBe(true)
    expect(await (await read()).json()).toMatchObject({departmentIds:['1'],revision:2})
    expect(await service.memberships('default','worker')).toEqual(['1'])
    expect(await service.memberships('west','worker')).toEqual([])
    expect((await save(['3'],1,'west')).status).toBe(200)
    expect(await service.memberships('west','worker')).toEqual(['3'])
    expect((await save(['3'],2)).status).toBe(400)
    expect(await service.memberships('default','worker')).toEqual(['1'])
  } finally { await close() }
})

test('账号或部门停用即时撤权，停用部门可以移除但不能重新加入，删除部门清理成员',async () => {
  const {db,service,read,save,close} = await setup()
  try {
    expect((await save(['1'],1)).status).toBe(200)
    await db.query("UPDATE studio_account SET enabled=0 WHERE tenant='default'")
    expect(await service.memberships('default','worker')).toEqual([])
    await db.query("UPDATE studio_account SET enabled=1 WHERE tenant='default'")
    expect(await service.memberships('default','worker')).toEqual(['1'])
    await db.query('UPDATE studio_department SET status=0 WHERE id=1')
    expect(await service.list('default')).toEqual([])
    expect(await service.memberships('default','worker')).toEqual([])
    expect(await (await read()).json()).toMatchObject({departmentIds:['1'],revision:2})
    expect((await save([],2)).status).toBe(200)
    expect((await save(['1'],3)).status).toBe(400)
    await db.query('UPDATE studio_department SET status=1 WHERE id=1')
    expect((await save(['1'],3)).status).toBe(200)
    await db.query('DELETE FROM studio_department WHERE id=1')
    expect(await (await read()).json()).toMatchObject({departmentIds:[]})
    expect(await db.query('SELECT 1 FROM studio_department_member')).toEqual([])
  } finally { await close() }
})
