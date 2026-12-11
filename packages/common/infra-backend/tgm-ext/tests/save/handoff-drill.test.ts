import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { dto, model, prop, spi, type AnyModel } from '@ts-grm/core'
import type { Db } from '@zjarlin/tgm-ext'
import {
  saveModelOnSession,
  saveNamedOnSession,
  saveOnSession,
  type RootSaveMode,
} from '../../backend/index.ts'
import {
  BIG_ID,
  PostSave,
  openPostgres,
  openSqlJs,
} from './support/fixture.ts'

/**
 * **退场演练**：把「上游 `save` 落地那天」的三条调用形状真的跑一遍，逐行对拍。
 *
 * ## 这条用例补的是哪个洞
 *
 * `tests/upstream-handoff.test.ts` 已经证明了「按模型造出来的动态 Input，其写入计划与
 * `planOfModel()` 逐字段相同」，但它只覆盖**一条入口 × 一种模式 × 一种方言**
 * （sql.js 上的单条 UPSERT）。而本仓的 30 个调用点长这样：
 *
 * | 形状 | 调用点 | 上游落地后应该变成 |
 * | --- | ---: | --- |
 * | `saveModelOnSession(db, s)(Model, row, opts)` | 26 | `saveOnSession(db, s)(inputOfModel(Model), row, opts)` |
 * | `saveNamed(db, 'Name', row, opts)` | 3 | `db.client().save(inputOfModel(db.modelNamed('Name')), row, opts)` |
 * | `saveNamedOnSession(db, s)('Name', row, opts)` | 1 | `saveOnSession(db, s)(inputOfModel(db.modelNamed('Name')), row, opts)` |
 *
 * 计划相同**推不出**落库相同：五种 `root` 模式各自生成的 SQL 不同（`INSERT` 与
 * `UPSERT` 的列集合、`UPDATE` 的 `SET` 子句、`INSERT_IF_ABSENT` 的「先查」），
 * 而每种模式下「有行 / 没行」两种前置又各走一条分支。所以这里按
 * **5 种模式 × 2 种前置**逐格跑，并在三张同构表上分别用三种调用形状写同一份数据：
 *
 * - `post_save_probe`（A）：事务内按**模型对象**写 —— 26 处调用点的形状；
 * - `post_save_probe_b`（B）：事务内按**模型名**写 —— 1 处调用点的形状；
 * - `post_save_probe_c`（C）：事务内按**动态 Input** 写 —— 上游落地后的形状。
 *
 * 断言三件事：`affected.$total` 相同、**表内容逐行相同**、失败时三张表**都**回滚到
 * 同一状态。三者同时成立，「调用点一行不动」才是被证明的，而不是被声称的。
 *
 * ## 为什么要单独三张表
 *
 * 同一张表上先后写三次会让第二次看到第一次的结果，`INSERT` 的冲突分支就永远进不去。
 * 三张同构表让每一格都是**独立的一次实验**（同一份前置、同一份输入、互不干扰）。
 *
 * ## 为什么表名不同不影响对拍
 *
 * 唯一会漏出来的是失败文案（`duplicate key value violates unique constraint
 * "post_save_probe_b_pkey"`、sql.js 的 `UNIQUE constraint failed: …`）。所以比对前
 * 把表名归一成 `<table>`：验的是「同一个判据失败」，不是「两张表的约束名相同」。
 */

const PG_DATABASE = 'wt_grm_save_test'

/** B / C 两张表与 A 逐列同构；`model()` 把实体名按 lower_snake_case 译成表名。 */
function columnsOf() {
  return class {
    id = prop.i64().asString()
    createTime = prop.dt()
    updateTime = prop.dt().nullable()
    updater = prop.i64().asString().nullable()
    creator = prop.i64().asString().nullable()
    code = prop.str(255)
    name = prop.str(255).nullable()
    sort = prop.i32().nullable()
    remark = prop.str(255).nullable()
    status = prop.i32()
  }
}

const PostB = model('PostSaveProbeB', 'id', columnsOf())
const PostC = model('PostSaveProbeC', 'id', columnsOf())

const TABLES = ['post_save_probe', 'post_save_probe_b', 'post_save_probe_c'] as const

const DDL_PG = TABLES.map((table) => `
drop table if exists ${table};
create table ${table} (
  create_time timestamp not null,
  update_time timestamp,
  id bigint not null primary key,
  updater bigint,
  creator bigint,
  code varchar(255) not null,
  name varchar(255),
  sort integer,
  remark varchar(255),
  status integer not null
)`).join(';\n')

const DDL_SQLITE = TABLES.map((table) => `
drop table if exists ${table};
create table ${table} (
  create_time text not null,
  update_time text,
  id integer not null primary key,
  updater integer,
  creator integer,
  code text not null,
  name text,
  sort integer,
  remark text,
  status integer not null
)`).join(';\n')

