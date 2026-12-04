import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import initSqlJs from 'sql.js'
import {
  isRegistrableColumn,
  normalizeSqliteType,
  storageTypeOf,
  tableColumnsOf,
  tableNamesOf,
  tableSchemaOf,
  tableSchemasOf,
  type TableColumn,
} from '../backend/index.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'
import type { Db } from '../backend/index.ts'

/**
 * 表结构内省的**双方言**验收。
 *
 * 这一份用例要守的是「同一张表在两种方言上内省出同一份事实」。它可以写成
 * 「两种方言各断言一遍自己想断言的」，但那样两边都绿只能证明两份夹具各自自洽 ——
 * 而内省的下游（登记草案 / 契约描述符）只认**一套**类型词表，分叉的症状是
 * 「同一个资源在桌面版与服务器版上给出两种响应形状」。
 *
 * 所以每张探测表都在两个 `describe` 里建**同名同形**的一份，断言用同一个
 * 比较函数（{@link comparable}）。方言差异只显式地留在三处，各自写了原因：
 *
 * 1. **自增主键的表达**：SQLite 是 `INTEGER PRIMARY KEY`（rowid 别名），
 *    PostgreSQL 是 `GENERATED ALWAYS AS IDENTITY`。前者显式提交值会被接受，
 *    后者报 `428C9` —— `generatedAlways` 因此只在 PG 上为真。
 * 2. **`jsonb` vs `text`**：都归成 `json`，但库里类型名不同（见 `normalizeSqliteType`）。
 * 3. **`boolean`**：SQLite 没有布尔类型，夹具声明成 `boolean`（亲和性 NUMERIC），
 *    `normalizeSqliteType()` 按名字归成 `boolean`。
 */

const PG_DATABASE = 'wt_grm_introspect_test'

interface Probe {
  readonly dialect: 'postgres' | 'sqlite'
  readonly db: Db
  close(): Promise<void>
}

/** 一张「什么类型都有」的表 —— 列集合与 `runtime-crud` 的登记词表一一对应。 */
const DDL_PG = `
drop view if exists introspect_probe_view;
drop table if exists introspect_probe;
create table introspect_probe (
  id bigint generated always as identity primary key,
  label text not null,
  amount numeric(18, 4),
  flag boolean,
  payload jsonb,
  happen_at timestamp,
  start_date date,
  start_time time,
  note character varying(64)
);
`

const DDL_SQLITE = `
create table introspect_probe (
  id integer primary key autoincrement,
  label text not null,
  amount numeric,
  flag boolean,
  payload json,
  happen_at timestamp,
  start_date date,
  start_time time,
  note text
);
`

/** 复合主键表：运行期 CRUD 表达不了（登记只有一列 `idKey`）。 */
const DDL_COMPOSITE_PG = `
drop table if exists introspect_composite;
create table introspect_composite (
  left_key bigint not null,
  right_key bigint not null,
  label text,
  primary key (left_key, right_key)
);
`

const DDL_COMPOSITE_SQLITE = `
create table introspect_composite (
  left_key integer not null,
  right_key integer not null,
  label text,
  primary key (left_key, right_key)
);
`

/**
 * 内省结果的**可比形状**。
 *
 * 不直接 `toEqual(columns)`：`dataType` 是方言原文（`timestamp without time zone`
 * vs `timestamp without time zone` 恰好同形，但 `character varying(64)` vs `text`
 * 不同），而下游只读 `storageTypeOf()` 的产出。断言比「归一化之后的类型」才是
 * 真正要守的那条不变量 —— 比原始类型名等于在守方言。
 */
function comparable(columns: readonly TableColumn[]) {
  return columns.map((column) => ({
    name: column.name,
    storageType: storageTypeOf(column.dataType),
    nullable: column.nullable,
    primary: column.primary,
    generated: column.generated,
  }))
}

