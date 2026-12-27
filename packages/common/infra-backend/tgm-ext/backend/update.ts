import type { Predicate, SqlClient } from '@ts-grm/core'
import { placeholderOf, type DbStrategy, type PlaceholderStyle } from './contract.ts'
import { dmlModelIfSupported, dmlOf, eqOf, inOf, type DynamicTable } from './dml.ts'
import { descriptorOfModelNamed } from './model.ts'
import { projectionOfDescriptor } from './projection.ts'

/**
 * 按**描述符**条件更新的端口。
 *
 * ## 为什么 `writes().update()` 不够用
 *
 * `WriteExecutor.update(model, id, values)` 的条件恒为 `主键 = ?`（见 `write.ts`：
 * 主键**不从 `values` 里取**，避免「顺手改 id」）。而真实写里有两类条件它不是主键：
 *
 * | 调用点 | 语句 |
 * | --- | --- |
 * | 管理员口令门禁（`system-auth`） | `update system_users set password = ?, update_time = ? where username = 'admin' and password in (公开摘要…)` |
 * | 部门树重排（`system-user` 的 `reorderSiblings`） | 一层兄弟逐条 `update system_dept set sort = ? where id = ?` |
 *
 * 第一条是**乐观锁**：`where username = 'admin' and password in (…)` 命中 0 行时
 * 调用方要知道「读到的还是公开种子，但写之前已经被别人改过」。换成「按 id 直接写」
 * 会静默覆盖另一个实例刚设好的密码 —— `system-auth/tests/bootstrap-password.test.ts`
 * 有一条用例专门钉这个竞争窗口。
 *
 * 那为什么不给 `WriteExecutor.update()` 加一个 `where`？因为它的第一参是 `model`，
 * 而**复合主键表建不出模型**（见 `model.ts` 文件头）。条件更新同样要用在边表上
 * （「把某用户的中间表行按条件改掉」这类），所以这条端口与 `delete.ts` /
 * `insert.ts` / `select.ts` 一样**只读描述符**，129 张表全覆盖。
 *
 * ## 形状：条件可叠加，`set` 是终点
 *
 * ```ts
 * await db.updates('SystemUser')
 *   .where({ username: 'admin' })
 *   .whereIn('password', [...PUBLIC_ADMIN_PASSWORD_HASHES])
 *   .set({ password: encoded, updateTime: nowText() })
 * ```
 *
 * 条件之间恒为 **AND**，写的是**模型属性名**（驼峰）—— 列名由描述符 + 命名策略给，
 * 功能包里一个字面量列名都不出现。`where` / `whereIn` 各自返回**新的**端口而不是
 * 一次调用带完，是因为乐观锁那一句要「等值 + IN」两种条件；把它们塞进一个
 * `Record<string, unknown>` 就得为「值是数组还是等值」发明一个标记类型，
 * 那时 `{ password: ['a','b'] }` 是 IN 还是「等于一个数组」只能靠猜。
 *
 * ## 四条显式拒绝（都在发语句之前）
 *
 * | 输入 | 处置 | 为什么 |
 * | --- | --- | --- |
 * | 没有任何条件就 `set()` | 抛错 | 拼出来是没有 WHERE 的 update = 改整张表 |
 * | 空 `set({})` | 抛错 | 拼出来是 `update t set  where …`（语法错）。这条端口不照抄 `writes().update()` 的「空 SET 回 0 行」：那边的 patch 常直接来自请求体（PATCH 空体合法），这里的调用点都是显式列清单 |
 * | 描述符没声明的属性 | 抛错 | 拼错的属性在 PG 上是 `42703`、在 sql.js 上是语法错，两种方言给两种结局，排查成本远高于一次声明期报错 |
 * | `where({})` | 抛错 | 与 `delete.ts` / `select.ts` 同一口径：空条件不是「无条件」，是调用点忘了填 |
 *
 * ## 0.0.15 DML
 *
 * `set()` 走 `createUpdate(model, …).set(…).where(…).execute()`；`returning()` 仍走
 * 参数化 SQL——上游 `returning()` 不做 `bigint` 的 `cast(… as text)`，SQLite 会在
 * JS 数值阶段先丢 19 位精度。运行期描述符带 `__tenant` 等非法属性名时，`set()` 也
 * 回退到参数化 SQL。
 *
 * ## 空列表是「什么都不更新」
 *
 * `whereIn('id', [])` 之后 `set(...)` 回 0、**不发语句**。与 `DeletePort.whereIn()` /
 * `SelectPort.whereIn()` 对空数组同一口径：`in ()` 是语法错，而「这批 id 是空集合」
 * 的真意就是一行都不命中。注意它与上表那四条不同：那四条是**调用点写错了**，
 * 空集合是正常的运行期输入（`distinct()` 之后为空）。
 */

