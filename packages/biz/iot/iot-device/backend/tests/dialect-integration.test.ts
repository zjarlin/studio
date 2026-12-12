import { describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { dialectOf } from '../sql.ts'

/** 任一时间戳即可：适配层只验证「原样透传」，不看具体值。 */
const NOW = Date.UTC(2026, 10, 28, 12)

/**
 * `sql.ts` 方言适配层的用例。
 *
 * 这一层是**纯字符串与参数表**的构造，跑在两种方言上都不会连库，所以放在
 * 无条件执行的 describe 里。上游 `e07b3a48` 的同名文件里还有一组
 * 「装配域双方言集成」用例，它们把服务架在裸 SQL 夹具上 —— 那是上游
 * 「服务内部全用 `db.query()`」的实现形状；本包现实现走 `tgm-ext` 的模型端口，
 * 同场景由 `assembly-read-sqljs.test.ts` / `assembly-read-postgres.test.ts`
 * 用真迁移链覆盖，详见文件末尾的说明。
 */
/**
 * 不依赖任何数据库的适配器用例。
 *
 * 占位符由 `rawSql` / `db.query` 在边界上归一；适配器只产出方言中立的 `?N`，
 * 因此这里断言的是「片段形状」与「绑定器顺序」，不是最终的 `$n` 文本。
 */
describe('SQL 方言适配器（无数据库）', () => {
  const fake = (dialect: 'postgres' | 'sqlite', placeholder: 'numbered' | 'positional') =>
    dialectOf({
      // `Db.connection()` 是**方法**，连接资源的类型是它的返回类型：
      // 断言到 `Db['connection']`（方法本身）会写出「返回一个函数」的替身，
      // `SqlDialect` 里 `this.db.connection().dialect` 就取不到方言。
      connection: () =>
        ({ dialect, placeholder }) as unknown as ReturnType<Db['connection']>,
    })

  test('PG 的列类型片段；占位符文本交给 rawSql 归一', () => {
    const d = fake('postgres', 'numbered')
    expect(d.sql(`SELECT 'when? ' AS literal, ?1 AS a, ?2 AS b`))
      .toBe(`SELECT 'when? ' AS literal, ?1 AS a, ?2 AS b`)
    expect(d.jsonParam('?')).toBe('?::jsonb')
    expect(d.digestExpr('?')).toBe('md5(?::jsonb::text)')
    expect(d.completedAtExpr()).toBe('now()')
    expect(d.completedAtParams(123)).toEqual([])
  })

  test('SQLite 的列类型片段；占位符文本交给 rawSql 归一', () => {
    const d = fake('sqlite', 'positional')
    expect(d.sql(`SELECT 'when? ' AS literal, ?1 AS a, ?2 AS b`))
      .toBe(`SELECT 'when? ' AS literal, ?1 AS a, ?2 AS b`)
    expect(d.bool(true)).toBe(1)
    expect(d.timeValue(NOW)).toBe(NOW)
    expect(d.jsonParam('?')).toBe('?')
    expect(d.digestExpr('?')).toBe('?')
    expect(d.completedAtExpr()).toBe('?')
    expect(d.completedAtParams(123)).toEqual([123])
  })

  test('idEquals：PG 用原生 bigint 参数走索引，SQLite 保留 CAST；非十进制走恒假', () => {
    const pg = fake('postgres', 'numbered')
    const sqlite = fake('sqlite', 'positional')
    const bPg = pg.bindings()
    const bSqlite = sqlite.bindings()
    expect(pg.idEquals('t.device_node_id', '10', bPg)).toBe('t.device_node_id = ?1::bigint')
    expect(sqlite.idEquals('t.device_node_id', '10', bSqlite)).toBe('CAST(t.device_node_id AS TEXT) = ?1')
    expect(bPg.bindings).toEqual(['10'])
    expect(bSqlite.bindings).toEqual(['10'])
    // 非十进制值不产生占位符：PG 的 ::bigint 会抛 invalid input syntax。
    const bPg2 = pg.bindings()
    expect(pg.idEquals('t.id', 'abc', bPg2)).toBe('1 = 0')
    expect(bPg2.bindings).toEqual([])

    // sql() 模板风格（worker / 操作记录）共用同一口径。
    expect(pg.sql(`WHERE ${pg.idEqualsParam('id')}`)).toBe('WHERE id = ?::bigint')
    expect(sqlite.sql(`WHERE ${sqlite.idEqualsParam('id')}`)).toBe('WHERE CAST(id AS TEXT) = ?')
  })
})

// ---------------------------------------------------------------------------
// 关于上游那组「装配域双方言集成」
//
// 上游 `e07b3a48` 在同一文件里还带了 5 条 `装配域双方言集成` 用例，它们是把
// `AssemblyViewService` / `ComponentCatalogService` / `TelemetryQueryService`
// 直接架在**裸 SQL 夹具连接**上跑（`new AssemblyViewService(fixture.db)`）。
//
// 那套写法属于上游的「服务内部全用 `db.query()` 裸 SQL」实现。本包的当前实现
// 走 `tgm-ext` 的**模型端口**（`queries()` / `selects()`，按描述符投影），
// 服务构造要求的是已注册模型的 `Db`，裸 SQL 夹具上没有模型 —— 实测报
// `tgm-ext: 没有名为 "IotComponentCatalog" 的模型。已注册 0 个`。
//
// 同场景的覆盖在本地是**更强**的两份（真迁移链 + 真模型注册）：
//   - `assembly-read-sqljs.test.ts`   （真 sql.js）
//   - `assembly-read-postgres.test.ts`（真 PostgreSQL）
// 它们逐条验视图 / 组件库 / 运行时查询在两种方言上的结果，正是上游那 5 条
// 想验的东西。所以这里只保留**与本架构无关**的适配器层用例（`sql.ts`），
// 不复活那 5 条 —— 复活等于把裸 SQL 实现一起搬回来。
// ---------------------------------------------------------------------------
