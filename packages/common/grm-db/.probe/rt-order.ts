import initSqlJs from 'sql.js'
import { Context } from '@deepseek-ai/cordis'
import { Db, modelOfDescriptor, registerDescriptors, type ModelDescriptor } from '../backend/index.ts'

const SQL = await initSqlJs()
const raw = new SQL.Database()
raw.exec(`CREATE TABLE order_probe (id TEXT PRIMARY KEY, revision BIGINT NOT NULL, code TEXT);
INSERT INTO order_probe VALUES ('a', 2, 'two'), ('b', 99, 'ninetynine'), ('c', 105, 'oneohfive'), ('d', 9, 'nine');`)

const descriptor: ModelDescriptor = {
  name: 'OrderProbe', tableName: 'order_probe',
  columns: {
    id: { type: 'varchar', name: 'id', primary: true },
    revision: { type: 'bigint', name: 'revision' },
    code: { type: 'varchar', name: 'code' },
  },
}
const root = new Context()
const fiber = await root.plugin(Db, { driver: 'sqljs', options: { sqlJsDatabase: raw } })
const db = root.grmDb as Db
registerDescriptors([descriptor])
db.registerModels('probe', [modelOfDescriptor(descriptor)])
await db.ready()

// capture the SQL
const originalQuery = raw.prepare.bind(raw)
const seen: string[] = []
;(raw as unknown as { prepare(s: string): unknown }).prepare = (s: string) => { seen.push(s); return originalQuery(s) }

const rows = await db.queries('OrderProbe', ['id', 'revision', 'code']).list({
  orders: [{ property: 'revision', direction: 'desc' }],
})
console.log('rows desc:', JSON.stringify(rows))
console.log('sql:', seen.join('\n'))

seen.length = 0
const page = await db.queries('OrderProbe', ['id', 'revision']).page({
  pageNo: 2, pageSize: 2, orders: [{ property: 'revision', direction: 'asc' }],
  filters: [{ kind: 'gte', property: 'revision', value: '9' }],
})
console.log('page:', JSON.stringify(page))
console.log('sql:', seen.join('\n'))
await fiber.dispose()