/** 一次更新语句的执行面：由 `Db` 或 `DbSession` 提供，SQL 构造只有一份。 */
export interface UpdateDeps {
  run(statement: {
    readonly sql: string
    readonly params?: readonly unknown[]
  }): Promise<{ readonly rowCount: number; readonly rows?: readonly Record<string, unknown>[] }>
  strategy(): DbStrategy
  placeholder(): PlaceholderStyle
  /** 执行 DML 的客户端；池与事务会话各自提供同一条连接上的实例。 */
  client(): SqlClient
}

/** 一条已累积的条件。 */
type UpdateCondition =
  | { readonly kind: 'equals'; readonly property: string; readonly value: unknown }
  | { readonly kind: 'in'; readonly property: string; readonly values: readonly unknown[] }

/** 条件更新端口。语句形状见文件头的两张表。 */
export interface UpdatePort {
  /** 追加等值条件（与已有条件取 AND）。返回**新端口**，原端口不变。 */
  where(match: Readonly<Record<string, unknown>>): UpdatePort
  /** 追加 `属性 in (…)`。空数组让 `set()` 回 0 且不发语句。 */
  whereIn(property: string, values: readonly unknown[]): UpdatePort
  /** 执行：`values` 的键是**模型属性名**。返回受影响行数。 */
  set(values: Readonly<Record<string, unknown>>): Promise<number>
  /**
   * 同一次 `set()`，但**读回**受影响的行（`properties` 写模型属性名）。
   *
   * 命中 0 行时回空数组 —— 调用方要区分「改到了但读不回」与「一行都没命中」，
   * 而 `update … returning` 一条语句就给出答案：没有行就是没命中。
   *
   * 为什么不是「先 `set()` 再按条件查一次」：那是两段式，中间别的会话可以改掉这些行，
   * 于是响应体里是「别人改完之后的样子」而不是这次改的结果。而运行期 CRUD 的
   * `update` 响应体正是这一批行。
   *
   * `bigint` 列自动 `cast(… as text)`（与读端口同一份 `projection.ts`）；
   * 两种方言都支持 `update … returning`（实测 sql.js 1.17 / SQLite 3.54.1 与
   * PostgreSQL 15.19，见 `tests/update.test.ts`）。
   */
  returning(
    values: Readonly<Record<string, unknown>>,
    properties: readonly string[],
  ): Promise<readonly Record<string, unknown>[]>
}

/**
 * 造一个条件更新端口。`modelName` 用 `db.modelNamed()` 的口径（模型名，不是表名）。
 *
 * 描述符在**构造期**就校验（与 `createSelectPort` 同一处置）：模型名拼错时报的是
 * 「没有对应的描述符」，而不是等第一次 `set()` 才在驱动栈里冒出来。
 */
