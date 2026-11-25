import { Context } from '@deepseek-ai/cordis'
import initSqlJs from 'sql.js'
import { Db, namingOverridesOfDescriptors, splitModelsOfDescriptors, type ModelDescriptor } from '../backend/index.ts'
import { postgresDriver } from '../backend/driver/postgres.ts'
import { dsl } from '@ts-grm/core'

const DESC: ModelDescriptor = {
  name: 'BoolProbe2',
  tableName: 'bool_probe2',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    flag: { type: 'boolean', name: 'flag', nullable: true },
  },
}

async function run(dialect: 'postgres' | 'sqljs'): Promise<void> {
  const root = new Context()
  const opts: Record<string, unknown> = { naming: namingOverridesOfDescriptors([DESC]) }
  if (dialect === 'postgres') opts.url = process.env.TS_PG_URL
  else {
    const SQL = await initSqlJs()
    opts.sqlJsDatabase = new SQL.Database()
  }
  const fiber = await root.plugin(Db, { driver: dialect, options: opts })
  const db = root.grmDb
  if (dialect === 'postgres') db.useDriver(postgresDriver)
  const { models } = splitModelsOfDescriptors([DESC])
  db.registerModels('probe', models)
  await db.ready()
  await db.connection().query('drop table if exists bool_probe2')
  await db.connection().query(`create table bool_probe2 (id ${dialect === 'postgres' ? 'bigint' : 'integer'} primary key, flag ${dialect === 'postgres' ? 'boolean' : 'integer'})`)
  await db.connection().query('insert into bool_probe2 (id, flag) values (1, null), (2, 0), (3, 1)')
  const model = db.modelNamed('BoolProbe2')
  const out = await db.client().createQuery(model as never, (q, t) => {
    const table = t as unknown as Record<string, unknown>
    const select = q.select as unknown as (v: Record<string, unknown>) => unknown
    return select({
      id: dsl.native.str`cast(${table.id as never} as text)`,
      flag: dsl.native.num`${table.flag as never}`,
    })
  }).fetchList()
  console.log(dialect, JSON.stringify(out))
  await fiber.dispose()
}

await run('postgres')
await run('sqljs')
