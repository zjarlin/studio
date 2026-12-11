import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import pg from 'pg'
import { PostgresIntrospector } from '../backend/introspector/postgres.ts'

/**
 * `excludeTables` 的**真库**验收 —— 假 introspector 证明不了下推是否真的落在 SQL 上。
 *
 * ## 为什么必须有这一份
 *
 * `exclude-tables.test.ts` 用假 introspector 验规划器的判定，但那条路有个盲区：
 * 假实现是**我自己写的**，它「执行 excludeTables」的方式就是我以为的方式。
 * 于是下面这些真缺陷在那边全绿：
 *
 * | 缺陷形状 | 假实现为什么看不出 |
 * | --- | --- |
 * | 两阶段读取把 `keptNames` 传成了 `params`（前缀维度没置空） | 假实现没有 SQL |
 * | `keptNames` 为空时没有提前返回 → `$2` 空数组 = **不限** → 把所有表读回来 | 假实现里 `[]` 就是「都不匹配」，方向相反 |
 * | 反向边（被排除表 → 受管表）根本没有查询 | 假实现可以凭空调用回调 |
 * | glob 转 SQL 下推后 `%` / `_` 被当通配符 | 假实现用的是内存匹配 |
 *
 * 所以这一份**只连真库**，且每条断言都对准上表的一行。
 *
 * ## 连库约定
 *
 * 与 `tgm-ext/tests/support/harness.ts` 同一个口径：本机 `pg-tst-252`
 * （`127.0.0.1:55432`，`tst/tst`）。连不上就**跳过**而不是失败 ——
 * 本包的默认门禁（`bun test tests`）必须在没有库的机器上也是绿的，
 * 那是 CI 的第一道，不是「有库才跑」的那道。
 *
 * ## 为什么用 `pg` 而不是 `Bun.SQL`
 *
 * `Bun.SQL` 走 `unsafe(text, values)` 时**不会**把 JS 数组序列化成 PG 数组字面量，
 * 直接报 `malformed array literal: "a,b,c"`（实测）。而 `$2::text[]` 正是本包范围下推
 * 的核心形状（见 `SCOPE_PREDICATE`）。`pg` 是生产路径用的驱动（`ts-grm-migrate` 与
 * 宿主规划器都走它），用它才验的是同一个东西。
 *
 * 这条踩坑值得留着：**假适配器会把「驱动不支持」伪装成「产品代码有 bug」**。
 */
const URL = process.env.TS_PG_URL ?? 'postgresql://tst:tst@127.0.0.1:55432/wt_tgm_exclude_test'

/** 探测：连不上就跳过整份文件（理由见文件头）。 */
async function reachable(): Promise<boolean> {
  const pool = new pg.Pool({ connectionString: URL, max: 1, connectionTimeoutMillis: 2_000 })
  try {
    await pool.query('select 1')
    return true
  } catch {
    return false
  } finally {
    await pool.end()
  }
}

const available = await reachable()