/** 两边共用的断言：列集合、归一类型、可空、主键、库生成。 */
function expectSameShape(columns: readonly TableColumn[]): void {
  expect(comparable(columns)).toEqual([
    { name: 'id', storageType: 'long', nullable: false, primary: true, generated: true },
    { name: 'label', storageType: 'string', nullable: false, primary: false, generated: false },
    { name: 'amount', storageType: 'decimal', nullable: true, primary: false, generated: false },
    { name: 'flag', storageType: 'boolean', nullable: true, primary: false, generated: false },
    { name: 'payload', storageType: 'json', nullable: true, primary: false, generated: false },
    { name: 'happen_at', storageType: 'datetime', nullable: true, primary: false, generated: false },
    { name: 'start_date', storageType: 'datetime', nullable: true, primary: false, generated: false },
    { name: 'start_time', storageType: 'datetime', nullable: true, primary: false, generated: false },
    { name: 'note', storageType: 'string', nullable: true, primary: false, generated: false },
  ])
  // 「能被登记成运行期字段」= 每一列都有答案。列在这里故意全齐 —— 少一列
  // 说明 `storageTypeOf()` 漏了一个词（症状是登记草案静默少一列）。
  expect(columns.filter((column) => !isRegistrableColumn(column))).toEqual([])
}

describe('表结构内省（sql.js）', () => {
  let probe: Probe

  beforeAll(async () => {
    const SQL = await initSqlJs()
    const opened = await openSqlJs(SQL as never)
    probe = { dialect: 'sqlite', db: opened.db, close: opened.dispose }
    for (const statement of [DDL_SQLITE, DDL_COMPOSITE_SQLITE]) {
      for (const part of statement.split(';')) {
        if (part.trim().length > 0) await opened.db.connection().query(part.trim())
      }
    }
  })

  afterAll(async () => {
    await probe.close()
  })

  test('列集合、归一类型、可空、主键、库生成', async () => {
    expectSameShape(await tableColumnsOf(probe.db.connection(), 'introspect_probe'))
  })

  test('主键是 rowid 别名 ⇒ generatedKey 为真，且 ALWAYS 恒假（SQLite 没有这个概念）', async () => {
    const schema = await tableSchemaOf(probe.db.connection(), 'introspect_probe')
    expect(schema.primaryKey).toBe('id')
    expect(schema.generatedKey).toBe(true)
    const id = schema.columns.find((column) => column.name === 'id')
    expect(id?.generatedAlways).toBe(false)
    // `AUTOINCREMENT` 的列在 SQLite 上**接受**显式提交的值（行为与 PG 的
    // `GENERATED ALWAYS` 相反），所以这一位必须是 false —— 它决定登记入口要不要
    // 把「`storage.generate: true` 必然失败」报成错误。
    expect(id?.generated).toBe(true)
  })

  test('复合主键 ⇒ primaryKey 留空（运行期 CRUD 表达不了）', async () => {
    const schema = await tableSchemaOf(probe.db.connection(), 'introspect_composite')
    expect(schema.columns.filter((column) => column.primary).map((column) => column.name)).toEqual(['left_key', 'right_key'])
    expect(schema.primaryKey).toBeUndefined()
    expect(schema.generatedKey).toBe(false)
  })

  /**
   * SQLite 侧 `referencedTable` **恒** `undefined` —— 这是刻意的，不是没实现。
   *
   * `pragma foreign_key_list` 能答（下面的夹具确实声明了外键），但迁移期的 SQLite
   * 交付库里这些子类型表的外键并不总被声明（同一份 DDL 跑在 `foreign_keys=OFF`
   * 的库上）。报了会让「同一份登记在 PG 上多一条 `generate-on-foreign-key`、
   * 在 SQLite 上没有」—— 那就是新的方言分叉。判据退化成修复前的行为，宁可漏报。
   */
  test('外键目标恒 undefined（SQLite 侧刻意不报，避免方言语义分叉）', async () => {
    for (const statement of [
      'drop table if exists introspect_subtype',
      'create table introspect_supertype (id integer primary key, label text)',
      'create table introspect_subtype (id integer primary key references introspect_supertype (id), extra text)',
    ]) {
      await probe.db.connection().query(statement)
    }
    const columns = await tableColumnsOf(probe.db.connection(), 'introspect_subtype')
    expect(columns.map((column) => column.name)).toEqual(['id', 'extra'])
    expect(columns.every((column) => column.referencedTable === undefined)).toBe(true)
  })

  test('表不存在 ⇒ 空列而不是抛错', async () => {
    expect(await tableColumnsOf(probe.db.connection(), 'no_such_probe')).toEqual([])
    expect(await tableSchemaOf(probe.db.connection(), 'no_such_probe')).toEqual({
      table: 'no_such_probe',
      columns: [],
      primaryKey: undefined,
      generatedKey: false,
    })
  })

  /**
   * 批量路径必须与逐表路径给出**同一份事实**。
   *
   * `/runtime-crud/tables` 走批量（PG 上一条查询，见 `tableSchemasOf()` 的注释），
   * 而登记草案、写侧描述符仍走逐表 `tableSchemaOf()`。两条路径一旦分叉，
   * 症状是「清单说这张表能登记、点进去草案说不能」—— 本仓已经踩过一次
   * （`iot_scada_state`），所以这里逐表比对，而不是只断批量那份自己想断言的。
   */
  test('全库批量内省 ≡ 逐表内省（同一份事实）', async () => {
    const all = await tableSchemasOf(probe.db.connection())
    const names = all.map((schema) => schema.table)
    // 批量拿到的表清单与 `tableNamesOf()` 同序同集（批量是它的消费者）。
    expect(names).toEqual([...(await tableNamesOf(probe.db.connection()))])
    for (const schema of all) {
      expect(schema).toEqual(await tableSchemaOf(probe.db.connection(), schema.table))
    }
    // 夹具里那两张表确实在，而且形状没被批量路径丢掉。
    const probeShape = all.find((schema) => schema.table === 'introspect_probe')
    expect(probeShape?.primaryKey).toBe('id')
    expect(probeShape?.generatedKey).toBe(true)
    const composite = all.find((schema) => schema.table === 'introspect_composite')
    // 复合主键：批量路径**也**必须留空（挑一列当主键就是静默写错行）。
    expect(composite?.primaryKey).toBeUndefined()
    expect(composite?.columns.filter((column) => column.primary)).toHaveLength(2)
  })

  test('表名清单排除 sqlite 内部表（`sqlite_sequence` 不能当成用户表）', async () => {
    const names = await tableNamesOf(probe.db.connection())
    expect(names).toContain('introspect_probe')
    expect(names).toContain('introspect_composite')
    // `AUTOINCREMENT` 会建出 `sqlite_sequence`；它必须被排除。
    expect(names.some((name) => name.startsWith('sqlite_'))).toBe(false)
  })
})

