import { dsl, type SqlClient } from '@ts-grm/core'
import { placeholderOf, type DbStrategy, type PlaceholderStyle } from './contract.ts'
import { dmlModelIfSupported, dmlOf, eqOf, inOf } from './dml.ts'
import { descriptorOfModelNamed, type ModelDescriptor } from './model.ts'

/**
 * 按**描述符**删除的端口。
 *
 * ## 为什么 `writes().delete()` 不够用
 *
 * `WriteExecutor.delete(model, id)` 走的是 ts-grm 的模型元数据，而 `model()` 只收
 * **一个** `idKey` —— 本仓 5 张复合主键表（`role_menu_mapping` / `system_user_role` /
 * `system_user_dept` / `system_user_post` / `system_user_preference`）因此**建不出模型**
 * （`modelOfDescriptor()` 显式拒绝，见 `model.ts` 文件头），`writes()` 拿不到 model。
 *
 * 而这 5 张表的删除是真实需求：删一个岗位要连带清 `system_user_post`，删一个角色要清
 * `system_user_role` 与 `role_menu_mapping`。手工拼 `delete from system_user_post where
 * post_id in ($1,$2)` 能用，但那就把表名与列名写进了功能包 —— 而本仓刚把「表名 / 列名
 * 只有装配层知道」这条建立起来（`namingOverridesOfDescriptors` 的存在理由）。
 *
 * 所以这条端口**从描述符取表名与列名**：描述符覆盖全部 129 张表（含复合主键），
 * 于是功能包写的是属性名 `postId`，落库是 `post_id`，与读侧同源。
 *
 * 能投影成 ts-grm 模型（含复合主键 DML 模型）的描述符走 0.0.15 `createDelete`；
 * 运行期描述符带 `__tenant` 等模型不接受的属性名时回退到原来的参数化 SQL。
 *
 * ## 只做三种形状，且都不接受未声明的属性
 *
 * | 方法 | 语句 | 用在 |
 * | --- | --- | --- |
 * | `where(entries)` | `delete from t where a = ? and b = ?` | 按复合主键删一行（偏好表） |
 * | `whereIn(property, values)` | `delete from t where a in (?, ?, …)` | 级联清关联表 |
 * | `whereIn(property, values, match)` | `delete from t where a in (?, …) and b = ?` | 按属主批量删（角色 `delete-list`） |
 *
 * 第三条形状是**属性名 + IN + 等值**的组合，不合并进 `where(entries)`：那个
 * `Record` 里 `{ id: [...], tenantId: '3' }` 的 `id` 是「IN 一个数组」还是
 * 「等于一个数组值」只能靠猜——与 `update.ts` 拒绝「一个 `Record` 装两种条件」
 * 是同一段理由。三条形状各自是终点（直接发语句回受影响行数），没有链式累积，
 * 因为删除的调用点从不超过两种条件。
 *
 * 条件里出现描述符没声明的属性就**发语句之前**抛错：拼错的属性在 SQL 里会变成
 * `no such column`（PG）/ 静默 0 行（sql.js 上 `delete` 一条不存在的列是语法错，
 * 但 `insert` 会静默建列）—— 两种方言给两种结局，排查成本远高于一次声明期报错。
 *
 * ## 空列表是「什么都不删」，不是语法错
 *
 * `whereIn('postId', [])` 回 0 行。拼成 `in ()` 是语法错，而调用点传入空数组是
 * 完全正常的（`delete-list` 的 `distinct()` 之后理论上不会有，但 `deleteMany` 的
 * 上层可能先过滤）。这一条与 `WriteExecutor.update()` 对空 SET 的处理同一口径：
 * 语义是「没有要做的事」，比抛错更接近调用方的意图。
 */

