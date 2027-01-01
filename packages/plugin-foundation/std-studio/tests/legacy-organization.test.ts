import { expect, test } from 'bun:test'
import { openDatabase, type HostDatabase } from '@zjarlin/plugin-sdk/host'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { ArtifactRepository } from '../backend/service/artifact-repository.ts'
import { Organization } from '../backend/system/organization.ts'
import { Tenants } from '../backend/system/tenants.ts'
import { migrate } from '../scripts/legacy/organization.ts'

const options = { sourceTenant: '7', targetTenant: 'default' }
const parent = '9182736455667788991'
const child = '9182736455667788990'
const leader = '9182736455667788992'
const created = '2026-01-02T03:04:05.123Z'
const memory = 'sqlite::memory:'

async function openEmpty(url: string) {
  if (url !== memory && !/^\/studio_[a-z_]+\d+$/.test(new URL(url).pathname)) {
    throw Error('迁移测试只允许使用独立临时数据库')
  }
  const db = await openDatabase(url, { postgresDriver, bunSqliteDriver })
  try {
    if (db.dialect === 'postgres') {
      const tables = await db.query('SELECT 1 FROM information_schema.tables WHERE table_schema=current_schema() LIMIT 1')
      if (tables.length) { throw Error('迁移测试要求空数据库') }
    }
    return db
  } catch (error) {
    await db.close()
    throw error
  }
}

async function seed(source: HostDatabase) {
  await source.query(`CREATE TABLE system_dept (
    id BIGINT PRIMARY KEY, tenant_id BIGINT, parent_id BIGINT, leader_user_id BIGINT,
    name TEXT, phone TEXT, email TEXT, sort INTEGER, status INTEGER NOT NULL,
    leaf_flag INTEGER NOT NULL, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP)`)
  await source.query(`CREATE TABLE system_post (
    id BIGINT PRIMARY KEY, code TEXT NOT NULL, name TEXT, sort INTEGER, status INTEGER NOT NULL,
    remark TEXT, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP)`)
  await source.query(`INSERT INTO system_dept VALUES
    (?,7,?,?, '夜班','123456','night@example.com',2,1,1,?,NULL),
    (?,7,0,NULL,'运行部',NULL,NULL,1,1,0,?,NULL),
    (80,8,NULL,NULL,'其他租户',NULL,NULL,3,1,1,?,NULL)`, [child,parent,leader,created,parent,created,created])
  await source.query(`INSERT INTO system_post VALUES (?, 'OP_1','值班员',1,1,'轮班',?,NULL)`, [child,created])
}

async function fixture(run: (source: HostDatabase, target: HostDatabase, org: Organization) => Promise<void>,
  sourceUrl = memory, targetUrl = memory) {
  const source = await openEmpty(sourceUrl)
  try {
    await seed(source)
    const target = await openEmpty(targetUrl)
    try {
      await new ArtifactRepository(target).initialize()
      await new Tenants(target).init()
      const org = new Organization(target)
      await org.init()
      await run(source, target, org)
    } finally { await target.close() }
  } finally { await source.close() }
}

async function empty(target: HostDatabase) {
  expect(await target.query('SELECT id FROM studio_department')).toHaveLength(0)
  expect(await target.query('SELECT id FROM studio_post')).toHaveLength(0)
}

test('组织迁移按租户导入，重建父子关系，保留负责人精度和全局岗位，不覆盖现有记录', async () => {
  await fixture(async (source,target,org) => {
    const preview = await migrate(source,target,options)
    expect(preview).toMatchObject({ departments:2, posts:1 })
    expect(preview.sha256).toMatch(/^[a-f0-9]{64}$/)
    await empty(target)
    const apply = {...options,apply:preview.sha256}
    const result = await migrate(source,target,apply)
    expect(result.sha256).toBe(preview.sha256)
    const departments = await org.page('dept','default',new URLSearchParams())
    expect(departments.status).toBe(200)
    const {list,total} = await departments.json()
    expect(total).toBe(2)
    expect(list[0]).toMatchObject({name:'运行部',parentId:null,leafFlag:false,status:1})
    expect(list[0].id).not.toBe(list[1].id)
    expect(list[1]).toMatchObject({name:'夜班',parentId:list[0].id,leafFlag:true,leaderUserId:leader,
      phone:'123456',email:'night@example.com',createTime:Date.parse(created)})
    const posts = await org.page('post','default',new URLSearchParams('code__like=OP_'))
    expect(await posts.json()).toMatchObject({total:1,list:[{code:'OP_1',name:'值班员',status:1,remark:'轮班'}]})
    for (const kind of ['dept','post'] as const) {
      const other = await org.page(kind,'other',new URLSearchParams())
      expect(await other.json()).toEqual({list:[],total:0})
    }
    await expect(migrate(source,target,apply)).rejects.toThrow()
    expect(await target.query('SELECT id FROM studio_department')).toHaveLength(2)
    expect(await target.query('SELECT id FROM studio_post')).toHaveLength(1)
  }, process.env.ORG_SOURCE_URL, process.env.ORG_TARGET_URL)
})

test('源数据变化、重复岗位编码、跨租户挂接和环形部门均阻断迁移', async () => {
  await fixture(async (source,target) => {
    const {sha256} = await migrate(source,target,options)
    await source.query("UPDATE system_post SET remark='调整'")
    await expect(migrate(source,target,{...options,apply:sha256})).rejects.toThrow()
    await source.query(`INSERT INTO system_post VALUES (1,'OP_1','冲突',2,1,NULL,?,NULL)`, [created])
    await expect(migrate(source,target,options)).rejects.toThrow()
    await source.query('DELETE FROM system_post WHERE id=1')
    await source.query('UPDATE system_dept SET parent_id=80 WHERE id=?',[parent])
    await expect(migrate(source,target,options)).rejects.toThrow()
    await source.query('UPDATE system_dept SET parent_id=? WHERE id=?',[child,parent])
    await expect(migrate(source,target,options)).rejects.toThrow()
    await empty(target)
  })
})

test('第二个部门落库失败时整批回滚，撤销故障后同一摘要可重试', async () => {
  await fixture(async (source,target) => {
    const {sha256} = await migrate(source,target,options)
    await target.query(`CREATE TRIGGER reject_child BEFORE INSERT ON studio_department
      WHEN EXISTS(SELECT 1 FROM studio_department) BEGIN SELECT RAISE(ABORT,'写入故障'); END`)
    const apply = {...options,apply:sha256}
    await expect(migrate(source,target,apply)).rejects.toThrow()
    await empty(target)
    await target.query('DROP TRIGGER reject_child')
    await migrate(source,target,apply)
    expect(await target.query('SELECT id FROM studio_department')).toHaveLength(2)
  })
})
