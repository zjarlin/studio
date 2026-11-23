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

/** 按描述符读的端口。语句形状见文件头的分工表。 */
export interface SelectPort<Row> {
  /**
   * 等值条件读（多个键取 AND）。空对象是**显式拒绝**：
   * 「无条件读全表」在边表上是「把别人的边也读进来」，静默给错数据的代价远高于一次报错。
   */
  where(match: Readonly<Record<string, unknown>>): Promise<Row[]>
  /** `属性 in (…)`。空数组回空结果（不发语句）—— 与 `DeletePort.whereIn()` 对空数组同一口径。 */
  whereIn(property: string, values: readonly unknown[]): Promise<Row[]>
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

  const select = async (clause: string, params: readonly unknown[]): Promise<Row[]> => {
    const result = await deps.run({
      sql: `select ${projection} from ${table} where ${clause}`,
      params,
    })
    return result.rows as unknown as Row[]
  }

  return {
    async where(match) {
      const entries = Object.entries(match)
      if (entries.length === 0) {
        throw new Error(
          `grm-db: 按描述符读 ${modelName} 时没有给出任何条件。`
          + '要读全部行请显式用 whereIn 列出主键，不要依赖一次空条件的读。',
        )
      }
      const style = deps.placeholder()
      const clause = entries
        .map(([property], index) => `${columnOf(property)} = ${placeholderOf(style, index + 1)}`)
        .join(' and ')
      return await select(clause, entries.map(([, value]) => value))
    },

    async whereIn(property, values) {
      if (values.length === 0) return []
      const style = deps.placeholder()
      const slots = values.map((_, index) => placeholderOf(style, index + 1)).join(', ')
      return await select(`${columnOf(property)} in (${slots})`, [...values])
    },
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
