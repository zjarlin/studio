import initSqlJs from 'sql.js'
import {
  Db,
  classifyDbWriteFailureOf,
  modelOfDescriptor,
  namingOverridesOfDescriptors,
  registerDescriptors,
  type ModelDescriptor,
} from '../backend/index.ts'
import { openPostgres, openSqlJs } from '../tests/support/harness.ts'
import { SYSTEM_POST_PROBE_DESCRIPTOR } from '../tests/support/models.ts'

const DUP: ModelDescriptor = {
  name: 'ErrClassifyProbe',
  tableName: 'err_classify_probe',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    label: { type: 'varchar', name: 'label', nullable: true },
  },
}

const REF_PARENT: ModelDescriptor = {
  name: 'ErrClassifyParent',
  tableName: 'err_classify_parent',
  columns: { id: { type: 'bigint', name: 'id', primary: true } },
}

const REF_CHILD: ModelDescriptor = {
  name: 'ErrClassifyChild',
  tableName: 'err_classify_child',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    parentId: { type: 'bigint', name: 'parent_id' },
  },
}

async function probe(db: Db, label: string): Promise<void> {
  await db.inserts(DUP.name).returning({ id: '1', label: 'a' }, ['id'])

  // 1) 事务内唯一冲突（运行期 CRUD 的 create/update 就是这个形状）。
  try {
    await db.transaction(async (session) => {
      await db.insertsIn(session, DUP.name).returning({ id: '1', label: 'dup' }, ['id'])
    })
    console.log(label, '事务内唯一冲突: 没有抛错（异常）')
  } catch (error) {
    console.log(label, '事务内唯一冲突 →', classifyDbWriteFailureOf(error))
  }

  // 2) 池上唯一冲突（不经事务）。
  try {
    await db.inserts(DUP.name).values({ id: '1', label: 'dup2' })
    console.log(label, '池上唯一冲突: 没有抛错（异常）')
  } catch (error) {
    console.log(label, '池上唯一冲突 →', classifyDbWriteFailureOf(error))
  }

  // 3) 事务内违反外键。
  await db.inserts(REF_PARENT.name).values({ id: '1' })
  try {
    await db.transaction(async (session) => {
      await db.insertsIn(session, REF_CHILD.name).values({ id: '1', parentId: '999' })
    })
    console.log(label, '事务内外键冲突: 没有抛错')
  } catch (error) {
    console.log(label, '事务内外键冲突 →', classifyDbWriteFailureOf(error))
  }

  // 4) 普通错误（语法错）→ rejected（不能把它当 409）。
  try {
    await db.connection().query('select * from nope_no_such_table')
  } catch (error) {
    console.log(label, '缺表 →', classifyDbWriteFailureOf(error))
  }
}

async function runSqljs(): Promise<void> {
  const SQL = await initSqlJs()
  const opened = await openSqlJs(SQL as never, undefined, namingOverridesOfDescriptors([DUP, REF_PARENT, REF_CHILD]))
  const db = opened.db
  db.registerModels('err-classify', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
  await db.ready()
  registerDescriptors([DUP, REF_PARENT, REF_CHILD])
  await db.connection().query('create table err_classify_probe (id integer primary key, label text)')
  await db.connection().query('create table err_classify_parent (id integer primary key)')
  await db.connection().query(
    'create table err_classify_child (id integer primary key, parent_id integer not null references err_classify_parent(id))',
  )
  await probe(db, '[sql.js]')
  await opened.dispose()
}

async function runPg(): Promise<void> {
  const opened = await openPostgres({ database: 'wt_grm_db_test', naming: namingOverridesOfDescriptors([DUP, REF_PARENT, REF_CHILD]) })
  const db = opened.db
  db.registerModels('err-classify-pg', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
  await db.ready()
  registerDescriptors([DUP, REF_PARENT, REF_CHILD])
  for (const sql of [
    'drop table if exists err_classify_child',
    'drop table if exists err_classify_parent',
    'drop table if exists err_classify_probe',
    'create table err_classify_probe (id bigint primary key, label varchar(255))',
    'create table err_classify_parent (id bigint primary key)',
    'create table err_classify_child (id bigint primary key, parent_id bigint not null references err_classify_parent(id))',
  ]) await db.connection().query(sql)
  await probe(db, '[pg]')
  await opened.dispose()
}

await runSqljs()
await runPg()