export function createUpdatePort(
  deps: UpdateDeps,
  modelName: string,
  inherited: readonly UpdateCondition[] = [],
): UpdatePort {
  const descriptor = descriptorOfModelNamed(modelName)
  if (descriptor === undefined) {
    throw new Error(
      `tgm-ext: 模型 "${modelName}" 没有对应的描述符，无法按属性名更新。`
      + '请用 modelOfDescriptor()/splitModelsOfDescriptors()/buildModelsFromSpecs() 建模型（它们会登记描述符）。',
    )
  }
  const quote = (name: string): string => deps.strategy().keywordStrategy.quoteIdentifier(name)
  const table = quote(descriptor.tableName)

  const columnOf = (property: string): string => {
    const column = descriptor.columns[property]
    if (column === undefined) {
      throw new Error(
        `tgm-ext: 模型 ${modelName} 没有属性 "${property}"，无法构造更新语句。`
        + '属性名写的是模型属性（驼峰），不是列名 —— 拼错的症状是 SQL 里出现不存在的列。',
      )
    }
    return quote(column.name)
  }

  /**
   * 已累积条件里出现空 IN：整条语句不可能命中任何行。
   *
   * 在**构造期**算一次而不是在 `set()` 里扫，是因为端口是不可变的 ——
   * 每条 `where` / `whereIn` 造一个新端口，所以这个布尔值随端口走，不会过期。
   */
  const impossible = inherited.some(
    (condition) => condition.kind === 'in' && condition.values.length === 0,
  )

  return {
    where(match) {
      const entries = Object.entries(match)
      if (entries.length === 0) {
        throw new Error(
          `tgm-ext: 更新 ${modelName} 时 where() 没有给出任何条件。`
          + '无条件改全表不在本端口的意图里 —— 请显式列出条件（哪怕只有一个主键）。',
        )
      }
      return createUpdatePort(deps, modelName, [
        ...inherited,
        ...entries.map(([property, value]): UpdateCondition => ({ kind: 'equals', property, value })),
      ])
    },

    whereIn(property, values) {
      return createUpdatePort(deps, modelName, [
        ...inherited,
        { kind: 'in', property, values: [...values] },
      ])
    },

    async set(values) {
      const entries = entriesOf(values)
      if (entries === undefined) return 0
      const model = dmlModelIfSupported(descriptor)
      if (model === undefined) {
        const statement = statementOf(values, '')
        if (statement === undefined) return 0
        const result = await deps.run(statement)
        return result.rowCount
      }
      const client = dmlOf(deps.client())
      const result = await client.execute(async () => await client.createUpdate(model, (u, t) => {
        for (const [property, value] of entries) u.set(property, value)
        u.where(...inherited.map((condition) => predicateOf(t, condition)))
      }).execute())
      return result.affectedRowCount
    },

    async returning(values, properties) {
      /**
       * 投影在**发语句之前**算出：属性名拼错时必须在这里抛，而不是等库回
       * `column … does not exist`（那时堆栈在驱动里，看不出是谁拼错了）。
       */
      const projection = projectionOfDescriptor(descriptor, properties, quote)
      const statement = statementOf(values, ` returning ${projection}`)
      if (statement === undefined) return []
      const result = await deps.run(statement)
      return result.rows ?? []
    },
  }

  /**
   * 拼一条 `update … set … where …`。四种「不发语句」的情形在这里统一处置
   * （`set()` 与 `returning()` 共用，两处各写一份必然有一处漏掉某个早退）。
   *
   * 回 `undefined` 表示**这次什么都不用做**：`set()` 回 0 行、`returning()` 回空数组。
   */
  function entriesOf(
    values: Readonly<Record<string, unknown>>,
  ): readonly (readonly [string, unknown])[] | undefined {
    const entries = Object.entries(values)
    if (entries.length === 0) {
      throw new Error(
        `tgm-ext: 更新 ${modelName} 时 set() 没有给出任何列。`
        + '要表达「什么都不改」请不要调用这条端口，不要依赖一次空 SET。',
      )
    }
    if (inherited.length === 0) {
      throw new Error(
        `tgm-ext: 更新 ${modelName} 时没有给出任何条件（缺 where / whereIn）。`
        + '拼出来会是没有 WHERE 的 update，那会改掉整张表。',
      )
    }
    // 已累积条件里出现空 IN：整条语句不可能命中任何行，连语句都不必发。
    if (impossible) return undefined

    for (const [property] of entries) columnOf(property)
    for (const condition of inherited) columnOf(condition.property)
    return entries
  }

  function predicateOf(table: DynamicTable, condition: UpdateCondition): Predicate {
    return condition.kind === 'equals'
      ? eqOf(table, condition.property, condition.value)
      : inOf(table, condition.property, condition.values)
  }

  function statementOf(
    values: Readonly<Record<string, unknown>>,
    suffix: string,
  ): { readonly sql: string; readonly params: readonly unknown[] } | undefined {
    const entries = entriesOf(values)
    if (entries === undefined) return undefined

    const style = deps.placeholder()
    // 参数下标用 `params.length` 递增，两种占位符风格共用一份计数：
    // `$N` 需要真实序号，`?` 忽略序号 —— 分开算会让其中一边错位。
    const params: unknown[] = []
    const assignments = entries.map(([property, value]) => {
      params.push(value)
      return `${columnOf(property)} = ${placeholderOf(style, params.length)}`
    })
    const clause = inherited.map((condition) => {
      if (condition.kind === 'equals') {
        params.push(condition.value)
        return `${columnOf(condition.property)} = ${placeholderOf(style, params.length)}`
      }
      const slots = condition.values.map((value) => {
        params.push(value)
        return placeholderOf(style, params.length)
      })
      return `${columnOf(condition.property)} in (${slots.join(', ')})`
    })
    return {
      sql: `update ${table} set ${assignments.join(', ')} where ${clause.join(' and ')}${suffix}`,
      params,
    }
  }
}
