import initSqlJs from 'sql.js'
import { Context } from '@deepseek-ai/cordis'
import { Db, modelOfDescriptor, namingOverridesOfDescriptors, registerDescriptors, type ModelDescriptor } from '../backend/index.ts'
import { sqljsDriver } from '../backend/driver/sqljs.ts'
import { postgresDriver } from '../backend/driver/postgres.ts'

// iot_scada_asset 形状：单主键 id + kind + name + content + tenant_id + deleted
const ASSET: ModelDescriptor = {
  name: 'ProbeAsset2',
  tableName: 'probe_asset2',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    tenantId: { type: 'bigint', name: 'tenant_id' },
    code: { type: 'varchar', name: 'code' },
    name: { type: 'varchar', name: 'name' },
    kind: { type: 'varchar', name: 'kind' },
    content: { type: 'varchar', name: 'content' },
    revision: { type: 'bigint', name: 'revision' },
    deleted: { type: 'integer', name: 'deleted' },
  },
}
registerDescriptors([ASSET])

const ROWS_PG = `insert into probe_asset2 values
 (681511170000003201,7,'sym_b','乙','SYMBOL','{"a":1}',1,0),
 (681511170000003202,7,'sym_a','甲','SYMBOL','{"a":2}',1,0),
 (681511170000003203,7,'sym_del','删','SYMBOL','{"a":3}',1,1),
 (681511170000003204,7,'var_x','位号','VARIABLE','{"u":"mg/L"}',1,0),
 (681511170000003205,8,'sym_z','别人的','SYMBOL','{"a":4}',1,0)`

async function pg() {
  const root = new Context()
  const fiber = await root.plugin(Db, { driver: 'postgres', options: { host: '127.0.0.1', port: 55432, database: 'wt_grm_db_test', user: 'tst', password: 'tst', max: 2 } })
  const db = root.grmDb as Db
  db.useDriver(postgresDriver)
  db.registerModels('q-pg', [modelOfDescriptor(ASSET)])
  await db.ready()
  const c = db.connection()
  await c.query(`drop table if exists probe_asset2`)
  await c.query(`create table probe_asset2 (id bigint primary key, tenant_id bigint, code varchar(255), name varchar(255), kind varchar(64), content jsonb, revision bigint, deleted integer default 0)`)
  await c.query(ROWS_PG)

  // symbols(): kind=SYMBOL, deleted=0, code IN (…), order by name asc, id asc
  const symbols = await db.queries('ProbeAsset2', ['id','code','name','kind','revision','content']).list({
    filters: [
      { kind: 'equals', property: 'kind', value: 'SYMBOL' },
      { kind: 'equals', property: 'deleted', value: 0 },
      { kind: 'oneOf', property: 'code', value: ['sym_b','sym_a','sym_z','sym_del'] },
    ],
    orders: [{ property: 'name', direction: 'asc' }, { property: 'id', direction: 'asc' }],
  })
  console.log('PG symbols =', JSON.stringify(symbols.map((r: any) => [r.id, r.code, r.name, typeof r.content])))

  // assets(): tenant=7, deleted=0, kind<>SYMBOL, order by kind,name,id
  const assets = await db.queries('ProbeAsset2', ['id','code','name','kind','content']).list({
    filters: [
      { kind: 'equals', property: 'tenantId', value: '7' },
      { kind: 'equals', property: 'deleted', value: 0 },
      { kind: 'notEquals', property: 'kind', value: 'SYMBOL' },
    ],
    orders: [{ property: 'kind', direction: 'asc' }, { property: 'name', direction: 'asc' }, { property: 'id', direction: 'asc' }],
  })
  console.log('PG assets =', JSON.stringify(assets))

  // range(limit) —— 限量的读
  const lim = await db.queries('ProbeAsset2', ['id']).range({
    filters: [{ kind: 'equals', property: 'kind', value: 'SYMBOL' }, { kind: 'equals', property: 'deleted', value: 0 }],
    orders: [{ property: 'id', direction: 'asc' }], limit: 2,
  })
  console.log('PG range limit2 =', JSON.stringify(lim))
  await fiber.dispose()
}

async function sqlite() {
  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  const root = new Context()
  const fiber = await root.plugin(Db, { driver: 'sqljs', options: { sqlJsDatabase: raw, naming: namingOverridesOfDescriptors([ASSET]) } })
  const db = root.grmDb as Db
  db.useDriver(sqljsDriver)
  db.registerModels('q-sqljs', [modelOfDescriptor(ASSET)])
  await db.ready()
  const c = db.connection()
  await c.query(`create table probe_asset2 (id integer primary key, tenant_id integer, code text, name text, kind text, content text, revision integer, deleted integer default 0)`)
  const rowsSqlite = `insert into probe_asset2 values
 (681511170000003201,7,'sym_b','乙','SYMBOL','{"a":1}',1,0),
 (681511170000003202,7,'sym_a','甲','SYMBOL','{"a":2}',1,0),
 (681511170000003203,7,'sym_del','删','SYMBOL','{"a":3}',1,1),
 (681511170000003204,7,'var_x','位号','VARIABLE','{"u":"mg/L"}',1,0),
 (681511170000003205,8,'sym_z','别人的','SYMBOL','{"a":4}',1,0)`
  await c.query(rowsSqlite)
  const sym = await db.queries('ProbeAsset2', ['id','code','name','content']).list({
    filters: [
      { kind: 'equals', property: 'kind', value: 'SYMBOL' },
      { kind: 'equals', property: 'deleted', value: 0 },
      { kind: 'oneOf', property: 'code', value: ['sym_b','sym_a'] },
    ],
    orders: [{ property: 'name', direction: 'asc' }],
  })
  console.log('sqljs symbols =', JSON.stringify(sym.map((r: any) => [r.id, r.code, r.name, typeof r.content])))
  await fiber.dispose()
}
await pg()
await sqlite().catch((e) => console.log('sqlite probe err (夹具 SQL 拼接):', String(e).slice(0, 120)))
