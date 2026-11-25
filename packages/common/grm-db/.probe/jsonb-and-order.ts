import initSqlJs from 'sql.js'
import { Context } from '@deepseek-ai/cordis'
import { Db, modelOfDescriptor, namingOverridesOfDescriptors, registerDescriptors, type ModelDescriptor } from '../backend/index.ts'
import { sqljsDriver } from '../backend/driver/sqljs.ts'
import { postgresDriver } from '../backend/driver/postgres.ts'

// (1) 复合主键表：走 selects 的排序/限量
const REL: ModelDescriptor = {
  name: 'ProbeRelease',
  tableName: 'probe_release',
  columns: {
    tenantId: { type: 'bigint', name: 'tenant_id', primary: true },
    code: { type: 'varchar', name: 'code', primary: true },
    revision: { type: 'bigint', name: 'revision', primary: true },
    name: { type: 'varchar', name: 'name' },
  },
}
// (2) 单主键 + jsonb 列：走 queries 的投影
const ASSET: ModelDescriptor = {
  name: 'ProbeAsset',
  tableName: 'probe_asset',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    code: { type: 'varchar', name: 'code' },
    kind: { type: 'varchar', name: 'kind' },
    content: { type: 'varchar', name: 'content' },
    deleted: { type: 'integer', name: 'deleted' },
  },
}

registerDescriptors([REL, ASSET])

async function pg() {
  const root = new Context()
  const fiber = await root.plugin(Db, {
    driver: 'postgres',
    options: { host: '127.0.0.1', port: 55432, database: 'wt_grm_db_test', user: 'tst', password: 'tst', max: 2 },
  })
  const db = root.grmDb as Db
  db.useDriver(postgresDriver)
  db.registerModels('probe-pg', [modelOfDescriptor(ASSET)])
  await db.ready()
  const c = db.connection()
  await c.query(`drop table if exists probe_release`)
  await c.query(`drop table if exists probe_asset`)
  await c.query(`create table probe_release (tenant_id bigint not null, code varchar(64) not null, revision bigint not null, name varchar(255), primary key (tenant_id, code, revision))`)
  await c.query(`insert into probe_release values (1,'home',1,'a'),(1,'home',2,'b'),(1,'home',3,'c'),(0,'home',9,'g'),(1,'profile',1,'p')`)
  await c.query(`create table probe_asset (id bigint primary key, code varchar(255), kind varchar(64), content jsonb, deleted integer default 0)`)
  await c.query(`insert into probe_asset values (1,'sym_a','SYMBOL','{"parts":[1,2],"nested":{"k":"v"}}',0)`)

  console.log('--- PG selects 排序+限量（复合主键表）')
  const top = await db.selects(REL.name, ['revision', 'name']).list(
    { kind: 'equals', match: { tenantId: '1', code: 'home' } },
    { orders: [{ property: 'revision', direction: 'desc' }], limit: 1 },
  )
  console.log(JSON.stringify(top))

  const hist = await db.selects(REL.name, ['revision']).list(
    { kind: 'equals', match: { tenantId: '1', code: 'home' } },
    { orders: [{ property: 'revision', direction: 'desc' }], limit: 100 },
  )
  console.log('history =', JSON.stringify(hist))

  console.log('--- PG queries 读 jsonb 列（单主键表）')
  const rows = await db.queries('ProbeAsset', ['id', 'code', 'content']).list({
    filters: [{ kind: 'equals', property: 'kind', value: 'SYMBOL' }],
    orders: [{ property: 'code', direction: 'asc' }],
  })
  console.log(JSON.stringify(rows))
  console.log('content typeof =', typeof (rows[0] as any)?.content)

  await fiber.dispose()
}

async function sqlite() {
  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  const root = new Context()
  const fiber = await root.plugin(Db, {
    driver: 'sqljs',
    options: { sqlJsDatabase: raw, naming: namingOverridesOfDescriptors([REL, ASSET]) },
  })
  const db = root.grmDb as Db
  db.useDriver(sqljsDriver)
  db.registerModels('probe-sqljs', [modelOfDescriptor(ASSET)])
  await db.ready()
  const c = db.connection()
  await c.query(`create table probe_release (tenant_id integer not null, code text not null, revision integer not null, name text, primary key (tenant_id, code, revision))`)
  await c.query(`insert into probe_release values (1,'home',1,'a'),(1,'home',2,'b'),(1,'home',3,'c'),(0,'home',9,'g'),(1,'profile',1,'p')`)
  await c.query(`create table probe_asset (id integer primary key, code text, kind text, content text, deleted integer default 0)`)
  await c.query(`insert into probe_asset values (1,'sym_a','SYMBOL','{"parts":[1,2],"nested":{"k":"v"}}',0)`)

  console.log('--- sqljs selects 排序+限量（复合主键表）')
  const top = await db.selects(REL.name, ['revision', 'name']).list(
    { kind: 'equals', match: { tenantId: '1', code: 'home' } },
    { orders: [{ property: 'revision', direction: 'desc' }], limit: 1 },
  )
  console.log(JSON.stringify(top))
  console.log('--- sqljs queries 读 TEXT 列')
  const rows = await db.queries('ProbeAsset', ['id', 'code', 'content']).list({
    filters: [{ kind: 'equals', property: 'kind', value: 'SYMBOL' }],
  })
  console.log(JSON.stringify(rows))
  console.log('content typeof =', typeof (rows[0] as any)?.content)
  await fiber.dispose()
}

await pg()
await sqlite()
