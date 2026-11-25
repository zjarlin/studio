import initSqlJs from 'sql.js'
import { Context } from '@deepseek-ai/cordis'
import { Db, modelOfDescriptor, namingOverridesOfDescriptors, registerDescriptors, type ModelDescriptor } from '../backend/index.ts'
import { sqljsDriver } from '../backend/driver/sqljs.ts'

// 复合主键表，但只用一个属性当 idKey —— 问：ts-grm 会不会按 idKey 去重 / 合并行？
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

registerDescriptors([REL])
const SQL = await initSqlJs()
const raw = new SQL.Database()
const root = new Context()
const fiber = await root.plugin(Db, {
  driver: 'sqljs',
  options: { sqlJsDatabase: raw, naming: namingOverridesOfDescriptors([REL]) },
})
const db = root.grmDb as Db
db.useDriver(sqljsDriver)
db.registerModels('probe', [modelOfDescriptor(REL)])
await db.ready()

const conn = db.connection()
// 三行同 code 不同 revision
await conn.query(`create table probe_release (tenant_id integer not null, code text not null, revision integer not null, name text, primary key (tenant_id, code, revision))`)
await conn.query(`insert into probe_release values (1,'home',1,'a'),(1,'home',2,'b'),(1,'home',3,'c')`)

// 1) 按 model 名建的条件读：拿全部行
const rows = await db.queries('ProbeRelease', ['tenantId', 'code', 'revision', 'name'])
  .list({ orders: [{ property: 'revision', direction: 'desc' }] })
console.log('list rows =', JSON.stringify(rows))
console.log('row count =', rows.length, '(期望 3：若为 1 说明按 idKey 去重)')

// 2) order + limit 1
const top = await db.queries('ProbeRelease', ['revision']).range({
  orders: [{ property: 'revision', direction: 'desc' }], limit: 1,
})
console.log('range limit1 =', JSON.stringify(top))

// 3) 带谓词构造器：where(table) 能拼 OR / CASE 吗
const viaWhere = await db.queries('ProbeRelease', ['tenantId', 'code', 'revision']).list({
  where: (table) => {
    const t = table as Record<string, any>
    return t.code?.eq?.('home') ?? null
  },
  orders: [{ property: 'revision', direction: 'desc' }],
})
console.log('where rows =', JSON.stringify(viaWhere))

await fiber.dispose()
