import { placeholderOf, type DbStrategy, type PlaceholderStyle } from './contract.ts'
import { descriptorOfModelNamed } from './model.ts'

/**
 * 按**描述符**读的端口。
 *
 * ## 为什么 `queries()` 不够用
 *
 * 与 `insert.ts` / `delete.ts` 同一条理由：`createQueryPort()` 走
 * `client().createQuery(model, …)`，而 `model()` 只收**一个** `idKey` ——
 * 本仓 5 张复合主键表（`role_menu_mapping` / `system_user_role` /
 * `system_user_dept` / `system_user_post` / `system_user_preference`）因此建不出模型，
 * `queries()` 对它们报「没有名为 … 的模型」。
 *
 * 而这 5 张表的**读**是真实需求：一次 `PUT /system/tenant/update` 里的
 * `contactUser.roles:[{id:2}]` 要先读回 `system_user_role` 现有的一批 `role_id`，
 * 才能算出「新增了谁、删掉了谁」（`data` 的两格就来自这个差集）。少了这一步，
 * 计数会变成「全部按新增算」。
 *
 * ## 与另外两条端口的分工
 *
 * | 端口 | 用来 |
 * | --- | --- |
 * | `queries()` / `queriesIn()` | 有模型的表，要判据渲染 / 排序 / 分页 |
 * | {@link SelectPort} | 无模型的表，只要「按等值条件取若干列」 |
 * | `deletes()` / `inserts()` | 无模型的表，写入 |
 *
 * 这里**故意只有两种条件形状**（等值 AND、单列 IN）与**不做排序 / 分页**：
 * 调用点全是「按属主取一列」这一类。要更复杂的读，说明那张表该有模型。
 *
 * ## 编号列自动 cast 成文本
 *
 * 投影里 `bigint` 列一律 `cast(… as text)`，与 `queries.ts` 的
 * `projectionOf()` 同一口径、同一个理由：19 位雪花编号在**离开数据库时**就已经
 * 经过 JS `number`（sql.js 自己 parse、`pg` 侧的 `parseInt`），任何后置转换都补不回来。
 * 于是调用点拿到的 `roleId` 是精确字符串，可以直接进下一轮 `in (…)` 条件。
 *
 * 比较**不** cast（与 `save.ts` 的 `existsOf()` 相反，那里两侧都 cast 是运维要求）。
 * 实测依据：`pg` 默认不给参数带类型 OID，PostgreSQL 把 `$1` 当 `unknown` 并按
 * 上下文推定成 `bigint`，所以 `where user_id = $1` 传字符串是对的；
 * 而显式写 `user_id = cast($1 as text)` 会得到
 * `operator does not exist: bigint = text`（SQLSTATE 42883）。
 */

/** 一次查询语句的执行面：由 `Db` 或 `DbSession` 提供，SQL 构造只有一份。 */
export interface SelectDeps {
  run(statement: {
    readonly sql: string
    readonly params?: readonly unknown[]
  }): Promise<{ readonly rows: Record<string, unknown>[] }>
  strategy(): DbStrategy
  placeholder(): PlaceholderStyle
}

/** 一条排序：属性名 + 方向。与 `ReadOrder` / `QueryOrder` 同一份形状。 */
export interface SelectOrder {
  readonly property: string
  readonly direction: 'asc' | 'desc'
}

/**
 * 一道条件。三种形状互斥（与 `DeletePort` 同一条理由：`Record` 里装不出「IN 一个
 * 数组」与「等于一个数组值」的区别）。
 */
export type SelectCriteria =
  | {
    /** 等值 AND。空对象是**显式拒绝**。 */
    readonly kind: 'equals'
    readonly match: Readonly<Record<string, unknown>>
  }
  | {
    /** `属性 in (…)`。空数组回空结果（不发语句）。 */
    readonly kind: 'in'
    readonly property: string
    readonly values: readonly unknown[]
  }

