import initSqlJs from 'sql.js'
import { Context } from '@deepseek-ai/cordis'
import { Db, namingOverridesOfDescriptors, registerDescriptors, type ModelDescriptor } from '../backend/index.ts'
import { sqljsDriver } from '../backend/driver/sqljs.ts'

const REL: ModelDescriptor = {
  name: 'ProbeRel2',
  tableName: 'probe_rel2',
  columns: {
    tenantId: { type: 'bigint', name: 'tenant_id', primary: true },
    code: { type: 'varchar', name: 'code', primary: true },
    revision: { type: 'bigint', name: 'revision', primary: true },
  },
}
registerDescriptors([REL])
const SQL = await initSqlJs()
const raw = new SQL.Database()
const root = new Context()
const fiber = await root.plugin(Db, { driver: 'sqljs', options: { sqlJsDatabase: raw, naming: namingOverridesOfDescriptors([REL]) } })
const db = root.grmDb as Db
db.useDriver(sqljsDriver)
await db.ready()
const c = db.connection()
await c.query(`create table probe_rel2 (tenant_id integer not null, code text not null, revision integer not null, primary key (tenant_id, code, revision))`)
await c.query(`insert into probe_rel2 values (7,'home',5),(7,'profile',2),(0,'home',9),(0,'other',3),(8,'home',4)`)

// currentReleases 的谓词：tenant = :t OR (tenant = 0 AND code IN (globalCodes))
const t = 7
const globalCodes = ['home', 'profile']
const rows = await db.selects(REL.name, ['tenantId', 'code', 'revision']).list(
  { kind: 'equals', match: {} } as never,
)
console.log('(unused)', rows.length)
await fiber.dispose()