/**
 * 退场当天的配方：按 `declaredPropMap` 的属性名数组现造一份全列 Input。
 *
 * 与 `tests/upstream-handoff.test.ts` 里那份逐字相同 —— 两处都留，是因为这份是
 * **被测对象**（C 列的数据必须由它造出来），那份是**配方本身**（连同
 * `Object.values(c)` 为什么不行一起记在文件头）。合并成一个共享导出等于让
 * 「配方」与「验证配方的用例」互相引用，退场那天要先拆开才能删。
 */
function inputOfModel(target: AnyModel): unknown {
  const entity = spi.Entity.of(target) as unknown as { declaredPropMap: Map<string, unknown> }
  const names = [...entity.declaredPropMap.keys()]
  // `as never`：`dto.input` 第二参是类型层算出的映射契约，动态数组表达不了。
  return dto.input(target as never, ((c: Record<string, unknown>) =>
    names.map((name) => c[name])) as never)
}

const MODES: readonly RootSaveMode[] = [
  'UPSERT',
  'INSERT',
  'INSERT_IF_ABSENT',
  'UPDATE',
  'NON_IDEMPOTENT_UPSERT',
]

/**
 * 期望的「模式 × 前置」矩阵（`kind` + `$total`）。
 *
 * 这不是抄实现，而是**读文档**：`README.md` 的 root 模式表逐行写着每种模式在
 * 「已存在 / 不存在」时的语义。把它写成常量是为了防一件具体的事 ——
 * **三条入口同时错成一样**时，`drillOnce()` 里的三方对拍会全绿。没有这张表，
 * 「三形状一致」只证明「它们走同一条流水线」，不证明「这条流水线是对的」。
 *
 * 实测（`okm252`，PG 与 sql.js 的 `kind` / `$total` 逐格相同，只有失败文案的方言
 * 措辞不同：PG 经 `classifyDatabaseError()` 归一成 `资源已存在`，sql.js 仍是
 * `UNIQUE constraint failed: <table>.id`）：
 *
 * ```
 * UPSERT                  seed=true  ok/1     seed=false ok/1
 * INSERT                  seed=true  failed   seed=false ok/1
 * INSERT_IF_ABSENT        seed=true  ok/0     seed=false ok/1
 * UPDATE                  seed=true  ok/1     seed=false ok/0
 * NON_IDEMPOTENT_UPSERT   seed=true  ok/1     seed=false ok/1
 * ```
 *
 * `UPDATE` 的 `ok/0` 与 `INSERT_IF_ABSENT` 的 `ok/0` 是最容易写反的两格：前者
 * 「条件命中 0 行」，后者「存在所以不写」，都回 `$total: 0` 而表内容都不动。
 * 它们靠这条矩阵钉住，而不是靠「看起来对」。
 */
type Cell = readonly [kind: 'ok' | 'failed', total: number]

const EXPECTED: Readonly<Record<RootSaveMode, readonly [Cell, Cell]>> = {
  UPSERT: [['ok', 1], ['ok', 1]],
  INSERT: [['failed', -1], ['ok', 1]],
  INSERT_IF_ABSENT: [['ok', 0], ['ok', 1]],
  UPDATE: [['ok', 1], ['ok', 0]],
  NON_IDEMPOTENT_UPSERT: [['ok', 1], ['ok', 1]],
}

/**
 * 把「模式 → [有行, 没行]」摊平成与 `observed` 同形的字面量。
 *
 * 摊平只换遍历顺序，不参与算期望值 —— 期望值是上面那张手写表。
 */
function matrixOf(expected: Readonly<Record<RootSaveMode, readonly [Cell, Cell]>>): Record<string, Cell> {
  const out: Record<string, Cell> = {}
  for (const mode of MODES) {
    out[`${mode} seed=true`] = expected[mode][0]
    out[`${mode} seed=false`] = expected[mode][1]
  }
  return out
}

/** 有行时的种子：`code` 是 NOT NULL，`id` 就是后面各模式要命中的主键。 */
const SEED = {
  id: BIG_ID,
  createTime: '2026-01-01 00:00:00',
  code: 'seed',
  name: '种子',
  status: 0,
}

/** 每种模式提交的数据。`UPDATE` 只提交主键 + 一列，其余模式提交 INSERT 必需的列。 */
function payloadOf(mode: RootSaveMode): Record<string, unknown> {
  if (mode === 'UPDATE') return { id: BIG_ID, name: '改过的名字' }
  return {
    id: BIG_ID,
    createTime: '2026-02-02 00:00:00',
    // 下面这几位**故意都给值**：`inputOfModel()` 是「按属性名数组现造 Input」，
    // 少一位就少一列；只有当 payload 真的带值时，少列才会体现成落库差异。
    // 全给 `null` / 缺省的 payload 会让「漏了一列」与「这列本来就是空」长得一样，
    // 于是那条用例变成永远绿 —— 实测过：把 `remark` 从 Input 里滤掉，四种用例全绿。
    updateTime: '2026-02-02 00:00:00',
    creator: '9',
    code: `code-${mode.toLowerCase()}`,
    name: '改过的名字',
    sort: 7,
    remark: 'r',
    status: 1,
  }
}