/** 带排序 / 限量的读选项。两者都可选：不给就是「数据库返回顺序、不限量」。 */
export interface SelectOptions {
  readonly orders?: readonly SelectOrder[]
  /** `LIMIT`。`undefined` = 不限量；`0` 也是**显式拒绝**（见 `createSelectPort`）。 */
  readonly limit?: number
}

/**
 * 按描述符读的端口。语句形状见文件头的分工表。
 *
 * ## 为什么 `where()` 之外还要 `list()`
 *
 * `where()` / `whereIn()` 是「按属主取一批」那一类调用点的最短形状，它们**不带**
 * 排序与限量。而 `iot_scada_page_release`（复合主键 `tenant_id + code + revision`）
 * 的读是「按 `revision` 降序取第一条」/「取前 100 条」—— 少了排序就取不到「最新
 * 一版」，而这个错误不会报错，只会让页面永远显示某一版随机版本。
 *
 * 所以加一条 `list(criteria, options)`，把排序与限量**显式**表达出来；`where()` /
 * `whereIn()` 保留为它的两个便捷形状（内部转调同一个实现）。
 */
export interface SelectPort<Row> {
  /**
   * 等值条件读（多个键取 AND）。空对象是**显式拒绝**：
   * 「无条件读全表」在边表上是「把别人的边也读进来」，静默给错数据的代价远高于一次报错。
   */
  where(match: Readonly<Record<string, unknown>>): Promise<Row[]>
  /** `属性 in (…)`。空数组回空结果（不发语句）—— 与 `DeletePort.whereIn()` 对空数组同一口径。 */
  whereIn(property: string, values: readonly unknown[]): Promise<Row[]>
  /** 带排序 / 限量的读。`criteria` 的三种形状见 {@link SelectCriteria}。 */
  list(criteria: SelectCriteria, options?: SelectOptions): Promise<Row[]>
}

/**
 * 造一个按描述符读的端口。
 *
 * `modelName` 用 `db.modelNamed()` 的口径（模型名，不是表名），`properties` 写
 * **模型属性名**（驼峰）—— 列名由描述符给，功能包一个字面量列名都不出现。
 */
