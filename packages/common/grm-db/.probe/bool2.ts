import { Context } from '@deepseek-ai/cordis'
import initSqlJs from 'sql.js'
import { Db, namingOverridesOfDescriptors, splitModelsOfDescriptors, type ModelDescriptor } from '../backend/index.ts'
import { postgresDriver } from '../backend/driver/postgres.ts'

const DESC: ModelDescriptor = {
  name: 'BoolProbe4',
  tableName: 'bool_probe4',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    flag: { type: 'boolean', name: 'flag', nullable: true },
    hard: { type: 'boolean', name: 'hard' },
  },
}

async function run(dialect: 'postgres' | 'sqljs'): Promise<void> {
  const root = new Context()
  const opts: Record<string, unknown> = { naming: namingOverridesOfDescriptors([DESC]) }
  if (dialect === 'postgres') opts.url = process.env.TS_PG_URL
  else { const SQL = await initSqlJs(); opts.sqlJsDatabase = new SQL.Database() }
  const fiber = await root.plugin(Db, { driver: dialect, options: opts })
  const db = root.grmDb
  if (dialect === 'postgres') db.useDriver(postgresDriver)
  const { models } = splitModelsOfDescriptors([DESC])
  db.registerModels('probe', models)
  await db.ready()
  await db.connection().query('drop table if exists bool_probe4')
  const boolType = dialect === 'postgres' ? 'boolean' : 'integer'
  await db.connection().query(`create table bool_probe4 (id ${dialect === 'postgres' ? 'bigint' : 'integer'} primary key, flag ${boolType}, hard ${boolType} not null)`)
  if (dialect === 'postgres') {
    await db.connection().query('insert into bool_probe4 (id, flag, hard) values (1, null, true), (2, false, false), (3, true, true)')
  } else {
    await db.connection().query('insert into bool_probe4 (id, flag, hard) values (1, null, 1), (2, 0, 0), (3, 1, 1)')
  }
  const rows = await db.queries<{ id: unknown; flag: unknown; hard: unknown }>('BoolProbe4', ['id', 'flag', 'hard']).list({ orders: [{ property: 'id', direction: 'asc' }] })
  console.log(dialect, JSON.stringify(rows))
  await fiber.dispose()
}

await run('postgres')
await run('sqljs')
