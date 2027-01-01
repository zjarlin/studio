import { expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { openDatabase } from '@zjarlin/plugin-sdk/host'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { Accounts } from '../backend/service/accounts.ts'
import { ArtifactRepository } from '../backend/service/artifact-repository.ts'
import { PluginRoutes } from '../backend/service/routes.ts'
import { systemServices } from '../backend/system/index.ts'
import pages from '../backend/system/pages.json'

test('管理页面只允许管理员访问，角色停用撤销会话，卸载注销路由',async () => {
  const db = await openDatabase('sqlite::memory:', { postgresDriver, bunSqliteDriver })
  try {
    await new ArtifactRepository(db).initialize()
    const ctx = new Context()
    const routes = new PluginRoutes()
    ctx.provide('std:db',db)
    ctx.provide('std:http',routes)
    const system = systemServices(db)
    const fiber = await ctx.plugin(system.plugin)
    expect(fiber.state).toBe(2)
    const admin = {user:'admin',tenant:'default',role:'admin'} as const
    for (const {code} of Object.values(pages)) {
      for (const action of ['metadata','page']) {
        const path = `/runtime-crud/${code}/${action}`
        const read = routes.resolve(path)!
        const req = new Request(`http://localhost/api/plugins${path}`)
        expect((await read(req,admin)).status).toBe(200)
        expect((await read(req,{...admin,role:'operator'})).status).toBe(403)
        expect((await read(req,{...admin,role:'viewer'})).status).toBe(403)
      }
    }
    const accounts = new Accounts(db,crypto.randomUUID(),system)
    const creds = {user:'worker',tenant:'default',password:crypto.randomUUID()}
    const request = (data:unknown) => new Request('http://localhost',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)})
    expect((await accounts.manage(request({...creds,role:'operator'}))).status).toBe(201)
    const login = await accounts.authenticate(request(creds))
    expect(await accounts.valid(login!)).toBe(true)
    const path = '/system/role/update'
    const change = (id:number,status:number) => new Request('http://localhost/api/plugins'+path,{method:'PUT',body:JSON.stringify({id,status,name:'操作员',sort:1})})
    const write = routes.resolve(path)!
    expect((await write(change(1,0),admin)).status).toBe(400)
    expect((await write(change(2,0),login!.principal)).status).toBe(403)
    expect((await write(change(2,0),admin)).status).toBe(200)
    expect(await accounts.authenticate(request(creds))).toBeUndefined()
    expect((await write(change(2,1),admin)).status).toBe(200)
    expect(await accounts.valid(login!)).toBe(false)
    expect(await accounts.authenticate(request(creds))).toBeDefined()
    await fiber.dispose()
    expect(routes.resolve(path)).toBeUndefined()
    expect(routes.resolve('/runtime-crud/system_role/page')).toBeUndefined()
  } finally { await db.close() }
})
