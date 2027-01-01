import { test, expect } from 'bun:test'
import { openDatabase } from '@zjarlin/plugin-sdk/host'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { Organization } from '../backend/system/organization.ts'

async function setup() {
  const url = process.env.STD_ORG_TEST_DB ?? 'sqlite::memory:'
  if (url !== 'sqlite::memory:' && !/^\/studio_org_\d+$/.test(new URL(url).pathname)) {
    throw Error('仅允许使用独立组织测试库')
  }
  const db = await openDatabase(url, { postgresDriver, bunSqliteDriver })
  const org = new Organization(db)
  await org.init()
  const tenant = crypto.randomUUID()
  const other = crypto.randomUUID()
  function write(kind:'dept'|'post', action:'create'|'update'|'delete', data:Record<string,unknown>, scope = tenant) {
    const method = {create:'POST',update:'PUT',delete:'DELETE'}[action]
    const path = `http://localhost/api/plugins/system/${kind}/${action}`
    const req = action === 'delete' ? new Request(`${path}?id=${data.id}`,{method}) : new Request(path,{method,body:JSON.stringify(data)})
    return org.write(kind,scope,req)
  }
  async function page(kind:'dept'|'post', query = '') {
    const response = await org.page(kind,tenant,new URLSearchParams(query))
    expect(response.status).toBe(200)
    return response.json()
  }
  return {db,org,write,page,other,tenant}
}

test('部门层级：防止成环、跨租户移入和删除非叶节点，调整后重算叶子状态', async () => {
  const {db,write,page,other} = await setup()
  try {
    const base = {name:'一部',sort:null,status:0,phone:'',email:'',leaderUserId:'9182736455667788990',parentId:''}
    const id = await (await write('dept','create',base)).json()
    const child = {...base,name:'二部',parentId:id}
    expect((await write('dept','create',child,other)).status).toBe(400)
    expect((await write('dept','create',{...child,leafFlag:true})).status).toBe(400)
    const childId = await (await write('dept','create',child)).json()
    expect((await write('dept','delete',{id})).status).toBe(409)
    expect((await write('dept','update',{...base,id,parentId:childId})).status).toBe(409)
    expect((await write('dept','update',{...base,id},other)).status).toBe(404)
    const {list,total} = await page('dept','name=部&status=0')
    expect(total).toBe(2)
    expect(list[0]).toMatchObject({id,leafFlag:false,leaderUserId:base.leaderUserId})
    expect(list[1]).toMatchObject({id:childId,parentId:id,leafFlag:true})
    expect((await write('dept','update',{...list[1],parentId:null,leafFlag:false,createTime:0})).status).toBe(200)
    expect((await page('dept','name__like=二&status__eq=0')).list[0]).toMatchObject({id:childId,leafFlag:true,createTime:list[1].createTime})
    expect((await page('dept')).list[0].leafFlag).toBe(true)
    const concurrent = await Promise.all([
      write('dept','update',{...base,id,parentId:childId}),write('dept','update',{...child,id:childId}),
    ])
    expect(concurrent.map(res => res.status).sort()).toEqual([200,409])
    const [leaf,parent] = (await page('dept')).list.sort((a,b) => Number(b.leafFlag)-Number(a.leafFlag))
    expect((await write('dept','delete',leaf)).status).toBe(200)
    expect((await write('dept','delete',parent)).status).toBe(200)
  } finally { await db.close() }
})

test('岗位：编码按租户唯一，筛选转义通配符，分页排序仅接受声明字段', async () => {
  const {db,org,write,page,other,tenant} = await setup()
  try {
    const base = {code:'OP_01',name:'一线',status:'1',sort:2,remark:'值班'}
    expect((await write('post','create',{...base,status:2})).status).toBe(400)
    expect((await write('post','create',{...base,code:''})).status).toBe(400)
    const id = await (await write('post','create',base)).json()
    expect((await write('post','create',base)).status).toBe(409)
    expect((await write('post','create',base,other)).status).toBe(201)
    expect((await write('post','create',{...base,code:'OPB01',sort:1})).status).toBe(201)
    expect((await write('post','update',{...base,id,code:'OPB01'})).status).toBe(409)
    expect((await write('post','update',{...base,id,name:'二线'})).status).toBe(200)
    const {total,list} = await page('post','pageSize=1&pageNo=2')
    expect(total).toBe(2)
    expect(list[0]).toMatchObject({id,name:'二线',code:base.code,status:1})
    expect((await page('post','code=op_')).total).toBe(1)
    expect((await page('post','code__like=op_&status__eq=1')).total).toBe(1)
    expect((await page('post','name__like=二&status__eq=0')).total).toBe(0)
    expect((await page('post','code=%25')).total).toBe(0)
    expect((await org.page('post',tenant,new URLSearchParams('orderBy=tenant'))).status).toBe(400)
    expect((await write('post','delete',{id},other)).status).toBe(404)
    expect((await write('post','delete',{id})).status).toBe(200)
  } finally { await db.close() }
})
