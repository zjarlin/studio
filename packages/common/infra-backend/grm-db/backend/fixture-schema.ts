/**
 * **会 `DROP TABLE` 的测试夹具**如何把自己关进一个 schema —— 判据只写在这里。
 *
 * ## 为什么这个文件存在
 *
 * 2026-12-03 两次删掉共享对拍库 `wt_imp_jvm` 里的生产表（12 条 iot 登记）。两次的
 * 形状不同，但根因是同一个：**夹具与生产表同名、同一个 schema，而夹具会 `DROP`**。
 *
 * 本仓有 4 个包的 PG 夹具带 `DROP TABLE` 且共用 `TS_PG_URL`：
 *
 * | 包 | 会 DROP 的表 | 在哪个库里有同名生产表 |
 * | --- | --- | --- |
 * | `system-runtime-crud` | `runtime_resource` | 有（`V20261112_170000`） |
 * | `system-foundation` | `system_dict_data` / `system_dict_type` / `infra_config` | 有 |
 * | `system-auth` | `system_menu` / `system_role` / `system_users` … | 有 |
 * | `scada-asset` | `iot_node` / `iot_device` / `iot_scada_asset` … | 有 |
 *
 * 把同一份隔离逻辑在四个包里各抄一遍，就等于给「四条各自漂移的机会」：本仓的
 * `numberedPlaceholders()` 已经因为抄了第二遍而产生过两次分叉。所以判定与错误文案
 * 放在这里，四个夹具只调两个函数。
 *
 * ## 两条判据，缺一条就有一次真实事故
 *
 * | 判据 | 挡的是 | 只用前一条时漏掉的 |
 * | --- | --- | --- |
 * | `search_path` 里**没有** `public` | `DROP TABLE IF EXISTS` 顺着 search_path 往后找到生产表 | 第二次事故 |
 * | `current_schema()` == 夹具 schema | 设置没生效 / schema 还没建出来 | 第一次事故 |
 *
 * ### 为什么「没有 public」是必须的那一条
 *
 * 第一版写的是 `search_path = <schema>, public`，理由是「同名时第一项先命中」。
 * 那个理由对 `SELECT` / `CREATE` 成立，对 **`DROP TABLE IF EXISTS` 不成立**：
 * 未限定的表名会**逐个 schema 搜过去**，第一个不存在就继续往后找。
 *
 * ```sql
 * -- search_path = rt_fixture_1_1, public   （schema 是空的）
 * DROP TABLE IF EXISTS runtime_resource
 * --   rt_fixture_1_1.runtime_resource  不存在 → 继续
 * --   public.runtime_resource         存在   → 删掉
 * ```
 *
 * `current_schema()` 那时**正确返回** `rt_fixture_1_1`，所以只验前一条的话守卫通过、
 * 数据照样没了。**「写到哪里」和「删掉哪里」是两个问题。**
 *
 * `pg_catalog` 与 `information_schema` 是 PostgreSQL **隐式**搜索的，不在
 * `search_path` 里也一直可用 —— 所以去掉 `public` 不影响任何内省语句。
 *
 * ## 为什么走连接串的 `options`，而不是 `SET search_path`
 *
 * 池里的会话是按需签出的：`SET` 只改签出时那一条，下一条语句换一条会话就回到
 * `public`。夹具的 `DROP TABLE` 一旦落在那条会话上，落点就是生产表。
 */

/** 夹具 schema 的名字前缀。带上它就是「这个 schema 是我建的、我可以删」。 */
export const FIXTURE_SCHEMA_PREFIX = 'rt_fixture'

/** `poolSize` 默认 2：夹具与用例共用一个进程，开大了会把 `max_connections` 吃满。 */
export function fixtureSchemaName(sequence: number, pid: number = process.pid): string {
  return `${FIXTURE_SCHEMA_PREFIX}_${pid}_${sequence}`
}

/**
 * 把 `search_path=<schema>`（**只有它，不带 `public`**）并进连接串的 `options`。
 *
 * 已有的 `-c` 参数（`timezone` / `application_name`）**保留**：整段替换会让
 * 「钉了 schema 就换了时区」—— 而那个症状（时间差 8 小时）离根因很远。
 *
 * 用 `-cname=value`（不带空格）而不是 `-c name=value`：后者要经
 * `URLSearchParams` 的空格编码（`+`），而 `options` 在 PostgreSQL 侧按 shell
 * 规则分词，`+` 不是空格 —— `sessionTimeZoneOf()` 已经踩过这条，这里避开。
 */
export function withFixtureSearchPath(url: string, schema: string): string {
  try {
    const parsed = new URL(url)
    const current = parsed.searchParams.get('options') ?? ''
    const addition = `-csearch_path=${schema}`
    parsed.searchParams.set('options', current.length === 0 ? addition : `${current} ${addition}`)
    // 只把 `options` 那一段的 `+` 换回 `%20`：其余的 `+`（base64、正则）不动。
    return parsed.toString().replace(/([?&]options=[^&]*)/, (segment) => segment.replaceAll('+', '%20'))
  } catch {
    // 连接串不合法时让 `pg` 自己报（它的错带参数名与位置），这里不改写、不吞错。
    return url
  }
}

/** 夹具连接最小形状：只要一条 `query`，不绑 `Db`（四个夹具的 `Db` 类型各不相同）。 */
export interface FixtureSchemaConnection {
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<{ rows: R[] }>
}

/**
 * `search_path` 与 `current_schema()` 两条判据一起验；不合就抛。
 *
 * 必须在**任何** `DROP` / `CREATE` 之前调用。「先验隔离、后动数据」是顺序上的硬
 * 要求 —— 反过来就又是同一场事故。四个夹具的调用点都写成：
 *
 * ```ts
 * await connection.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`)
 * await assertFixtureSchema(connection, schema)
 * // 这之后才允许出现 DROP / CREATE
 * ```
 *
 * ## 为什么断言「`public` 不在列表里」而不是「第一项是 schema」
 *
 * `search_path` 里再多几个别的 schema 也无害 —— 只要**生产表所在的那个**不在里面。
 * 反过来写「第一项必须是 schema」会挡住「调用方本来就有 `search_path`」的合法场景，
 * 而那种场景下安全性一点不差。
 */
export async function assertFixtureSchema(
  connection: FixtureSchemaConnection,
  schema: string,
): Promise<void> {
  const result = await connection.query<{ current_schema: unknown; search_path: unknown }>(
    "select current_schema() as current_schema, current_setting('search_path') as search_path",
  )
  const actual = String(result.rows[0]?.current_schema)
  const searchPath = String(result.rows[0]?.search_path ?? '')
  if (actual !== schema) {
    throw new Error(
      `PG 夹具：隔离 schema 没生效（期望 ${schema}，实际 ${actual}）。`
      + '夹具会 DROP TABLE，绝不能落在 public 上 —— 拒绝继续。',
    )
  }
  const entries = searchPath.split(',').map((entry) => entry.trim().replace(/^"|"$/g, ''))
  if (entries.includes('public')) {
    throw new Error(
      `PG 夹具：search_path 里有 public（${searchPath}）。`
      + '`DROP TABLE IF EXISTS` 会顺着 search_path 往后找到 public 里的生产表 —— 拒绝继续。',
    )
  }
}
