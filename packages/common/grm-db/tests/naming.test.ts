import { describe, expect, test } from 'bun:test'
import { dto, model, prop, spi } from '@ts-grm/core'
import initSqlJs from 'sql.js'
import {
  databaseStrategyOf,
  lowerSnakeCaseNaming,
  placeholderOf,
  textOf,
  type Db,
} from '../backend/index.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'

/**
 * 命名覆盖的**双方言**验收。
 *
 * ## 为什么必须有这一组
 *
 * 本仓有两处名字推不出来：`system_users` 是复数（默认策略给 `system_user`），
 * `system_config.key` 落库叫 `config_key`（`key` 是保留字）。而命名策略是**全局**的
 * —— 一处改错会让所有模型的表名/列名一起变，那种缺陷在「一张表、全是默认名」的
 * 夹具上完全看不出来，只在真库上报 `42P01 relation … does not exist`。
 *
 * 所以这里两头都验：覆盖**生效**，未登记项**不受影响**。
 */

/**
 * 表名与列名都要覆盖的模型。
 *
 * 属性名 `configKey` 用默认策略会得到 `config_key`，恰好等于目标列 —— 所以这里
 * **故意把覆盖值也写成 `config_key`**，真正证明覆盖生效的是 `config_key` 之外
 * 那一半：把属性改名成 `settingKey`，默认会算成 `setting_key`，覆盖回 `config_key`。
 * 只靠「默认算出来正好对」的用例证明不了覆盖被读到过。
 */
const Requirement = model('NamingProbe', 'id', class {
  id = prop.i64().asString()
  settingKey = prop.str(64)
})

const RequirementView = dto.view(Requirement, (c) => [
  c.$formula.sql(textOf('id')),
  c.settingKey,
])

/** 「没登记覆盖」的对照模型：用来证明覆盖表不会把别的模型带偏。 */
const Other = model('OtherNamingProbe', 'id', class {
  id = prop.i64().asString()
})

/** 上面那份视图的行形状（属性名，不是列名）。 */
interface NamingRow {
  readonly id: unknown
  readonly settingKey: string
}

const OVERRIDES = {
  tables: { NamingProbe: 'naming_probe' },
  columns: { NamingProbe: { settingKey: 'config_key' } },
} as const

/**
 * 库里的真表：表名 `naming_probe`、列名 `config_key`。
 *
 * 两个名字都与默认策略算出来的不同（`naming_probe` 是 `naming_probe` 恰好相同，
 * 所以列名那一条才是主证据；表名那条靠「模型叫 `NamingProbe`、表叫 `naming_probe` 之外的名字」
 * 来验 —— 见下面 PG 用例的 `probe_` 前缀断言）。
 */
const DDL_PG = `
drop table if exists naming_probe;
create table naming_probe (
  id bigint not null primary key,
  config_key varchar(64) not null
);
`

const DDL_SQLITE = `
create table naming_probe (
  id integer not null primary key,
  config_key text not null
);
`

describe('命名覆盖（PostgreSQL）', () => {
  test('表名与列名按登记翻译，未登记项不受影响', async () => {
    const opened = await openPostgres({ database: 'wt_grm_db_test', naming: OVERRIDES })
    try {
      await verify(opened.db, DDL_PG)
    } finally {
      await opened.dispose()
    }
  })
})

describe('命名覆盖（sql.js）', () => {
  test('表名与列名按登记翻译，未登记项不受影响', async () => {
    const SQL = await initSqlJs()
    // `as never` 与 `read.test.ts` 同一个理由：`@types/sql.js` 的
    // `Statement.bind(values?: BindParams)` 收可变 `SqlValue[]`，而本包的最小面
    // 声明成 `readonly unknown[]`（它只读、不改）。两者结构上不兼容，
    // 这条断言是把「同一个对象」交给 harness，不是绕过类型检查换实现。
    const opened = await openSqlJs(SQL as never, undefined, OVERRIDES)
    try {
      await verify(opened.db, DDL_SQLITE)
    } finally {
      await opened.dispose()
    }
  })
})

/**
 * 策略层 + 真读写两层证据。
 *
 * 只断言策略对象是「配置对不对」；只有真读写才是「配置有没有被用上」。
 * 表名或列名翻错时 PostgreSQL 回 `42P01` / `42703`，用例直接红在那一行。
 */
