import { Context } from '@deepseek-ai/cordis'
import initSqlJs from 'sql.js'
import { dto, model, prop, ScalarProvider, ScalarType } from '@ts-grm/core'
import { z } from 'zod'
import { Db, namingOverridesOfDescriptors } from '../backend/index.ts'
import { postgresDriver } from '../backend/driver/postgres.ts'

const FLAG = prop.scalar(ScalarProvider.of({
  valueType: z.boolean(),
  sqlType: ScalarType.BOOL,
  toValue: (v: unknown) => v === true || v === 1 || v === '1' || v === 't',
  toSql: (v: boolean) => v,
})).nullable()

const Probe = model('ScalarNullProbe', 'id', class {
  id = prop.i64().asString()
  flag = FLAG
})
const View = dto.view(Probe, (c) => [c.id, c.flag])

async function run(dialect: 'postgres' | 'sqljs'): Promise<void> {
  const root = new Context()
  const opts: Record<string, unknown> = { naming: namingOverridesOfDescriptors([{ name: 'ScalarNullProbe', tableName: 'scalar_null_probe', columns: { id: { type: 'bigint', name: 'id', primary: true }, flag: { type: 'boolean', name: 'flag', nullable: true } } }]) }
  if (dialect === 'postgres') opts.url = process.env.TS_PG_URL
  else { const SQL = await initSqlJs(); opts.sqlJsDatabase = new SQL.Database() }
  const fiber = await root.plugin(Db, { driver: dialect, options: opts })
  const db = root.grmDb
  if (dialect === 'postgres') db.useDriver(postgresDriver)
  db.registerModels('probe', [Probe])
  await db.ready()
  await db.connection().query('drop table if exists scalar_null_probe')
  await db.connection().query(`create table scalar_null_probe (id ${dialect === 'postgres' ? 'bigint' : 'integer'} primary key, flag ${dialect === 'postgres' ? 'boolean' : 'integer'})`)
  await db.connection().query(dialect === 'postgres'
    ? 'insert into scalar_null_probe (id, flag) values (1, null), (2, false), (3, true)'
    : 'insert into scalar_null_probe (id, flag) values (1, null), (2, 0), (3, 1)')
  const out = await db.reads(View).range({ limit: 10, order: [{ property: 'id', direction: 'asc' }] })
  console.log(dialect, JSON.stringify(out))
  await fiber.dispose()
}

await run('postgres')
await run('sqljs')
