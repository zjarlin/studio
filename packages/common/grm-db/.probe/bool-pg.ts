import { Context } from '@deepseek-ai/cordis'
import { Db, namingOverridesOfDescriptors, splitModelsOfDescriptors, type ModelDescriptor } from '../backend/index.ts'
import { postgresDriver } from '../backend/driver/postgres.ts'

const DESC: ModelDescriptor = {
  name: 'BoolProbe',
  tableName: 'bool_probe',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    flag: { type: 'boolean', name: 'flag', nullable: true },
  },
}
const root = new Context()
const fiber = await root.plugin(Db, {
  driver: 'postgres',
  options: { url: process.env.TS_PG_URL, naming: namingOverridesOfDescriptors([DESC]) },
})
const db = root.grmDb
db.useDriver(postgresDriver)
const { models } = splitModelsOfDescriptors([DESC])
db.registerModels('probe', models)
await db.ready()
await db.connection().query('drop table if exists bool_probe')
await db.connection().query('create table bool_probe (id bigint primary key, flag boolean)')
await db.connection().query('insert into bool_probe (id, flag) values (1, null), (2, false), (3, true)')
const rows = await db.queries<{ id: unknown; flag: unknown }>('BoolProbe', ['id', 'flag']).list({ orders: [{ property: 'id', direction: 'asc' }] })
console.log('port', JSON.stringify(rows))
const raw = await db.connection().query('select id, flag from bool_probe order by id')
console.log('raw', JSON.stringify(raw.rows))
await fiber.dispose()