describe('表结构内省（PostgreSQL）', () => {
  let probe: Probe

  beforeAll(async () => {
    const opened = await openPostgres({ database: PG_DATABASE })
    probe = { dialect: 'postgres', db: opened.db, close: opened.dispose }
    for (const statement of [DDL_PG, DDL_COMPOSITE_PG]) {
      await opened.db.connection().query(statement)
    }
  })

  afterAll(async () => {
    await probe.close()
  })

  test('列集合、归一类型、可空、主键、库生成', async () => {
    expectSameShape(await tableColumnsOf(probe.db.connection(), 'introspect_probe'))
  })

  test('`GENERATED ALWAYS AS IDENTITY` ⇒ generatedAlways 为真（显式提交会 428C9）', async () => {
    const schema = await tableSchemaOf(probe.db.connection(), 'introspect_probe')
    expect(schema.primaryKey).toBe('id')
    expect(schema.generatedKey).toBe(true)
    const id = schema.columns.find((column) => column.name === 'id')
    expect(id?.generatedAlways).toBe(true)
    // 这条不是「顺手多断一次」：`generatedAlways` 是登记入口唯一能提前报出
    // 「`storage.generate: true` 对这张表必然 500」的判据。把它断成 false 会让
    // 那条诊断永不触发，而症状只在真写一行时以 500 出现。
    await expect(
      probe.db.connection().query('insert into introspect_probe (id, label) values (1, \'x\')'),
    ).rejects.toThrow(/non-DEFAULT value|428C9/)
  })

  test('`GENERATED BY DEFAULT AS IDENTITY` 也算库生成（登记表达不了「可否覆盖」）', async () => {
    await probe.db.connection().query(`
      drop table if exists introspect_by_default;
      create table introspect_by_default (
        id bigint generated by default as identity primary key,
        label text
      )
    `)
    const id = (await tableColumnsOf(probe.db.connection(), 'introspect_by_default'))
      .find((column) => column.name === 'id')
    expect(id?.generated).toBe(true)
    expect(id?.generatedAlways).toBe(false)
  })

  test('`serial`（nextval 默认值）也算库生成', async () => {
    await probe.db.connection().query(`
      drop table if exists introspect_serial;
      create table introspect_serial (
        id bigserial primary key,
        label text
      )
    `)
    const id = (await tableColumnsOf(probe.db.connection(), 'introspect_serial'))
      .find((column) => column.name === 'id')
    expect(id?.generated).toBe(true)
    expect(id?.generatedAlways).toBe(false)
    expect(id?.default).toMatch(/^nextval\(/)
  })

  /**
   * 整数**位宽**：`storageTypeOf()` 把三种位宽都归成 `long`（写入侧只有「64 位
   * 整数」一条校验路径），但发号判据必须知道装不装得下 19 位雪花号。
   *
   * 实测（`wt_fresh_probe`，`system_area`）：`integer` 主键 + 库不发号 + 无默认值，
   * 运行期 CRUD 于是判成「宿主发号」，而发号器给的是 64 位号 ——
   * `ERROR 22003 value "915667121340416" is out of range for type integer` → 500。
   *
   * 非整数列必须留 `undefined`：给所有列都填一个位宽会让「装不装得下」变成
   * 「所有列都装不下」。
   */
  test('整数列带位宽（16 / 32 / 64），非整数列不带', async () => {
    await probe.db.connection().query(`
      drop table if exists introspect_widths;
      create table introspect_widths (
        tiny smallint,
        medium integer,
        wide bigint,
        label text
      )
    `)
    const columns = await tableColumnsOf(probe.db.connection(), 'introspect_widths')
    const widthOf = (name: string) => columns.find((column) => column.name === name)?.integerWidth
    expect(widthOf('tiny')).toBe(16)
    expect(widthOf('medium')).toBe(32)
    expect(widthOf('wide')).toBe(64)
    expect(widthOf('label')).toBeUndefined()
    // 三种位宽在登记词表里是同一个词 —— 这一条不许变，否则写入侧的校验要分三份。
    expect(new Set(columns.filter((column) => column.name !== 'label').map((column) => storageTypeOf(column.dataType))))
      .toEqual(new Set(['long']))
  })

  /**
   * 外键目标：`referencedTable` 只为「这一列**同时**是外键」而存在。
   *
   * 下游（运行期登记）用它区分「库不发号、也没有默认值」的两种主键：普通 64 位
   * 主键可以交给宿主发号器，而**子类型表**（table-per-type）的主键同时指向父表 ——
   * 宿主补的号在父表里不存在，`23503`。
   *
   * 断言分两半：指向的那一列**有**目标，其余列**没有**。只有前一半的话，
   * 「所有列都填上引用表」也能过，而那会把每一张表都当成子类型表。
   *
   * SQLite 侧不建同名夹具：本文件开头列的三处方言差异里没有它，但
   * `TableColumn.referencedTable` 的注释写明 SQLite **恒** `undefined`（迁移期的
   * SQLite 交付库不一定声明这些外键，报了会让同一份登记在两个方言上分叉）。
   * 所以这条只在 PG 上断；SQLite 侧留一条断言钉住「恒 `undefined`」。
   */
  test('「主键同时是外键」的列带 referencedTable（子类型表），其余列不带', async () => {
    await probe.db.connection().query(`
      drop table if exists introspect_subtype;
      drop table if exists introspect_supertype;
      create table introspect_supertype (
        id bigint primary key,
        label text
      );
      create table introspect_subtype (
        id bigint primary key references introspect_supertype (id),
        extra text
      )
    `)
    const columns = await tableColumnsOf(probe.db.connection(), 'introspect_subtype')
    const referenceOf = (name: string) => columns.find((column) => column.name === name)?.referencedTable
    expect(referenceOf('id')).toBe('introspect_supertype')
    // 不是外键的列必须留 `undefined`：`id` 的那一条不能靠「所有列都填」蒙对。
    expect(referenceOf('extra')).toBeUndefined()
  })

  test('复合主键 ⇒ primaryKey 留空', async () => {
    const schema = await tableSchemaOf(probe.db.connection(), 'introspect_composite')
    expect(schema.columns.filter((column) => column.primary).map((column) => column.name)).toEqual(['left_key', 'right_key'])
    expect(schema.primaryKey).toBeUndefined()
  })

  test('表不存在 ⇒ 空列而不是抛错（`information_schema` 只是查不到行）', async () => {
    expect(await tableColumnsOf(probe.db.connection(), 'no_such_probe')).toEqual([])
  })

  /**
   * 见 sql.js 那一条的同名用例：批量与逐表必须同形。PG 侧的批量走的是
   * **一条** `information_schema.columns`（投影与逐表共用同一个常量），
   * 所以这条同时守住「常量被谁改了都一致」。
   */
  test('全库批量内省 ≡ 逐表内省（同一份事实）', async () => {
    const all = await tableSchemasOf(probe.db.connection())
    expect(all.map((schema) => schema.table))
      .toEqual([...(await tableNamesOf(probe.db.connection()))])
    for (const schema of all) {
      expect(schema).toEqual(await tableSchemaOf(probe.db.connection(), schema.table))
    }
    // `referencedTable` / `integerWidth` / `generatedAlways` 这三条最容易被
    // 「换个查询形状」悄悄丢掉，夹具里逐条点名。
    const pid = all.find((schema) => schema.table === 'introspect_probe')
    expect(pid?.columns.find((column) => column.name === 'id')?.generatedAlways).toBe(true)
    expect(pid?.columns.find((column) => column.name === 'id')?.integerWidth).toBe(64)
  })

  test('表名清单只含当前 schema 的 BASE TABLE', async () => {
    // 视图不是 `BASE TABLE`：登记入口不该把视图当表（只读，写侧必然失败）。
    // 先建出来，再断言它**不**在清单里。
    await probe.db.connection().query(
      'create or replace view introspect_probe_view as select id from introspect_probe',
    )
    // 建完立刻断言，再拆掉：留到 `afterAll` 会让别处的 `drop table` 报
    // `2BP01`（还有依赖对象），而那条报错会把「内省错了」伪装成「夹具没收拾干净」。
    try {
      const names = await tableNamesOf(probe.db.connection())
      expect(names).toContain('introspect_probe')
      expect(names).toContain('introspect_composite')
      // 视图不是 BASE TABLE：登记入口不该把视图当表（它是只读的，写侧必然失败）。
      expect(names).not.toContain('introspect_probe_view')
    } finally {
      await probe.db.connection().query('drop view if exists introspect_probe_view')
    }
  })
})

/**
 * 归一化是本模块**唯一**的纯函数判据，单独钉一遍：
 * 它的输入是方言原文，输出是下游（登记草案 / 契约描述符）唯一认的词表。
 */
describe('SQLite 类型归一化', () => {
  test('亲和性 → 与 PostgreSQL 同一套词', () => {
    const cases: [string, string][] = [
      ['INTEGER', 'bigint'],
      ['BIGINT', 'bigint'],
      ['TEXT', 'text'],
      ['VARCHAR(255)', 'text'],
      ['BOOLEAN', 'boolean'],
      ['BOOL', 'boolean'],
      ['JSON', 'jsonb'],
      ['TIMESTAMP', 'timestamp without time zone'],
      ['DATETIME', 'timestamp without time zone'],
      ['DATE', 'date'],
      ['TIME', 'time without time zone'],
      ['NUMERIC', 'numeric'],
      ['DECIMAL(18,4)', 'numeric'],
      ['REAL', 'double precision'],
      ['DOUBLE', 'double precision'],
      ['', 'text'],
    ]
    for (const [declared, expected] of cases) {
      expect({ declared, type: normalizeSqliteType(declared) }).toEqual({ declared, type: expected })
    }
  })

  test('运行期 CRUD 表达不了的类型 → undefined（不猜一个 string）', () => {
    for (const type of ['bytea', 'uuid[]', 'my_enum', 'interval', 'point']) {
      expect({ type, storage: storageTypeOf(type) }).toEqual({ type, storage: undefined })
    }
  })
})