/**
 * 参数里出现 `undefined` 就**在发语句之前**抛错。
 *
 * ## 为什么这不是「洁癖」，而是一处已发生的静默数据缺陷
 *
 * 两种方言对 `undefined` 的处置**殊途同归，且都不可见**：
 *
 * | 路径 | `whereIn('a', [1], { b: undefined })` |
 * | --- | --- |
 * | PostgreSQL | `pg` 把 `undefined` 当未定义参数绑成 `NULL` → `b = NULL` 恒不成立 → **删 0 行，无异常** |
 * | sql.js（本驱动） | `runQuery()` 的 `sqlValueOf()` 把 `undefined` 归一成 `null` → 同上，**删 0 行，无异常** |
 *
 * 逐格实测过：把这一层守卫去掉后，**两侧的 promise 都是 resolve**（不是 reject）——
 * 也就是说「删 0 行」在两种方言上都是**静默**的。注意 sql.js **裸驱动**会抛
 * `tried to bind a value of an unknown type (undefined)`，但那条路走不到：
 * 本包的 `runQuery()` 一定先过 `sqlValueOf()`。这一点必须写清楚，否则照「sql.js 会抛」
 * 去推断「本地会红、生产才静默」，会漏掉本地也静默。
 *
 * 实测（`:48201` 的产品 `thingModels` 整体替换）就是踩在这一格上：
 * 调用点把 `whereIn(属性, IN 取值, 等值 AND)` 的三个参数写反了，于是「删多个」
 * 时等值那一格只能传 `undefined`。结果是 **200 + 正确的 `data` 条数 + 库里一行没删**，
 * 还在外面套了一层 `.catch(() => 0)` —— 连抛错的机会都没有。
 *
 * 症状「回包对、库不对」是最贵的一种：信封对、写后读也对（`get` 照库回旧值），
 * 只有直接数关联表才看得见。所以守在这里而不是守在某一个调用点 ——
 * 「条件里有一个 `undefined`」在任何调用点上都不可能有正确语义：
 *
 * - 当成「没有这个条件」→ 上面那条会退化成「删该属主的全部行」，比删 0 行更危险；
 * - 当成 `NULL` → PG 上恒不成立、sql.js 上炸，同一个请求两种结局。
 *
 * 要表达「等于 NULL」请显式传 `null`（`b = NULL` 恒不成立这件事由 SQL 负责，
 * 本端口不把 `null` 改写成 `is null`，也不该改）。
 */
function rejectUndefined(where: string, params: Readonly<Record<string, unknown>>): void {
  const dirty = Object.entries(params).filter(([, value]) => value === undefined)
  if (dirty.length === 0) return
  throw new Error(
    `tgm-ext: 删除条件里有 undefined（${where} 的 ${dirty.map(([key]) => key).join(', ')}）。`
    + 'PG 会把 undefined 绑成 NULL（条件恒不成立 → 静默删 0 行），sql.js 会抛错 —— '
    + '两种方言两种结局，所以这里直接拒绝。要「没有这个条件」请不要把键放进来；'
    + '要「等于 NULL」请显式传 null。',
  )
}

/** 一次删除语句的执行面：由 `Db` 或 `DbSession` 提供，SQL 构造只有一份。 */
export interface DeleteDeps {
  run(statement: {
    readonly sql: string
    readonly params?: readonly unknown[]
  }): Promise<{ readonly rowCount: number }>
  strategy(): DbStrategy
  placeholder(): PlaceholderStyle
  /** 执行 DML 的客户端；池与事务会话各自提供同一条连接上的实例。 */
  client(): SqlClient
}

/** 删除端口。语句形状见文件头的两张表。 */
export interface DeletePort {
  /**
   * 等值条件删除（多个键取 AND）。
   *
   * 空对象是**显式拒绝**而不是 `delete from t`（删全表）：调用点忘了填条件时，
   * 静默清空整张表的代价远高于一次报错。
   */
  where(match: Readonly<Record<string, unknown>>): Promise<number>
  /**
   * `属性 in (…)`，可选再与一组等值条件取 AND。
   *
   * `match` 省略时就是纯 IN。空数组回 0（什么都不删），不发语句 —— 即使还带了
   * `match`：语义是「这批值为空，一行都不命中」，比「只按 `match` 删」更接近调用方
   * 的意图（后者会把属主下的行全删掉）。
   */
  whereIn(
    property: string,
    values: readonly unknown[],
    match?: Readonly<Record<string, unknown>>,
  ): Promise<number>
}

