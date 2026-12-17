import assert from 'node:assert/strict'
import {verifyArtifact} from '../../backend/model/artifact.ts'
import {tmpdir} from 'node:os'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'

const cwd=join(import.meta.dir,'../..')
const files=process.argv.slice(2)
assert.equal(files.length,3,'请指定 IoT、SCADA、移动端三个 .stdplug 制品')
const port='43169'
const origin=`http://127.0.0.1:${port}`
const tenant='default'
const admin={tenant,user:'admin',password:crypto.randomUUID()}
const worker={tenant,user:'worker',password:crypto.randomUUID()}
const grants={tenant,code:'editor',name:'编辑',enabled:true,plugins:['std-plugin-scada'],users:[worker.user],revision:0}
const scada='plugins/iot/scada-asset/'
const iot='plugins/iot/product/create'
const mobile='plugins/mobile/overview'
const departmentPath='plugins/system/dept/'
const memberships='department-memberships'
const workerMemberships=`${memberships}?tenant=${tenant}&user=${worker.user}`
const pageCode='dept_page'
const pagePath=scada+'pages/'+pageCode
const product={name:'压力计',productKey:'yaLiJi'}
const drawing={expectedRevision:'0',views:[{id:'draft',name:'水厂草稿',scadaDrawing:{version:1,width:1280,height:720,connections:[],nodes:[],shapes:[]}}]}
let server:ReturnType<typeof Bun.spawn>|undefined

async function start(url:string){
  assert(!await fetch(origin+'/health').catch(()=>null),'验收端口已占用')
  server=Bun.spawn(['bun','backend/server.ts'],{cwd,env:{PATH:process.env.PATH,HOME:process.env.HOME,STD_HTTP_PORT:port,STD_DATABASE_URL:url,ADMIN_PASSWORD:admin.password},stderr:'inherit',stdout:'inherit'})
  for(let attempt=0;attempt<300;attempt++){
    assert.equal(server.exitCode,null,'临时底座启动失败')
    if((await fetch(origin+'/health').catch(()=>null))?.ok){return}
    await Bun.sleep(100)
  }
  throw Error('临时底座启动超时')
}
async function stop(){
  if(server){server.kill();await server.exited;server=undefined}
}
async function login(info:typeof worker){
  const headers={origin,'content-type':'application/json'}
  const response=await fetch(`${origin}/api/login`,{headers,method:'POST',body:JSON.stringify(info)})
  assert.equal(response.status,200,`登录失败 ${info.user}`)
  const cookie=response.headers.get('set-cookie')!.split(';')[0]
  return async function api(path:string,body?:unknown,method=body===undefined?'GET':'POST',status?:number){
    const content=body instanceof Blob?body:JSON.stringify(body)
    const reqHeaders=body instanceof Blob?{origin,cookie}:{...headers,cookie}
    const res=await fetch(`${origin}/api/${path}`,{headers:reqHeaders,method,body:content})
    const text=await res.text()
    const actual=`${method} ${path}: ${res.status} ${text.slice(0,130)}`
    if(status){assert.equal(res.status,status,actual)}else{assert(res.ok,actual)}
    return text?JSON.parse(text):undefined
  }
}

type Client=Awaited<ReturnType<typeof login>>

async function anonymousApi(path:string,body?:unknown,method=body===undefined?'GET':'POST'){
  const res=await fetch(`${origin}/api/${path}`,{
    headers:body===undefined?{origin,Accept:'application/json'}:{origin,'content-type':'application/json'},
    method,
    body:body===undefined?undefined:JSON.stringify(body),
  })
  const text=await res.text()
  const actual=`${method} ${path}: ${res.status} ${text.slice(0,130)}`
  assert(res.ok,actual)
  return text?JSON.parse(text):undefined
}
async function assertAnonymousAdmin(){
  const session=await anonymousApi('session')
  assert.equal(session.anonymous,true)
  assert.equal(session.role,'admin')
  assert.equal(session.user,'anonymous')
  return session
}

