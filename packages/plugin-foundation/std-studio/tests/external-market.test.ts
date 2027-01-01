import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import { zipSync, strToU8 } from 'fflate'
import {openDatabase} from '@zjarlin/plugin-sdk/host'
import {bunSqliteDriver} from '@zjarlin/tgm-ext/bun-sqlite'
import {postgresDriver} from '@zjarlin/tgm-ext/postgres'
import { verifyArtifact } from '../backend/model/artifact.ts'
import { ArtifactRepository } from '../backend/service/artifact-repository.ts'
import { ExternalMarket } from '../backend/service/external-market.ts'
import { createPluginEntry } from '../backend/entry/index.ts'
import { PluginRoutes } from '../backend/service/routes.ts'

test('等待异步数据库初始化，不将 loading 判为依赖缺失',async()=>{
  const entry = createPluginEntry(new Context(),{id:'async',load:()=>({name:'async',async apply(){await Bun.sleep(35)}})})
  try { expect(await entry.whenReady()).toBe('active') } finally { await entry.dispose() }
})

const id = 'std-plugin-test'

test('制品拒绝重复、宽泛或无所属插件的操作授权声明',()=>{
  const action = {code:'ack',name:'确认',requests:['POST /events/ack']}
  function verify(scopedActions:unknown[],scopedOperator=true) {
    const manifest = {id,version:'1.0.0',name:'测试',publisher:'test',schemaVersion:1,hostApi:1,
      entry:{backend:'backend/main.mjs'},scopedOperator,scopedActions}
    const files = {'manifest.json':strToU8(JSON.stringify(manifest)),'backend/main.mjs':strToU8('export default {}')}
    return verifyArtifact(Buffer.from(zipSync(files)),undefined,'upload')
  }
  expect(verify([action]).manifest.scopedActions).toEqual([action])
  expect(()=>verify([action],false)).toThrow()
  expect(()=>verify([action,{...action,code:'other'}])).toThrow()
  expect(()=>verify([action,{...action,requests:['PUT /events/ack']}])).toThrow()
  for (const key of ['POST /events/*','POST /api/plugins/events/ack','GET /events/ack','POST /events/../ack']) {
    expect(()=>verify([{...action,requests:[key]}])).toThrow()
  }
})

test('插件授权跟随注册路由的制品，升级撤回声明或卸载时清理归属',async()=>{
  const db = await openDatabase('sqlite::memory:', {postgresDriver, bunSqliteDriver})
  const root = new Context()
  const routes = new PluginRoutes()
  root.provide('std:http',{register:(path:string,handle:Parameters<PluginRoutes['register']>[1])=>routes.register(path,handle)})
  const market = new ExternalMarket(root,new ArtifactRepository(db),false,routes)
  const release = (version:string,scopedOperator:boolean) => Buffer.from(zipSync({
    'manifest.json':strToU8(JSON.stringify({version,scopedOperator,id,name:'测试',publisher:'test',schemaVersion:1,hostApi:1,entry:{backend:'backend/index.mjs'}})),
    'backend/index.mjs':strToU8(`export default {name:'other',inject:['std:http'],apply(ctx){
      ctx.effect(()=>ctx.get('std:http').register('/unrelated/*',()=>new Response('ok')))
    }}`),
  }))
  try {
    await market.start()
    await market.upload(release('1.0.0',true))
    await market.change(id,'install')
    expect(routes.match('/unrelated/test')?.owner).toBe(id)
    expect(routes.match('/unrelated/test')?.source).toBe(id)
    expect(market.operatorTargets()).toEqual([{id,name:'测试'}])
    await market.upload(release('1.0.1',false))
    await market.change(id,'install')
    expect(routes.resolve('/unrelated/test')).toBeDefined()
    expect(routes.match('/unrelated/test')?.owner).toBeUndefined()
    expect(routes.match('/unrelated/test')?.source).toBe(id)
    expect(market.operatorTargets()).toEqual([])
    await market.change(id,'uninstall')
    expect(routes.match('/unrelated/test')).toBeUndefined()
  } finally { await market.stop(); await db.close() }
})