/** 一次写入的结果：要么写成功，要么失败；两种都要能与另两张表比。 */
interface Outcome {
  readonly kind: 'ok' | 'failed'
  readonly total: number
  readonly message: string
}

const OK = (total: number): Outcome => ({ kind: 'ok', total, message: '' })

/** 表名归一：只比「同一个判据失败」，不比约束名（三张表的约束名天然不同）。 */
function normalize(message: string): string {
  return message
    .replace(/post_save_probe_[bc]/g, '<table>')
    .replace(/post_save_probe/g, '<table>')
    .replace(/\s+/g, ' ')
    .trim()
}

async function outcomeOf(run: () => Promise<{ affected: { $total: number } }>): Promise<Outcome> {
  try {
    const result = await run()
    return OK(result.affected.$total)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { kind: 'failed', total: -1, message: normalize(message) }
  }
}

/**
 * 一次实验：三张表同前置、同输入，分别走三种调用形状。
 *
 * `saveNamedOnSession` 的模型名用 `db.modelNamed(name)` 的键（实体名，不是表名）。
 */
async function drillOnce(
  db: Db,
  mode: RootSaveMode,
  seed: boolean,
): Promise<Outcome> {
  for (const table of TABLES) await db.connection().query(`delete from ${table}`)
  if (seed) {
    const ph = placeholderText(db)
    for (const table of TABLES) {
      // 种子写**连接**而不是事务：这一步是前置条件，不是被测对象。
      await db.connection().query(
        `insert into ${table} (id, create_time, code, name, status)`
        + ` values (${ph(1)}, ${ph(2)}, ${ph(3)}, ${ph(4)}, ${ph(5)})`,
        [BIG_ID, SEED.createTime, SEED.code, SEED.name, SEED.status],
      )
    }
  }

  const payload = payloadOf(mode)
  const options = { root: mode }

  // A：事务内按模型对象（26 处调用点的形状）。
  const viaModel = await outcomeOf(async () => db.transaction(async (session) => {
    const write = saveModelOnSession(db, session)
    return await write(PostSave, payload, options)
  }))

  // B：事务内按模型名（1 处调用点的形状）。
  const viaName = await outcomeOf(async () => db.transaction(async (session) => {
    const write = saveNamedOnSession(db, session)
    return await write('PostSaveProbeB', payload, options)
  }))

  // C：上游落地后的形状 —— 动态 Input + `saveOnSession`。
  const viaInput = await outcomeOf(async () => db.transaction(async (session) => {
    const write = saveOnSession(db, session)
    return await write(inputOfModel(PostC), payload, options)
  }))

  const label = `root=${mode} seed=${String(seed)}`
  const rows = await Promise.all(TABLES.map((table) => dumpOf(db, table)))

  // 三种形状的**判据**必须一致：要么都成功、要么都在同一个理由上失败。
  expect({ label, kind: viaModel.kind, message: viaModel.message })
    .toEqual({ label, kind: viaInput.kind, message: viaInput.message })
  expect({ label, kind: viaName.kind, message: viaName.message })
    .toEqual({ label, kind: viaInput.kind, message: viaInput.message })

  // 成功时受影响行数也相同（`UPDATE` 命中 0 行与命中 1 行必须被区分出来）。
  if (viaInput.kind === 'ok') {
    expect({ label, total: viaModel.total }).toEqual({ label, total: viaInput.total })
    expect({ label, total: viaName.total }).toEqual({ label, total: viaInput.total })
  }

  // 最关键的一条：**三张表的最终内容逐行相同**（失败时即「都回滚到同一状态」）。
  expect({ label, rows: rows[0] }).toEqual({ label, rows: rows[2] })
  expect({ label, rows: rows[1] }).toEqual({ label, rows: rows[2] })
  return viaInput
}

/** 直接查库：绕开三条入口，钉住「库里真的是那个值」。 */
async function dumpOf(db: Db, table: string): Promise<Record<string, unknown>[]> {
  const { rows } = await db.connection().query<Record<string, unknown>>(
    `select cast(id as text) as id, create_time, update_time, updater, creator,`
    + ` code, name, sort, remark, status from ${table} order by cast(id as text)`,
  )
  // `create_time` 在 PG 上是 `Date`、在 sql.js 上是字符串：转成同一形状再比，
  // 否则「两种方言各跑一遍」这条约束会把方言差异误报成三条入口的差异。
  return rows.map((row) => ({
    ...row,
    create_time: row.create_time === null || row.create_time === undefined
      ? null
      : String(row.create_time),
  }))
}