describe.skipIf(!available)('excludeTables 落到真 SQL 上（pg-tst-252）', () => {
  let pool: pg.Pool

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: URL, max: 2 })
    // 造一组**刻意互为前缀**的表：`ex_probe` 与 `ex_probe_child`。
    await pool.query('drop table if exists ex_probe_child, ex_probe_unmanaged, ex_probe')
    await pool.query('create table ex_probe(id bigint primary key, name text)')
    // 被排除、且**反向指着**受管表（这条边是「别人指着我」，见 introspector 的对照表）。
    await pool.query(
      'create table ex_probe_child(id bigint primary key, parent_id bigint references ex_probe(id))',
    )
    await pool.query(
      'create table ex_probe_unmanaged(id bigint primary key, probe_id bigint references ex_probe(id))',
    )
  })

  afterAll(async () => {
    await pool.query('drop table if exists ex_probe_child, ex_probe_unmanaged, ex_probe')
    await pool.end()
  })

  test('被排除的表连列都不读：结果里没有它，且没有读到它的列', async () => {
    const introspector = new PostgresIntrospector({
      query: pool,
      tables: ['ex_probe', 'ex_probe_child', 'ex_probe_unmanaged'],
    })
    const schema = await introspector.introspect({ excludeTables: ['ex_probe_child', 'ex_probe_unmanaged'] })
    expect(schema.tables.map((table) => table.name)).toEqual(['ex_probe'])
  })

  test('全名不当前缀：排除 `ex_probe` 不会连带排掉 `ex_probe_child`', async () => {
    // 这条守的是本包踩过两次的放大错误（见 planner.ts 的 ManagedScope）。
    // glob 里的 `*` 是显式通配，而**裸全名**必须精确匹配。
    const introspector = new PostgresIntrospector({
      query: pool,
      tables: ['ex_probe', 'ex_probe_child'],
    })
    const schema = await introspector.introspect({ excludeTables: ['ex_probe'] })
    expect(schema.tables.map((table) => table.name)).toEqual(['ex_probe_child'])
  })

  test('排除项把所有表排光 → 读回空，而不是「不限」（`$2` 空数组的方向陷阱）', async () => {
    const introspector = new PostgresIntrospector({
      query: pool,
      tables: ['ex_probe', 'ex_probe_child'],
    })
    const schema = await introspector.introspect({ excludeTables: ['ex_probe*'] })
    expect(schema.tables).toEqual([])
  })

  test('两个方向的外键边都报，且参数顺序是 `(持有方, 被指向方)`', async () => {
    // 三张表都进构造器范围（= 模型管这三张），再点名排除两张 —— 这才是真实用法：
    // `excludeTables` 只在**范围内**起作用。范围外的表本来就不读，再排除一次是空操作。
    const introspector = new PostgresIntrospector({
      query: pool,
      tables: ['ex_probe', 'ex_probe_child', 'ex_probe_unmanaged'],
    })
    const edges: string[] = []
    await introspector.introspect({
      excludeTables: ['ex_probe_child', 'ex_probe_unmanaged'],
      onExcludedReference: (table, referencedTable) => edges.push(`${table} -> ${referencedTable}`),
    })
    // ex_probe_child 指着 ex_probe（反向边，必须靠单独一次查询才拿得到）；
    // ex_probe_unmanaged 同理。两条都是「被排除 → 受管」。
    expect(edges.sort()).toEqual(['ex_probe_child -> ex_probe', 'ex_probe_unmanaged -> ex_probe'])
  })

  test('受管表指着被排除表时同样报（正向边）', async () => {
    // 换一个方向：让 ex_probe 指着 ex_probe_child。
    await pool.query('alter table ex_probe add column child_id bigint references ex_probe_child(id)')
    try {
      const introspector = new PostgresIntrospector({
        query: pool,
        tables: ['ex_probe', 'ex_probe_child', 'ex_probe_unmanaged'],
      })
      const edges: string[] = []
      await introspector.introspect({
        excludeTables: ['ex_probe_child', 'ex_probe_unmanaged'],
        onExcludedReference: (table, referencedTable) => edges.push(`${table} -> ${referencedTable}`),
      })
      expect(edges).toContain('ex_probe -> ex_probe_child')
    } finally {
      await pool.query('alter table ex_probe drop column child_id')
    }
  })

  test('范围外的表**不**算边界：它们没被点名排除，只是模型不管（真库误报的回归哨）', async () => {
    // 形状取自真库：`iot_collection_state`（92 张历史迁移链表之一）的外键指着
    // `iot_driver_binding`（模型管）。本包第一版把「不在 keptNames 里」当边界，
    // 于是这条边被判成越界，**任何一次带 `--exclude` 的规划都直接抛错**
    // （实测：`--exclude iot_device` 报 `iot_collection_state -> iot_driver_binding`）。
    //
    // 这里用 ex_probe_child 扮演「范围外」：构造器只声明 ex_probe，
    // 排除项只点名 ex_probe_unmanaged —— ex_probe_child 从未被点名，不该产生边。
    const introspector = new PostgresIntrospector({
      query: pool,
      tables: ['ex_probe', 'ex_probe_unmanaged'],
    })
    const edges: string[] = []
    await introspector.introspect({
      excludeTables: ['ex_probe_unmanaged'],
      onExcludedReference: (table, referencedTable) => edges.push(`${table} -> ${referencedTable}`),
    })
    // ex_probe_child → ex_probe 这条边存在，但它不是「被点名排除的表」的边。
    expect(edges.some((edge) => edge.startsWith('ex_probe_child'))).toBe(false)
  })

  test('排除项点名了范围外的表 → 空操作（不是报错，也不是「补读进来」）', async () => {
    const introspector = new PostgresIntrospector({
      query: pool,
      tables: ['ex_probe'],
    })
    const edges: string[] = []
    const schema = await introspector.introspect({
      excludeTables: ['ex_probe_child'],
      onExcludedReference: (table, referencedTable) => edges.push(`${table} -> ${referencedTable}`),
    })
    expect(schema.tables.map((table) => table.name)).toEqual(['ex_probe'])
    expect(edges).toEqual([])
  })

  test('命中的表逐张报出来（拼错 glob 的静默空操作要能被看见）', async () => {
    const introspector = new PostgresIntrospector({
      query: pool,
      tables: ['ex_probe', 'ex_probe_child', 'ex_probe_unmanaged'],
    })
    const hits: string[] = []
    await introspector.introspect({
      excludeTables: ['ex_probe_*'],
      onExcludedTable: (table) => hits.push(table),
    })
    // 通配命中两张，**不**命中 `ex_probe` 本身（`ex_probe_*` 要一个下划线后缀）。
    expect(hits.sort()).toEqual(['ex_probe_child', 'ex_probe_unmanaged'])

    // 对照：拼错成 `ex_probeX*` 时一个都不命中 —— 这是调用方唯一能察觉「我拼错了」的
    // 信号。没有这个回调时，这一行与上面一行在规划结果上完全一样。
    const none: string[] = []
    await introspector.introspect({
      excludeTables: ['ex_probeX*'],
      onExcludedTable: (table) => none.push(table),
    })
    expect(none).toEqual([])
  })

  test('不传 excludeTables 时行为完全不变（回归哨）', async () => {
    const introspector = new PostgresIntrospector({
      query: pool,
      tables: ['ex_probe', 'ex_probe_child', 'ex_probe_unmanaged'],
    })
    const schema = await introspector.introspect()
    expect(schema.tables.map((table) => table.name).sort()).toEqual([
      'ex_probe',
      'ex_probe_child',
      'ex_probe_unmanaged',
    ])
  })
})