test('资源跟随版本和启用状态，禁止读取清单和后端入口', async () => {
  const db = await openDatabase('sqlite::memory:', {postgresDriver, bunSqliteDriver})
  const market = new ExternalMarket(new Context(),new ArtifactRepository(db),undefined)
  const {bytes,row} = pack('1.0.0',false,{'assets/model.glb':strToU8('model')})
  await market.start()
  await market.upload(bytes)
  await market.change(id,'install')
  expect(await market.asset(id,row.sha256,'model.glb')).toEqual(strToU8('model'))
  await expect(market.asset(id,row.sha256,'../backend/index.mjs')).rejects.toThrow()
  await expect(market.asset(id,'old','model.glb')).rejects.toThrow()
  await market.change(id,'disable')
  await expect(market.asset(id,row.sha256,'model.glb')).rejects.toThrow()
  await market.stop()
  await db.close()
})

function pack(version: string, bad = false, extra: Record<string, Uint8Array> = {}) {
  const manifest = { id, version, name: '测试', publisher: 'test', schemaVersion: 1, hostApi: 1,
    entry: { backend: 'backend/index.mjs', frontend: 'frontend/index.mjs' } }
  const bytes = Buffer.from(zipSync({
    'manifest.json': strToU8(JSON.stringify(manifest)),
    'backend/index.mjs': strToU8(bad ? 'throw new Error("故障注入")' :
      `export default {name:'test',apply(ctx){ctx.provide('test:release',{version:'${version}'})}}`),
    'frontend/index.mjs': strToU8(`export default {name:'${version}', apply(){}}`), ...extra,
  }))
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  return { bytes, row: { id, version, sha256, path: `${version}.stdplug` } }
}

test('不接受越界路径、错误摘要、入口冒名', async () => {
  const { bytes, row } = pack('1.0.0', false, { '../evil': strToU8('x') })
  expect(() => verifyArtifact(bytes, row, 'test')).toThrow('不支持')
  const ok = pack('1.0.0')
  expect(() => verifyArtifact(ok.bytes, row, 'test')).toThrow('摘要')
  expect(() => verifyArtifact(ok.bytes, { ...ok.row, version: '2.0.0' }, 'test')).toThrow('不匹配')
})

test('自动更新后已下发版本的旧内容寻址分块继续可读，停用后停止读取',async()=>{
  const db = await openDatabase('sqlite::memory:', {postgresDriver, bunSqliteDriver})
  const market = new ExternalMarket(new Context(),new ArtifactRepository(db),undefined)
  const old = pack('1.0.0',false,{'assets/model.glb':strToU8('old')})
  const next = pack('1.1.0',false,{'assets/model.glb':strToU8('new')})
  await market.start()
  await market.upload(old.bytes)
  await market.change(id,'install')
  expect(await market.asset(id,old.row.sha256,'model.glb')).toEqual(strToU8('old'))
  await market.upload(next.bytes)
  expect(await market.asset(id,next.row.sha256,'model.glb')).toEqual(strToU8('new'))
  expect(await market.asset(id,old.row.sha256,'model.glb')).toEqual(strToU8('old'))
  await market.stop()

  // 模拟底座发版重启：旧页面仍持有升级前摘要，也应能懒加载完已下发版本的分包。
  const restarted = new ExternalMarket(new Context(),new ArtifactRepository(db),undefined)
  await restarted.start()
  expect(await restarted.asset(id,old.row.sha256,'model.glb')).toEqual(strToU8('old'))
  await restarted.change(id,'disable')
  await expect(restarted.asset(id,old.row.sha256,'model.glb')).rejects.toThrow()
  await restarted.stop()
  await db.close()
})

test('停用跟新与卸载停止跟随',async()=>{
  const db = await openDatabase('sqlite::memory:', {postgresDriver, bunSqliteDriver})
  const repo = new ArtifactRepository(db)
  const market = new ExternalMarket(new Context(), repo)
  await market.start()
  await market.upload(pack('1.9.0').bytes)
  await market.change(id,'install')
  await market.change(id,'disable')
  await market.upload(pack('1.10.0').bytes)
  expect((await repo.list())[0]).toMatchObject({version:'1.10.0',enabled:0})
  await market.change(id,'uninstall')
  await market.upload(pack('2.0.0').bytes)
  expect(await repo.list()).toEqual([])
  await market.stop()
  await db.close()
})

