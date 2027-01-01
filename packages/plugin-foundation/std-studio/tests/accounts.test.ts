import { expect, test } from 'bun:test'
import { openDatabase } from '@zjarlin/plugin-sdk/host'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { Accounts } from '../backend/service/accounts.ts'
import { systemServices } from '../backend/system/index.ts'
import { ArtifactRepository } from '../backend/service/artifact-repository.ts'
import { pluginMethodStatus } from '../backend/service/routes.ts'

const request = (data: unknown, method = 'POST') => new Request('http://localhost/api/accounts', {
  method, headers: {'Content-Type':'application/json'}, body:JSON.stringify(data),
})

test('同名账号按租户隔离，不能自授管理员权限，角色变化和停用撤销会话', async () => {
  const db = await openDatabase('sqlite::memory:', { postgresDriver, bunSqliteDriver })
  try {
    await new ArtifactRepository(db).initialize()
    const system = systemServices(db)
    await system.roles.init()
    await system.tenants.init()
    await system.pluginRoles.init()
    const accounts = new Accounts(db,crypto.randomUUID(),system)
    const identity = {user:'worker',tenant:'a'}
    const login = {...identity,password:crypto.randomUUID()}
    const account = {...login,role:'viewer'}
    const save = async (data:unknown,method?:string) => (await accounts.manage(request(data,method))).status
    expect(await save({...login,role:'admin'})).toBe(400)
    expect(await save({...account,user:'admin'})).toBe(400)
    expect(await save(account)).toBe(201)
    expect(await save(account)).toBe(409)
    expect(await save({...account,tenant:'b',password:crypto.randomUUID()})).toBe(201)
    expect(await accounts.authenticate(request({...login,tenant:'b'}))).toBeUndefined()
    const session = await accounts.authenticate(request(login))
    expect(session?.principal).toEqual({...identity,role:'viewer'})
    expect(await accounts.valid(session!)).toBe(true)
    const change = {...identity,role:'operator',enabled:true}
    expect(await save(change,'PATCH')).toBe(200)
    expect(await accounts.valid(session!)).toBe(false)
    const next = await accounts.authenticate(request(login))
    expect(next?.principal.role).toBe('operator')
    expect(await save({...change,enabled:false},'PATCH')).toBe(200)
    expect(await accounts.valid(next!)).toBe(false)
    expect(await accounts.authenticate(request(login))).toBeUndefined()
    const list = await accounts.manage(new Request('http://localhost/api/accounts?s=1'))
    expect(await list.json()).toEqual({d:[{...change,enabled:false}],t:2,p:{o:0,s:1}})
    const member = {tenant:'b',code:'editor',name:'编辑',plugins:['std-plugin-test'],users:['worker'],revision:0,enabled:true}
    expect((await system.pluginRoles.manage(request(member),[{id:'std-plugin-test',name:'测试'}])).status).toBe(200)
    expect(await save({...change,tenant:'b'},'PATCH')).toBe(409)
    expect(await system.pluginRoles.operators('b','worker')).toEqual(member.plugins)
  } finally { await db.close() }
})

test('编辑账号只允许同源 PATCH', () => {
  const origin = 'http://localhost'
  expect(pluginMethodStatus('PATCH','/api/accounts',null,origin)).toBe(403)
  expect(pluginMethodStatus('PATCH','/api/accounts',origin,origin)).toBeUndefined()
  expect(pluginMethodStatus('DELETE','/api/accounts',origin,origin)).toBe(405)
})