export function createSelectPort<Row>(
  deps: SelectDeps,
  modelName: string,
  properties: readonly string[],
): SelectPort<Row> {
  const descriptor = descriptorOfModelNamed(modelName)
  if (descriptor === undefined) {
    throw new Error(
      `grm-db: 模型 "${modelName}" 没有对应的描述符，无法按属性名读。`
      + '请用 modelOfDescriptor()/splitModelsOfDescriptors() 建模型（它们会登记描述符）。',
    )
  }
  const unknown = properties.filter((property) => descriptor.columns[property] === undefined)
  if (unknown.length > 0) {
    throw new Error(
      `grm-db: 模型 ${modelName} 没有属性 ${unknown.join(', ')}，无法声明投影。`
      + '属性名写的是模型属性（驼峰），拼错的症状是 SQL 里出现不存在的列。',
    )
  }

  const quote = (name: string): string => deps.strategy().keywordStrategy.quoteIdentifier(name)
  const columnOf = (property: string): string => {
    const column = descriptor.columns[property]
    if (column === undefined) {
      // 只有条件里才会走到（投影已在构造期校验过）。
      throw new Error(
        `grm-db: 模型 ${modelName} 没有属性 "${property}"，无法构造读取条件。`
        + '属性名写的是模型属性（驼峰），不是列名。',
      )
    }
    return quote(column.name)
  }

  /**
   * 投影：`bigint` 走 `cast(… as text)`，其余直取；别名恒等于属性名。
   *
   * ## 别名必须自己加双引号，不能用 `quoteIdentifier()`
   *
   * `keywordStrategy.quoteIdentifier()` 只给**保留字**加引号，驼峰名会原样输出。
   * 而 PostgreSQL 对未加引号的标识符做小写折叠 —— 实测（`wt_grm_db_test`）：
   *
   * ```
   * select cast(role_id as text) as roleId from system_user_role_probe
   *   → [{ "roleid": "2" }]        ← 键变成了小写
   * select cast(role_id as text) as "roleId" from system_user_role_probe
   *   → [{ "roleId": "2" }]        ← 要的形状
   * ```
   *
   * 症状是「PG 上 `row.roleId` 是 `undefined`、sql.js 上正常」（SQLite 不折叠大小写），
   * 也就是一个只在服务端形态出现的空值。两种方言都接受双引号标识符（SQLite 的
   * `"x"` 是标准写法，不是字符串字面量），所以这里一律加。
   */
  const projection = properties
    .map((property) => {
      const column = columnOf(property)
      const expr = descriptor.columns[property]?.type === 'bigint' ? `cast(${column} as text)` : column
      return `${expr} as ${doubleQuoted(property)}`
    })
    .join(', ')
  const table = quote(descriptor.tableName)

  /**
   * 一条完整语句（`where` + `order by` + `limit`）。
   *
   * `ORDER BY` 的方向由 {@link SelectOrder.direction} 决定，列名仍从描述符取 ——
   * 功能包写的永远是属性名。
   *
   * `NULLS FIRST/LAST` **不显式给**：`revision` / `tenant_id` 这类排序列在 DDL 里
   * 都是 `NOT NULL`，而两种方言对含 NULL 的列默认方向不同（PG 认为 NULL 最大、
   * SQLite 认为最小）。给一条「只对含 NULL 列才有意义」的显式子句会让读者以为
   * 这里有排序语义要守，而真正的判据是「排序列非空」—— 那条由表的约束保证。
   */
  const run = async (
    clause: string,
    params: readonly unknown[],
    options: SelectOptions,
  ): Promise<Row[]> => {
    /**
     * 排序列**必须带表名限定**。
     *
     * 投影给每一列都起了与属性名同名的别名（`cast(revision as text) as "revision"`），
     * 而两种方言的 `ORDER BY` 都会**优先解析输出别名**。于是 `order by "revision"`
     * 排的是 cast 后的**文本**而不是原来的 `bigint` 列 —— 实测两方言同一份六行数据
     * （`revision` 为 1 / 2 / 9 / 99 / 100 / 105）：
     *
     * ```
     * sql.js (.probe/order-alias.ts)
     *   by alias  : [["99"],["9"],["2"]]
     *   by t.col  : [["105"],["100"],["99"]]
     *
     * PostgreSQL (docker exec pg-tst-252 psql -d wt_grm_db_test)
     *   order by revision desc            → 99, 9, 2
     *   order by order_probe.revision desc → 105, 100, 99
     * ```
     *
     * 这条缺陷不会报错，只会让「最新一版」变成字典序最大的那一版
     * （99 > 105）。带表名之后 `"revision"` 只可能是列，别名不再参与解析。
     * 顺带一个好处：`select ... from t where ...` 本来就只有一张表，限定名无歧义。
     *
     * ## 为什么回归用例要另起一张表
     *
     * 「属性名 == 列名」才是必要条件。`roleId`（列 `role_id`）上别名与列名不同，
     * `order by "roleId"` 只能解析到别名，两种写法给同一份结果 —— 用那种表写断言，
     * 改坏实现也全绿（实测）。`tests/select.test.ts` 的 `ORDER_PROBE` 就是为此存在的。
     */
    const orders = (options.orders ?? []).map(
      (order) => `${table}.${columnOf(order.property)} ${order.direction === 'desc' ? 'desc' : 'asc'}`,
    )
    const limit = options.limit === undefined
      ? ''
      // 值已经是 `number` 且下面校验过是正安全整数，所以直接内联。
      // 不绑参是因为 `LIMIT $1` 在 sql.js 上要靠 SQLite 的 `LIMIT ?` 支持（可用），
      // 但 PG 的 `LIMIT $1` 要求参数可推成 bigint —— 而 `pg` 默认不给参数带 OID，
      // 于是得到一个 `unknown` 参数。内联一个已校验的整数在两种方言上都没有这层推断。
      : ` limit ${options.limit}`
    const orderBy = orders.length === 0 ? '' : ` order by ${orders.join(', ')}`
    const result = await deps.run({
      sql: `select ${projection} from ${table} where ${clause}${orderBy}${limit}`,
      params,
    })
    return result.rows as unknown as Row[]
  }

  const clauseOf = (criteria: SelectCriteria): { clause: string; params: readonly unknown[] } => {
    const style = deps.placeholder()
    if (criteria.kind === 'equals') {
      const entries = Object.entries(criteria.match)
      if (entries.length === 0) {
        throw new Error(
          `grm-db: 按描述符读 ${modelName} 时没有给出任何条件。`
          + '要读全部行请显式用 whereIn 列出主键，不要依赖一次空条件的读。',
        )
      }
      return {
        clause: entries
          .map(([property], index) => `${columnOf(property)} = ${placeholderOf(style, index + 1)}`)
          .join(' and '),
        params: entries.map(([, value]) => value),
      }
    }
    return {
      clause: `${columnOf(criteria.property)} in (${criteria.values.map((_, index) => placeholderOf(style, index + 1)).join(', ')})`,
      params: [...criteria.values],
    }
  }

  const assertOptions = (options: SelectOptions): void => {
    if (options.limit === undefined) return
    if (!Number.isSafeInteger(options.limit) || options.limit <= 0) {
      // `limit: 0` 不是「不限量」：本包的 `QueryPort` 把 `0` / `-1` / `INT_MAX`
      // 当作「不要 LIMIT」（那是旧协议的分页语义），但这条端口只有 SQL 的
      // `LIMIT n` 一个意思 —— 在这里静默把 `0` 当成不限量会让「取前 0 条」
      // 变成「取全表」，而那是一次静默的数据外泄。
      throw new Error(
        `grm-db: 按描述符读 ${modelName} 的 limit 必须是正安全整数，收到 ${String(options.limit)}。`
        + '要「不限量」请省略 limit，不要用 0 / -1 —— 那条语义属于分页端口，不属于这里。',
      )
    }
  }

  /**
   * `list` 的独立实现（不是对象方法上的 `this.list`）。
   *
   * 三个入口都会调用它，而对象方法里的 `this` 在 `const { where } = port` 时就断了 ——
   * 那种调用方式在本仓真实存在（用例里 `await db.selects(…).where({...})` 是链式，
   * 但 `DeletePort` 的调用点里有先把方法取出来的写法）。用一个闭包变量，两个方向都对。
   */
  const list = async (criteria: SelectCriteria, options: SelectOptions = {}): Promise<Row[]> => {
    // 空 `IN` 在这里也要早退回空：`in ()` 是语法错，而「这批值一个都没有」
    // 的真意就是一条都不命中（与 `whereIn([])` 同一口径）。
    if (criteria.kind === 'in' && criteria.values.length === 0) return []
    assertOptions(options)
    const { clause, params } = clauseOf(criteria)
    return await run(clause, params, options)
  }

  return {
    where: (match) => list({ kind: 'equals', match }),
    whereIn: (property, values) => list({ kind: 'in', property, values }),
    list,
  }
}

/**
 * 强制加双引号的标识符（内嵌的 `"` 翻倍）。
 *
 * 只用在**投影别名**上：属性名是驼峰，而 `quoteIdentifier()` 不给驼峰加引号 ——
 * PostgreSQL 于是把小写折叠掉，见 {@link createSelectPort} 里那段实测。
 * 表名与列名都来自描述符（蛇形），仍走连接的 `quoteIdentifier()`，两处判据不混。
 */
function doubleQuoted(name: string): string {
  return `"${name.replaceAll('"', '""')}"`
}