test('上传只入库，安装后升级，同版本不可覆盖', async () => {
  const db = await openDatabase('sqlite::memory:', {postgresDriver, bunSqliteDriver})
  const repo = new ArtifactRepository(db)
  const market = new ExternalMarket(new Context(), repo, undefined)
  await market.start()
  await market.upload(pack('1.0.0').bytes)
  expect(await repo.list()).toHaveLength(0)
  await market.change(id, 'install')
  await market.upload(pack('1.1.0').bytes)
  expect((await repo.list())[0]?.version).toBe('1.1.0')
  await expect(repo.upload(pack('1.1.0', true).bytes)).rejects.toThrow('冲突')
  await expect(market.upload(pack('1.2.0', true).bytes)).rejects.toThrow('激活失败')
  await market.stop()
  const offline = new ExternalMarket(new Context(), repo, undefined)
  await offline.start()
  expect(offline.list(true)[0]).toMatchObject({active:true,version:'1.1.0'})
  await offline.stop()
  await db.close()
})

test('强依赖自动安装最新稳定版，可选依赖不下载', async () => {
  const db = await openDatabase('sqlite::memory:', {postgresDriver, bunSqliteDriver})
  const files = new Map<string, Buffer>()
  const releases = ['main','required','optional'].flatMap(key => ['1.0.0','1.10.0','1.9.0'].map(version => {
    const id = `std-plugin-${key}`
    const manifest = {id,version,name:key,publisher:'test',hostApi:1,schemaVersion:1,
      entry:{frontend:'frontend/index.mjs'},requires:key==='main'?['std-plugin-required']:[],optional:['std-plugin-optional'].filter(dep=>dep!==id)}
    const bytes = Buffer.from(zipSync({'manifest.json':strToU8(JSON.stringify(manifest)),'frontend/index.mjs':strToU8('export default {apply(){}}')}))
    const path = `${id}-${version}.stdplug`
    files.set(path,bytes)
    return {id,version,path,sha256:createHash('sha256').update(bytes).digest('hex')}
  }))
  const market = new ExternalMarket(new Context(),new ArtifactRepository(db))
  await market.start()
  for(const bytes of files.values()) await market.upload(bytes)
  await market.change('std-plugin-main','install')
  expect((await new ArtifactRepository(db).list()).map(row=>row.version)).toEqual(['1.10.0','1.10.0'])
  expect(market.list(false).map(item=>item.id)).toEqual(['std-plugin-required','std-plugin-main'])
  const main = () => market.list(true).find(item=>item.id==='std-plugin-main')
  expect(main()).toMatchObject({enabled:true,requires:['std-plugin-required'],optional:['std-plugin-optional']})
  await expect(market.change('std-plugin-required','disable')).rejects.toThrow('std-plugin-main')
  await market.change('std-plugin-main','disable')
  expect(main()?.enabled).toBe(false)
  await market.change('std-plugin-required','disable')
  await market.stop()
  await db.close()
})


test('历史版本可切换并固定，重复操作幂等', async () => {
  const db = await openDatabase('sqlite::memory:', {postgresDriver, bunSqliteDriver})
  const repo = new ArtifactRepository(db)
  const market = new ExternalMarket(new Context(), repo)
  const v1 = pack('1.0.0')
  const v2 = pack('1.1.0')
  await market.start()
  await market.upload(v1.bytes)
  await market.upload(v1.bytes)
  await market.upload(v2.bytes)
  await market.change(id, 'install', { version: '1.0.0' })
  let history = await market.versions(id)
  expect(history.map(item => item.version)).toEqual(['1.1.0', '1.0.0'])
  expect(history.find(item => item.version === '1.0.0')).toMatchObject({installed: true, active: true, autoUpdate: false})

  const selected = market.list(true)[0]?.sha256
  await market.change(id, 'install', { version: '1.0.0' })
  expect(market.list(true)[0]?.sha256).toBe(selected)

  await market.upload(pack('1.2.0').bytes)
  expect(market.list(true)[0]?.version).toBe('1.0.0')
  await market.change(id, 'install', { version: '1.1.0' })
  history = await market.versions(id)
  expect(history.find(item => item.active)?.version).toBe('1.1.0')
  expect(history.find(item => item.version === '1.0.0')).toMatchObject({installed: false, active: false})
  await market.stop()

  const restarted = new ExternalMarket(new Context(), repo)
  await restarted.start()
  expect(restarted.list(true)[0]).toMatchObject({version: '1.1.0', active: true})
  await restarted.upload(pack('1.3.0').bytes)
  expect(restarted.list(true)[0]?.version).toBe('1.1.0')
  await restarted.change(id, 'disable')
  await restarted.change(id, 'disable')
  expect(restarted.list(true)[0]).toMatchObject({enabled: false})
  await restarted.change(id, 'uninstall')
  await restarted.change(id, 'uninstall')
  expect(await repo.list()).toEqual([])
  await restarted.stop()
  await db.close()
})