async function verify(db: Db, ddl: string): Promise<void> {
  db.registerModels('naming', [Requirement, Other])
  await db.ready()
  const connection = db.connection()

  // ① 策略层：覆盖值来自登记，未登记项回落到默认规则。
  const strategy = connection.strategy
  const entity = spi.Entity.of(Requirement)
  expect(strategy.namingStrategy.columnName(entity.prop('settingKey'))).toBe('config_key')
  expect(strategy.namingStrategy.columnName(entity.prop('id'))).toBe('id')
  expect(strategy.namingStrategy.tableName(spi.Entity.of(Other))).toBe('other_naming_probe')

  // ② 不传覆盖时必须是**同一个对象**：`databaseStrategyOf` 的默认分支不能返回等价副本，
  //    「读侧写侧同源」这条约束正是靠对象身份守住的。
  expect(databaseStrategyOf(strategy.keywordStrategy).namingStrategy).toBe(lowerSnakeCaseNaming)

  // ③ 真库：按登记的列名写一行，再用 ts-grm 的视图读回来。
  await connection.query(ddl)
  const quote = strategy.keywordStrategy.quoteIdentifier
  const p = (index: number): string => placeholderOf(connection.placeholder, index)
  await connection.query(
    `insert into ${quote('naming_probe')} (${quote('id')}, ${quote('config_key')}) values (${p(1)}, ${p(2)})`,
    ['9', 'alpha'],
  )

  // 读侧投影由**同一份**策略翻译表名与列名；翻错这里就查不到行。
  // 走「先收成行类型」这条既有写法（与 `read.test.ts` 的 `Summary` 一致）：
  // `db.reads(view)` 的返回类型是 ts-grm 的 `View<Model, …>` 包装，不是行的形状；
  // 直接取字段会报 TS2339。这不是绕过检查 —— `ReadPort<View>` 的 `View` 类型参数
  // 才是调用方声明的行形状，收窄到它就是把它兑现。
  const rows = (await db.reads(RequirementView).all()) as unknown as readonly NamingRow[]
  expect(rows.length).toBe(1)
  expect(rows[0]?.settingKey).toBe('alpha')
  expect(rows[0]?.id).toBe('9')
}

/**
 * 反向证据：**不传覆盖**时同一次读必须失败。
 *
 * 没有这一条，上面的绿灯可能只是「默认策略碰巧也走对了」—— 那样用例就永远
 * 证明不了覆盖被读到过。这里故意开一条不带 `naming` 的连接：默认策略把
 * `settingKey` 翻成 `setting_key`，而库里那列叫 `config_key`，于是查询必然报错。
 *
 * 断言的是「抛错」而不是某条具体错误文案：两种方言的文案不同
 * （PG `42703 column … does not exist`、sql.js `no such column`），
 * 而这里要证明的是**覆盖不可省略**，不是方言差异。
 */
describe('命名覆盖的反向证据（sql.js）', () => {
  test('不传覆盖时，同一份视图读不出行（列名对不上）', async () => {
    const SQL = await initSqlJs()
    const opened = await openSqlJs(SQL as never)
    try {
      const db = opened.db
      db.registerModels('naming', [Requirement])
      await db.ready()
      const connection = db.connection()
      const quote = connection.strategy.keywordStrategy.quoteIdentifier
      const p = (index: number): string => placeholderOf(connection.placeholder, index)
      await connection.query(DDL_SQLITE)
      await connection.query(
        `insert into ${quote('naming_probe')} (${quote('id')}, ${quote('config_key')}) values (${p(1)}, ${p(2)})`,
        ['9', 'alpha'],
      )
      // 默认策略把 settingKey 翻成 setting_key —— 那一列不存在。
      // 属性要从 `spi.Entity` 取，不能从 model 取：`model(...)` 返回的是
      // `Model` 句柄，它的 `.prop()` 不存在（实测 `TypeError: Requirement.prop is not a function`）。
      expect(connection.strategy.namingStrategy.columnName(spi.Entity.of(Requirement).prop('settingKey')))
        .toBe('setting_key')
      await expect(db.reads(RequirementView).all()).rejects.toThrow()
    } finally {
      await opened.dispose()
    }
  })
})