async function checkPageAccess(api:Client,allowed:boolean){
  const pages=await api(scada+'pages')
  const overview=await api(mobile)
  assert.deepEqual(overview.screens,[])
  assert.deepEqual(overview.pages,pages)
  assert.deepEqual(pages.map((page:{code:string})=>page.code),allowed?[pageCode]:[])
  const resolution=await api(scada+'pages/resolve?screen=draft')
  assert.deepEqual(resolution,allowed?{status:'RESOLVED',target:pages[0]}:{status:'UNAVAILABLE'})
  if(allowed){
    assert.equal((await api(pagePath)).code,pageCode)
  }else{
    await api(pagePath,undefined,'GET',403)
  }
  await api(scada+'state',undefined,'GET',403)
  await api(pagePath+'/grants',undefined,'GET',403)
}

async function grantDepartmentPage(root:Client,api:Client){
  const id=await root(departmentPath+'create',{name:'一部',status:1})
  const department={id,name:'一部'}
  await root(scada+'pages',{code:pageCode,name:'部门页面',expectedRevision:'0',expectedStateRevision:'1',screenCode:'draft'})
  const access=await root(pagePath+'/grants')
  assert.deepEqual(access.departments,[department])
  await root(pagePath+'/grants',{users:[],departmentIds:[id],expectedRevision:access.revision},'PUT')
  await checkPageAccess(api,false)
  await api(workerMemberships,undefined,'GET',403)
  const {revision,departmentIds}=await root(workerMemberships)
  assert.deepEqual(departmentIds,[])
  const assignment={tenant,user:worker.user,revision,departmentIds:[id]}
  await api(memberships,assignment,'POST',403)
  assert.equal(await root(memberships,assignment),true)
  await checkPageAccess(await login(worker),true)
  return department
}