test('自动更新开关打开后升级，关闭后固定且重启仍生效', async () => {
  const db = await openDatabase('sqlite::memory:', {postgresDriver, bunSqliteDriver})
  const repo = new ArtifactRepository(db)
  const market = new ExternalMarket(new Context(), repo)
  await market.start()
  await market.upload(pack('1.0.0').bytes)
  await market.upload(pack('1.1.0').bytes)
  await market.change(id, 'install', { version: '1.0.0' })
  expect(market.list(true)[0]).toMatchObject({ version: '1.0.0', autoUpdate: false, active: true })

  await market.setAutoUpdate(id, true)
  expect(market.list(true)[0]).toMatchObject({ version: '1.1.0', autoUpdate: true, active: true })
  await market.upload(pack('1.2.0').bytes)
  expect(market.list(true)[0]?.version).toBe('1.2.0')

  await market.setAutoUpdate(id, false)
  await market.upload(pack('1.3.0').bytes)
  expect(market.list(true)[0]).toMatchObject({ version: '1.2.0', autoUpdate: false, active: true })
  await market.setAutoUpdate(id, false)
  expect(market.list(true)[0]?.version).toBe('1.2.0')

  await market.change(id, 'disable')
  await market.setAutoUpdate(id, true)
  expect(market.list(true)[0]).toMatchObject({ version: '1.3.0', autoUpdate: true, enabled: false, active: false })
  await market.stop()

  const restarted = new ExternalMarket(new Context(), repo)
  await restarted.start()
  expect(restarted.list(true)[0]).toMatchObject({ version: '1.3.0', autoUpdate: true, enabled: false })
  await restarted.setAutoUpdate(id, false)
  await restarted.stop()

  const pinned = new ExternalMarket(new Context(), repo)
  await pinned.start()
  await pinned.upload(pack('1.4.0').bytes)
  expect(pinned.list(true)[0]).toMatchObject({ version: '1.3.0', autoUpdate: false })
  await expect(pinned.setAutoUpdate('std-plugin-missing', true)).rejects.toThrow('未安装')
  await pinned.stop()

  const safe = new ExternalMarket(new Context(), repo, true)
  await safe.start()
  await expect(safe.setAutoUpdate(id, true)).rejects.toThrow('安全模式')
  expect(safe.list(true)[0]).toMatchObject({ version: '1.3.0', autoUpdate: false })
  await safe.stop()
  await db.close()
})

test('插件日志来源由制品作用域绑定，不能冒用其他插件 id', async () => {
  const db = await openDatabase('sqlite::memory:', {postgresDriver, bunSqliteDriver})
  const root = new Context()
  const routes = new PluginRoutes()
  const registered: Array<{ owner: string; title: string }> = []
  const recorded: Array<{ owner: string; action: string }> = []
  root.provide('std:http', { register: (path:string, handle:Parameters<PluginRoutes['register']>[1]) => routes.register(path,handle) })
  root.provide('std:operation-log', {
    registerSource(owner:string, source:{title:string}) { registered.push({ owner, title: source.title }); return () => {} },
    record(owner:string, _principal:unknown, entry:{action:string}) { recorded.push({ owner, action: entry.action }) },
  })
  const market = new ExternalMarket(root, new ArtifactRepository(db), false, routes)
  const bytes = Buffer.from(zipSync({
    'manifest.json': strToU8(JSON.stringify({ version:'1.0.0', id, name:'测试', publisher:'test', schemaVersion:1, hostApi:1, entry:{ backend:'backend/index.mjs' } })),
    'backend/index.mjs': strToU8(`export default {name:'different-name',inject:['std:http'],apply(ctx){
      const log=ctx.get('std:operation-log')
      ctx.effect(()=>log.registerSource('another-plugin',{title:'测试操作'}))
      log.record('another-plugin',{tenant:'t',user:'u'},{action:'保存'})
    }}`),
  }))
  try {
    await market.start()
    await market.upload(bytes)
    await market.change(id, 'install')
    expect(registered).toEqual([{ owner:id, title:'测试操作' }])
    expect(recorded).toEqual([{ owner:id, action:'保存' }])
  } finally {
    await market.stop()
    await db.close()
  }
})
