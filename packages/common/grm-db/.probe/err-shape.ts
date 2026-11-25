import initSqlJs from 'sql.js'
import { Db, modelOfDescriptor, namingOverridesOfDescriptors, registerDescriptors, type ModelDescriptor } from '../backend/index.ts'
import { openPostgres, openSqlJs } from '../tests/support/harness.ts'
import { SYSTEM_POST_PROBE_DESCRIPTOR } from '../tests/support/models.ts'

const DUP: ModelDescriptor = {
  name: 'ErrShapeProbe',
  tableName: 'err_shape_probe',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    label: { type: 'varchar', name: 'label', nullable: true },
  },
}

function describeError(label: string, error: unknown): void {
  const e = error as Record<string, unknown>
  console.log(`--- ${label} ---`)
  console.log('ctor      :', (error as object)?.constructor?.name)
  console.log('message   :', e?.message)
  console.log('code      :', e?.code)
  console.log('errno     :', e?.errno)
  console.log('cause ctor:', (e?.cause as object)?.constructor?.name)
  const cause = e?.cause as Record<string, unknown> | undefined
  console.log('cause.code:', cause?.code, 'cause.message:', cause?.message)
  const candidate = error as { code?: unknown; errno?: unknown; message?: unknown; driverError?: { code?: unknown; errno?: unknown; message?: unknown } }
  const code = String(candidate?.driverError?.code ?? candidate?.code ?? '')
  const message = String(candidate?.driverError?.message ?? candidate?.message ?? '')
  console.log('classifyDbWriteFailure:', code.startsWith('23') ? 'conflict(sqlstate)' : (code === '19' || candidate?.errno === 19 ? 'conflict(errno)' : (/constraint failed/i.test(message) ? 'conflict(message)' : 'rejected')))
}

async function runSqljs(): Promise<void> {
  const SQL = await initSqlJs()
  const opened = await openSqlJs(SQL as never, undefined, namingOverridesOfDescriptors([DUP]))
  const db: Db = opened.db
  db.registerModels('err-probe', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
  await db.ready()
  registerDescriptors([DUP])
  await db.connection().query('create table err_shape_probe (id integer primary key, label text)')
  await db.inserts(DUP.name).returning({ id: '1', label: 'a' }, ['id'])
  try {
    await db.transaction(async (session) => {
      await db.insertsIn(session, DUP.name).returning({ id: '1', label: 'dup' }, ['id'])
    })
  } catch (error) {
    describeError('sql.js 事务内唯一冲突', error)
  }
  try {
    await db.inserts(DUP.name).values({ id: '1', label: 'dup2' })
  } catch (error) {
    describeError('sql.js 池上唯一冲突（无事务）', error)
  }
  await opened.dispose()
}

async function runPg(): Promise<void> {
  const opened = await openPostgres({ database: 'wt_grm_db_test', naming: namingOverridesOfDescriptors([DUP]) })
  const db: Db = opened.db
  db.registerModels('err-probe-pg', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
  await db.ready()
  registerDescriptors([DUP])
  await db.connection().query('drop table if exists err_shape_probe')
  await db.connection().query('create table err_shape_probe (id bigint primary key, label varchar(255))')
  await db.inserts(DUP.name).returning({ id: '1', label: 'a' }, ['id'])
  try {
    await db.transaction(async (session) => {
      await db.insertsIn(session, DUP.name).returning({ id: '1', label: 'dup' }, ['id'])
    })
  } catch (error) {
    describeError('PG 事务内唯一冲突', error)
  }
  try {
    await db.inserts(DUP.name).values({ id: '1', label: 'dup2' })
  } catch (error) {
    describeError('PG 池上唯一冲突（无事务）', error)
  }
  await opened.dispose()
}

await runSqljs()
await runPg()
