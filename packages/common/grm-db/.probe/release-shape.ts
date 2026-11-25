import initSqlJs from 'sql.js'
import { Context } from '@deepseek-ai/cordis'
import { Db, namingOverridesOfDescriptors, registerDescriptors, type ModelDescriptor } from '../backend/index.ts'
import { sqljsDriver } from '../backend/driver/sqljs.ts'
import { postgresDriver } from '../backend/driver/postgres.ts'

const REL: ModelDescriptor = {
  name: 'ProbeRel3',
  tableName: 'probe_rel3',
  columns: {
    tenantId: { type: 'bigint', name: 'tenant_id', primary: true },
    code: { type: 'varchar', name: 'code', primary: true },
    revision: { type: 'bigint', name: 'revision', primary: true },
    name: { type: 'varchar', name: 'name' },
  },
}
registerDescriptors([REL])

const DDL_PG = `create table probe_rel3 (tenant_id bigint not null, code varchar(64) not null, revision bigint not null, name varchar(255), primary key (tenant_id, code, revision))`
const SEED = `insert into probe_rel3 values
 (7,'home',5,'self-home-v5'),(7,'profile',2,'self-profile-v2'),
 (0,'home',9,'global-home-v9'),(0,'profile',9,'global-profile-v9'),(0,'other',3,'global-other')`

async function pg() {
  const root = new Context()
  const fiber = await root.plugin(Db, { driver: 'postgres', options: { host: '127.0.0.1', port: 55432, database: 'wt_grm_db_test', user: 'tst', password: 'tst', max: 2 } })
  const db = root.grmDb as Db
  db.useDriver(postgresDriver)
  await db.ready()
  const c = db.connection()
  await c.query(`drop table if exists probe_rel3`)
  await c.query(DDL_PG); await c.query(SEED)

  // A) revision 字符串与 bigint 列比较（不 cast）
  const byRev = await db.selects(REL.name, ['name']).where({ tenantId: '7', code: 'home', revision: '5' })
  console.log('PG revision 字符串比较 =', JSON.stringify(byRev))

  // B) 拆分方案：latestGlobalRelease = 先租户后全局
  const own = await db.selects(REL.name, ['name','tenantId']).list(
    { kind: 'equals', match: { tenantId: '7', code: 'home' } },
    { orders: [{ property: 'revision', direction: 'desc' }], limit: 1 })
  console.log('PG 租户版优先 =', JSON.stringify(own))

  // C) 拆分方案：currentReleases = 两次查询 + JS 合并
  const selfRows = await db.selects(REL.name, ['tenantId','code','revision','name']).list(
    { kind: 'equals', match: { tenantId: '7' } },
    { orders: [{ property: 'code', direction: 'asc' }, { property: 'revision', direction: 'desc' }] })
  const globalRows = await db.selects(REL.name, ['tenantId','code','revision','name']).list(
    { kind: 'equals', match: { tenantId: '0' } },
    { orders: [{ property: 'code', direction: 'asc' }, { property: 'revision', direction: 'desc' }] })
  const merged = new Map()
  for (const r of [...selfRows, ...globalRows]) if (!merged.has(r.code)) merged.set(r.code, r)
  console.log('PG currentReleases(拆分) =', JSON.stringify([...merged.values()].map((r: any) => [r.code, r.tenantId, r.revision])))

  // D) 原 TypeORM 语义的期望：tenant 优先于 revision
  console.log('   期望: home 用 tenant=7 rev=5（不是 global rev=9）；profile 用 tenant=7 rev=2；other 只有全局')
  await fiber.dispose()
}

async function sqlite() {
  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  const root = new Context()
  const fiber = await root.plugin(Db, { driver: 'sqljs', options: { sqlJsDatabase: raw, naming: namingOverridesOfDescriptors([REL]) } })
  const db = root.grmDb as Db
  db.useDriver(sqljsDriver)
  await db.ready()
  const c = db.connection()
  await c.query(`create table probe_rel3 (tenant_id integer not null, code text not null, revision integer not null, name text, primary key (tenant_id, code, revision))`)
  await c.query(SEED)
  const byRev = await db.selects(REL.name, ['name']).where({ tenantId: '7', code: 'home', revision: '5' })
  console.log('sqljs revision 字符串比较 =', JSON.stringify(byRev))
  await fiber.dispose()
}
await pg()
await sqlite()