/** 造一个删除端口。`modelName` 用 `db.modelNamed()` 的口径（模型名，不是表名）。 */
export function createDeletePort(deps: DeleteDeps, modelName: string): DeletePort {
  const target = (): {
    readonly descriptor: ModelDescriptor
    readonly table: string
    readonly columnOf: (property: string) => string
    readonly quote: (name: string) => string
  } => {
    const descriptor = descriptorOfModelNamed(modelName)
    if (descriptor === undefined) {
      throw new Error(
        `tgm-ext: 模型 "${modelName}" 没有对应的描述符，无法按属性名删除。`
        + '请用 modelOfDescriptor()/splitModelsOfDescriptors()/buildModelsFromSpecs() 建模型（它们会登记描述符）。',
      )
    }
    const quote = (name: string): string => deps.strategy().keywordStrategy.quoteIdentifier(name)
    return {
      descriptor,
      table: quote(descriptor.tableName),
      quote,
      columnOf(property) {
        const column = descriptor.columns[property]
        if (column === undefined) {
          throw new Error(
            `tgm-ext: 模型 ${modelName} 没有属性 "${property}"，无法构造删除条件。`
            + '属性名写的是模型属性（驼峰），不是列名 —— 拼错的症状是 SQL 里出现不存在的列。',
          )
        }
        return quote(column.name)
      },
    }
  }

  return {
    async where(match) {
      const entries = Object.entries(match)
      if (entries.length === 0) {
        throw new Error(
          `tgm-ext: 删除 ${modelName} 时没有给出任何条件。`
          + '要清空整张表请显式写 whereIn 全量主键，不要依赖一次空条件的删除。',
        )
      }
      // 脏参数先拒（见 {@link rejectUndefined}），拼语句之前。
      rejectUndefined(`where(${entries.map(([property]) => property).join(', ')})`, match)
      const { descriptor, table, columnOf } = target()
      for (const [property] of entries) columnOf(property)
      const model = dmlModelIfSupported(descriptor)
      if (model === undefined) {
        const style = deps.placeholder()
        const clause = entries
          .map(([property], index) => `${columnOf(property)} = ${placeholderOf(style, index + 1)}`)
          .join(' and ')
        const result = await deps.run({
          sql: `delete from ${table} where ${clause}`,
          params: entries.map(([, value]) => value),
        })
        return result.rowCount
      }
      const client = dmlOf(deps.client())
      const result = await client.execute(async () => await client.createDelete(model, (t) => (
        dsl.and(...entries.map(([property, value]) => eqOf(t, property, value)))
      )).execute())
      return result.affectedRowCount
    },

    async whereIn(property, values, match) {
      if (values.length === 0) return 0
      // `values` 里混进 `undefined` 是同一类事故：两种方言都会把它变成 `in (NULL)`，
      // 恒不成立 → 静默删 0 行。`match` 的那一格见 {@link rejectUndefined} 的表格。
      const dirtyValues = values.filter((value) => value === undefined).length
      if (dirtyValues > 0) {
        throw new Error(
          `tgm-ext: 删除 ${modelName} 时 whereIn("${property}") 的取值里有 ${dirtyValues} 个 undefined。`
          + '两种方言都会把它们绑成 NULL（IN 恒不成立 → 静默删 0 行，连异常都没有）。'
          + '取值列表请先过滤掉 undefined，或改用 null 表达「等于 NULL」。',
        )
      }
      rejectUndefined(`whereIn("${property}") 的 match`, match ?? {})
      const { descriptor, table, columnOf } = target()
      columnOf(property)
      const entries = Object.entries(match ?? {})
      for (const [key] of entries) columnOf(key)
      const model = dmlModelIfSupported(descriptor)
      if (model === undefined) {
        const style = deps.placeholder()
        const column = columnOf(property)
        const slots = values.map((_, index) => placeholderOf(style, index + 1)).join(', ')
        const equalities = entries
          .map(([key], index) => ` and ${columnOf(key)} = ${placeholderOf(style, values.length + index + 1)}`)
          .join('')
        const result = await deps.run({
          sql: `delete from ${table} where ${column} in (${slots})${equalities}`,
          params: [...values, ...entries.map(([, value]) => value)],
        })
        return result.rowCount
      }
      const client = dmlOf(deps.client())
      const result = await client.execute(async () => await client.createDelete(model, (t) => (
        dsl.and(
          inOf(t, property, values),
          ...entries.map(([key, value]) => eqOf(t, key, value)),
        )
      )).execute())
      return result.affectedRowCount
    },
  }
}