/**
 * 事务里的占位符写法。
 *
 * 这里**不手写 `$1`**：sql.js 只认 `?`，而 `db.connection().placeholder` 是唯一
 * 权威（`placeholderOf()` 会把 `numbered` 渲染成 `$1`）。手写那一版在 PG 上正常、
 * 在 sql.js 上把整个插入变成语法错 —— 而错点在驱动内部，看不出根因是占位符。
 */
function placeholderText(db: Db): (index: number) => string {
  const style = db.connection().placeholder
  return (index) => (style === 'numbered' ? `$${index}` : '?')
}

/** 建三张表 + 装三个模型。`prepare()` 只认识 A，所以这里自己来。 */
async function prepareDrill(db: Db, ddl: string): Promise<void> {
  db.registerModels('probe', [PostSave, PostB, PostC])
  await db.ready()
  const connection = db.connection()
  // DDL **逐条**执行：sql.js 的 `query()` 走 `prepare`，一次只编译一条语句。
  for (const statement of ddl.split(';')) {
    const trimmed = statement.trim()
    if (trimmed === '') continue
    await connection.query(trimmed)
  }
}

/**
 * 批量入口单独一条：`save(…, [row1, row2])` 走的是 `runWith()` 的数组分支
 * （逐条串行、`$total` 逐条累加），与单条分支不是同一段代码。
 */
async function drillBatch(db: Db): Promise<void> {
  for (const table of TABLES) await db.connection().query(`delete from ${table}`)
  const payload = [
    { id: '1001', createTime: '2026-03-03 00:00:00', code: 'b1', status: 1 },
    { id: '1002', createTime: '2026-03-03 00:00:00', code: 'b2', status: 0 },
  ]

  const viaModel = await outcomeOf(async () => db.transaction(async (session) =>
    await saveModelOnSession(db, session)(PostSave, payload, { root: 'INSERT' })))
  const viaName = await outcomeOf(async () => db.transaction(async (session) =>
    await saveNamedOnSession(db, session)('PostSaveProbeB', payload, { root: 'INSERT' })))
  const viaInput = await outcomeOf(async () => db.transaction(async (session) =>
    await saveOnSession(db, session)(inputOfModel(PostC), payload, { root: 'INSERT' })))

  expect(viaModel).toEqual(viaInput)
  expect(viaName).toEqual(viaInput)
  const rows = await Promise.all(TABLES.map((table) => dumpOf(db, table)))
  expect(rows[0]).toHaveLength(2)
  expect(rows[0]).toEqual(rows[2])
  expect(rows[1]).toEqual(rows[2])
}

describe('退场演练（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db
  beforeAll(async () => {
    opened = await openPostgres({ database: PG_DATABASE })
    db = opened.db
    await prepareDrill(db, DDL_PG)
  })
  afterAll(async () => { await opened.dispose() })

  test('五种 root × 有行/没行：三种调用形状落库逐行相同', async () => {
    const observed: Record<string, Cell> = {}
    for (const mode of MODES) {
      for (const seed of [true, false]) {
        const outcome = await drillOnce(db, mode, seed)
        // 两种方言比的是**同一张** {@link EXPECTED}：`kind` 与 `$total` 必须逐格相同，
        // 只有失败文案的措辞可以不同（PG 归一成「资源已存在」，sql.js 保持原始文案）。
        observed[`${mode} seed=${String(seed)}`] = [outcome.kind, outcome.total]
      }
    }
    expect(observed).toEqual(matrixOf(EXPECTED))
  }, 120_000)

  test('批量入口：三种调用形状的 $total 与两行内容都相同', async () => { await drillBatch(db) })
})

describe('退场演练（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db
  beforeAll(async () => {
    opened = await openSqlJs()
    db = opened.db
    await prepareDrill(db, DDL_SQLITE)
  })
  afterAll(async () => { await opened.dispose() })

  test('五种 root × 有行/没行：三种调用形状落库逐行相同', async () => {
    const observed: Record<string, Cell> = {}
    for (const mode of MODES) {
      for (const seed of [true, false]) {
        const outcome = await drillOnce(db, mode, seed)
        // 两种方言比的是**同一张** {@link EXPECTED}：`kind` 与 `$total` 必须逐格相同，
        // 只有失败文案的措辞可以不同（PG 归一成「资源已存在」，sql.js 保持原始文案）。
        observed[`${mode} seed=${String(seed)}`] = [outcome.kind, outcome.total]
      }
    }
    expect(observed).toEqual(matrixOf(EXPECTED))
  }, 120_000)

  test('批量入口：三种调用形状的 $total 与两行内容都相同', async () => { await drillBatch(db) })
})