async function check(url:string,restore?:()=>string){
  await start(url)
  await assertAnonymousAdmin()
  let root=await login(admin)
  const manifests=[]
  for(const path of files){
    const file=Bun.file(path)
    const {manifest}=verifyArtifact(Buffer.from(await file.arrayBuffer()),undefined,'upload')
    manifests.push(manifest)
    await root('upload',file)
  }
  await root('market/std-plugin-mobile/install',{})
  await root('market/std-plugin-scada/install',{})
  const loaded=(await root('market')).plugins
  for(const {id,version} of manifests){assert(loaded.some((p:{id:string;version:string;active:boolean})=>p.id===id && p.version===version && p.active),id)}
  console.log('插件装载成功',manifests.map(m=>`${m.id}@${m.version}`))
  await root('accounts',{...worker,role:'viewer'})
  await root('accounts',{...worker,tenant:'other',role:'viewer'})
  const other=await login({...worker,tenant:'other'})
  let api=await login(worker)
  await api('plugin-roles?tenant=default',undefined,'GET',403)
  await api('plugin-roles',grants,'POST',403)
  await api(scada+'state',undefined,'GET',403)
  await api(scada+'drawings',drawing,'PUT',403)
  assert.equal(await root('plugin-roles',grants),true)
  api=await login(worker)
  assert.equal((await api('session')).role,'viewer')
  assert.equal((await api(scada+'capabilities')).engineering,false)
  await api(scada+'state',undefined,'GET',403)
  await api(scada+'drawings',drawing,'PUT',403)
  assert.deepEqual(await api(scada+'pages'),[])
  await other(scada+'state',undefined,'GET',403)
  await api('plugin-roles',grants,'POST',403)
  await api('accounts',undefined,'GET',403)
  await api(iot,product,'POST',403)
  assert.equal((await root(scada+'drawings',drawing,'PUT')).revision,'1')
  assert.equal((await root(mobile)).screens[0].name,'水厂草稿')
  assert.deepEqual((await api(mobile)).screens,[])
  await stop()
  await start(url)
  root=await login(admin)
  api=await login(worker)
  await api(scada+'state',undefined,'GET',403)
  assert.equal((await root(scada+'state')).revision,'1')
  assert.deepEqual((await api(mobile)).screens,[])
  const roles=async()=> (await root('plugin-roles?tenant=default')).roles
  const revision=async()=> (await roles())[0].revision
  assert.equal(await root('plugin-roles',{...grants,revision:await revision(),enabled:false}),true)
  api=await login(worker)
  await api(scada+'state',undefined,'GET',403)
  assert.equal(await root('plugin-roles',{...grants,revision:await revision(),plugins:['std-plugin-iot']}),true)
  api=await login(worker)
  await api(scada+'drawings',drawing,'PUT',403)
  assert.deepEqual((await api(mobile)).screens,[])
  const productId=(await api(iot,product)).id
  assert(productId)
  assert.equal(await root('plugin-roles',{tenant,code:grants.code,revision:await revision(),remove:true}),true)
  api=await login(worker)
  await api(iot,product,'POST',403)
  assert.deepEqual(await roles(),[])

  const alerts='plugins/iot/alerts/'
  const acknowledge=alerts+'acknowledge'
  const collect='plugins/iot/device-data/collect'
  const device={name:'进水压力计',productId,deviceKey:'jinShuiYaLiJi'}
  const deviceId=String((await root('plugins/iot/device/create',device)).id)
  const rule={name:'压力过高',deviceId,attributeKey:'pressure',operator:'GT',threshold:7,deadband:1,unit:'kPa',enabled:true}
  const saved=await root(alerts+'rules',rule)
  const sampleId=crypto.randomUUID()
  const sample={deviceId,collectedAt:Date.now(),samples:[{id:sampleId,attributeKey:rule.attributeKey,attributeValue:9,quality:'GOOD'}]}
  assert.equal((await root(collect,sample)).inserted,1)
  const active=async()=> (await root(alerts+'events?status=ACTIVE')).list[0]
  const event=await active()
  assert.equal(event.ruleId,saved.id)
  assert.equal(event.acknowledgedBy,undefined)
  const ack={id:event.id}
  await api(acknowledge,ack,'POST',403)
  const responder={...grants,code:'responder',name:'告警确认员',plugins:['std-plugin-iot:alert-ack']}
  await root('plugin-roles',{...responder,plugins:['std-plugin-iot',...responder.plugins]},'POST',400)
  assert.deepEqual(await roles(),[])
  assert.equal(await root('plugin-roles',responder),true)
  const otherSession=await login({...worker,tenant:'other'})
  assert.equal((await otherSession(alerts+'rules')).canAcknowledge,false)
  await otherSession(acknowledge,ack,'POST',403)
  api=await login(worker)
  assert.equal((await api('session')).role,'viewer')
  const catalog=await api(alerts+'rules')
  assert.equal(catalog.canAcknowledge,true)
  assert.equal(catalog.canManage,false)
  await api(alerts+'rules',{...rule,id:saved.id,revision:saved.revision},'POST',403)
  await api(alerts+'delete',{id:saved.id,revision:saved.revision},'POST',403)
  await api(collect,sample,'POST',403)
  await api('plugins/iot/device/create',device,'POST',403)
  await api(iot,product,'POST',403)
  await api(acknowledge,ack,'PUT',403)
  await api(acknowledge+'/extra',ack,'POST',403)
  assert.deepEqual(await api(acknowledge,ack),ack)
  assert.equal((await active()).acknowledgedBy,worker.user)
  const manager={...grants,code:'rules',name:'规则管理员',plugins:['std-plugin-iot:alert-rules']}
  assert.equal(await root('plugin-roles',manager),true)
  api=await login(worker)
  const combined=await api(alerts+'rules')
  assert.equal(combined.canManage,true)
  assert.equal(combined.canAcknowledge,true)
  await api(collect,sample,'POST',403)
  assert.equal(await root('plugin-roles',{tenant,code:responder.code,revision:await revision(),remove:true}),true)
  api=await login(worker)
  await api(acknowledge,ack,'POST',403)
  const remaining=await api(alerts+'rules')
  assert.equal(remaining.canAcknowledge,false)
  assert.equal(remaining.canManage,true)
  const second=await api(alerts+'rules',{...rule,name:'温度过高',attributeKey:'temperature',unit:'°C'})
  assert(second.id && second.id!==saved.id)
  const department=await grantDepartmentPage(root,api)
  await stop()
  await start(restore ? restore() : url)
  root=await login(admin)
  api=await login(worker)
  const restored=(await root('market')).plugins
  for (const item of loaded) {
    assert(restored.some((p:typeof item)=>p.id===item.id && p.active && p.sha256===item.sha256))
  }
  const workspace=await root(scada+'state')
  assert.equal(workspace.revision,'1')
  const screen=workspace.assets.find((a:{kind:string;code:string})=>a.kind==='SCREEN' && a.code==='draft')
  assert.deepEqual(screen.content,drawing.views[0])
  const history=await root(`plugins/iot/device-data/get?id=${sampleId}`)
  assert.equal(String(history.deviceId),deviceId)
  assert.equal(history.attributeKey,rule.attributeKey)
  assert.equal(history.attributeValue,'9')
  assert.equal(history.quality,'GOOD')
  assert.equal(history.uploadTime,new Date(sample.collectedAt).toISOString())
  const overview=await root(`${mobile}?deviceId=${deviceId}`)
  assert.deepEqual(overview.recent.list[0],history)
  assert.equal(overview.latest[0].id,sampleId)
  assert.equal(overview.screens[0].code,'draft')
  assert.deepEqual((await api(mobile)).screens,[])
  assert.equal((await active()).id,event.id)
  assert.equal((await active()).acknowledgedBy,worker.user)
  const restoredRules=await api(alerts+'rules')
  assert.equal(restoredRules.canManage,true)
  assert.equal(restoredRules.canAcknowledge,false)
  await api(acknowledge,ack,'POST',403)
  assert.equal(await root('plugin-roles',{tenant,code:manager.code,revision:await revision(),remove:true}),true)
  api=await login(worker)
  assert.equal((await api(alerts+'rules')).canManage,false)
  assert.deepEqual(await roles(),[])
  const membership=await root(workerMemberships)
  assert.deepEqual(membership.departmentIds,[department.id])
  assert.deepEqual((await root(pagePath+'/grants')).departmentIds,[department.id])
  await checkPageAccess(api,true)
  await checkPageAccess(await login({...worker,tenant:'other'}),false)
  await root(departmentPath+'update',{...department,status:0},'PUT')
  await checkPageAccess(api,false)
  await root(departmentPath+'update',{...department,status:1},'PUT')
  await checkPageAccess(api,true)
  assert.equal(await root(memberships,{tenant,user:worker.user,revision:membership.revision,departmentIds:[]}),true)
  await checkPageAccess(await login(worker),false)
  assert.equal(await api('logout',{}),true)
  await assertAnonymousAdmin()
  assert.equal((await api('session')).anonymous,true)
  assert.equal((await api('session')).role,'admin')
  assert.equal((await anonymousApi(scada+'capabilities')).engineering,true)
  const anonymousState=await anonymousApi(scada+'state')
  const anonymousDrawing={...drawing,expectedRevision:anonymousState.revision}
  assert.equal(Number((await anonymousApi(scada+'drawings',anonymousDrawing,'PUT')).revision),Number(anonymousState.revision)+1)
  console.log(url.startsWith('sqlite:')?'SQLite':'PostgreSQL','审核、权限隔离、告警单项授权、租户隔离、部门页面授权与撤销、移动草稿隔离、持久化、登出回退匿名超管及匿名完整使用 SCADA 通过')
}

if (process.env.STD_TEST_PG_CONTAINER) {
  const {postgresRestore}=await import('./postgres-restore.ts')
  await postgresRestore(process.env.STD_TEST_PG_CONTAINER,async(url,restore)=>{
    try {await check(url,restore)} finally {await stop()}
  })
} else {
  const tmp=mkdtempSync(join(tmpdir(),'studio-roles-'))
  try{await check(`sqlite:${tmp}/studio.sqlite`)}finally{await stop();rmSync(tmp,{recursive:true})}
}
