import type { SqlClient } from '@ts-grm/core'
import { placeholderOf, type DbStrategy, type PlaceholderStyle } from './contract.ts'
import { dmlModelIfSupported, dmlOf, requiresRowByRowOnPostgres } from './dml.ts'
import { descriptorOfModelNamed, type ModelDescriptor } from './model.ts'
import { projectionOfDescriptor } from './projection.ts'

/**
 * 按**描述符**插入的端口。
 *
 * ## 为什么保留描述符端口
 *
 * 与 `delete.ts` 同一条理由：`WriteExecutor.insert(model, values)` 走 ts-grm 的模型
 * 元数据，而 `model()` 只收**一个** `idKey` —— 本仓 5 张复合主键表
 * （`role_menu_mapping` / `system_user_role` / `system_user_dept` /
 * `system_user_post` / `system_user_preference`）因此建不出模型
 * （`modelOfDescriptor()` 显式拒绝，见 `model.ts` 文件头）。
 *
 * 而这 5 张表的**插入**是真实需求：一次 `PUT /system/tenant/update` 里的
 * `contactUser.roles:[{id:2},{id:9}]` 就要往 `system_user_role` 插两行。手工拼
 * `insert into system_user_role (user_id, role_id) values (?, ?)` 能用，但那就把表名
 * 与列名写进了功能包 —— 而本仓刚把「表名 / 列名只有装配层知道」这条建立起来。
 *
 * 所以这条端口与 `delete.ts` 对称：**从描述符取表名与列名**，属性名（`roleId`）
 * 由调用方写，落库的 `role_id` 由命名策略给。写侧本身已经交给 0.0.15 DML
 * （`createInsert` + `dmlModelOfDescriptor`），端口保留的是「按描述符名寻址」和
 * 「复合主键 / 所有列都由库默认」这两类上游 `writes()` 覆盖不了的边界。
 *
 * ## 为什么 `returning()` 仍走裸 SQL
 *
 * 上游 `createInsert(...).returning('id')` 在 SQLite 上直接取整数列，19 位编号会在
 * JS `number` 阶段先舍入，再转字符串也救不回来；本包的投影由描述符负责
 * `cast(... as text)`。`returningDefaults()` 也不能用 `createInsert` 表达零列插入。
 * 因此只有 `values()` 走 DML，两条回读入口继续走参数化 SQL。
 *
 * ## 为什么没有 `UPSERT` / `UPDATE`
 *
 * 两种都不需要：复合主键表的行只有「有」与「没有」两态（边表没有业务列），
 * 主键表的写全部走 `tgm-ext` 的 `saveModelOnSession()`（那里有完整的
 * `UPSERT` 语义）。在这里再放一个半套的 `on conflict` 只会让人以为它能替代
 * `save`，而上游 `save` 落地后这一层应当缩到最小。
 *
 * ## 多行优先是一条语句，不是循环
 *
 * `values([row, row])` 拼 `insert into t (a, b) values (?, ?), (?, ?)`。边表的
 * 插入天然成批（`roles:[…]`），逐行发在 PostgreSQL 上是 N 次往返。
 *
 * PostgreSQL 的多行 DML 走 `unnest($1::type[])`，而描述符的 `varchar` 可能实际是
 * `jsonb`、`numeric` 又没有精度位；这类描述符会退回逐行 DML（同一事务内），由
 * PostgreSQL 按目标列推导参数类型。纯数值/布尔的边表仍走单条批量语句。
 *
 * **列集合的判据是「第一次出现序」的交集必须是全量**：多行时每一行必须给出
 * 同一批键。少一个键不补 `NULL`、不改写 `default`，直接抛错 —— 边表没有默认值，
 * 而「静默补 NULL」在 NOT NULL 列上是驱动层报错、在可空列上是**静默写错**。
 */

/**
 * 一次插入语句的执行面：由 `Db` 或 `DbSession` 提供，SQL 构造只有一份。
 *
 * `rows` 是**可选**的：只有 {@link InsertPort.returning} 会读它，`values()` 不看。
 * 驱动原语（`DbConnection.query` / `DbSession.query`）本来就回 `rows`，所以两个
 * 实现方都不必改动；标成可选只是为了让「只回 `rowCount` 的夹具」继续可用。
 */
export interface InsertDeps {
  run(statement: {
    readonly sql: string
    readonly params?: readonly unknown[]
  }): Promise<{ readonly rowCount: number; readonly rows?: readonly Record<string, unknown>[] }>
  strategy(): DbStrategy
  placeholder(): PlaceholderStyle
  /** 执行 DML 的客户端；池与事务会话各自提供同一条连接上的实例。 */
  client(): SqlClient
}

/** 插入端口。语句形状见文件头。 */
export interface InsertPort {
  /**
   * 插一行或多行。键是**模型属性名**（驼峰），不是列名。
   *
   * 未出现的属性一律不进列集合（让库侧默认值生效）。空数组回 0、不发语句
   * （与 `DeletePort.whereIn()` 对空数组的处置同一口径：语义是「没有要做的事」）。
   */
  values(
    rows: Readonly<Record<string, unknown>> | readonly Readonly<Record<string, unknown>>[],
  ): Promise<number>

  /**
   * 插一行并**读回**提交过的列（可选再读回库侧生成的列）。
   *
   * ## 为什么需要它，而不是「先插、再按主键查一次」
   *
   * 「先写、再按主键回读」是两段式：中间那一刻别的会话可以改掉这一行，于是
   * 响应里的行**不是**这次写进去的那一行。运行期 CRUD 的写接口回的就是这一行
   * （`create` / `update` 的响应体），所以它必须是「这次写的结果」而不是
   * 「这行现在的样子」—— 否则两个并发写入者的响应会互相串。
   *
   * 一次 `insert … returning` 在两种方言上都成立，而且 sql.js 上也**真的**回行
   * （实测 sql.js 1.17 / SQLite 3.54.1：`insert … returning cast("id" as text) as "id"`
   * 回 `[{"id":"3"}]`；早期缺少这一条是因为 TypeORM 的 `returning()` 按驱动类型
   * 拦掉了 sql.js，不是 SQLite 不支持）。
   *
   * ## 为什么主键由库生成时也能用
   *
   * `returning` 里出现主键即可：`returning cast("id" as text) as "id"` 在
   * PostgreSQL 上回**序列刚生成的值**、在 sql.js 上回**刚插入的 rowid**，两者都是
   * 「这一次」的值。而迁移前那两条分支（`.returning()` 与
   * `select last_insert_rowid()`）正是「取回生成主键两个方言没有共同手法」的产物
   * —— 现在有了。生成的值必须 `cast(… as text)`：19 位编号过一遍 JS `number` 就丢精度
   * （见 `text.ts`）。
   *
   * `properties` 写**模型属性名**；`bigint` 列自动 `cast(… as text)`，与读端口的
   * 投影同一份实现（`projection.ts`）。
   */
  returning(
    row: Readonly<Record<string, unknown>>,
    properties: readonly string[],
  ): Promise<Record<string, unknown> | undefined>

  /**
   * 插一行「**一列都不给**」，让库侧把每个默认值都填上，再把结果读回。
   *
   * ## 为什么它不能并进 {@link returning}
   *
   * `returning({}, …)` 是**调用方的 bug**：那条方法收的是一份「我要写进去的值」，
   * 空的那份既没有列也没有值，说明拼装逻辑漏了。端口在这里必须响亮失败，
   * 否则真正的缺陷（某个分支算出了空 patch）会静默变成一次「全默认值插入」。
   *
   * 而本条方法的**语义**恰恰就是「一列都不给」：`insert into t default values`。
   * 两个意图长得一样、含义相反，所以只能是两个方法名。
   *
   * ## 谁需要它
   *
   * 运行期 CRUD 的 `POST /runtime-crud/{code}/create` 收到 `{}`：登记里所有列都是
   * 库侧默认值或可空时，**这一次插入是合法的**，该由库来判约束。实测
   * （`wt_user_probe`，PG 15.19 + sql.js 1.17）：
   *
   * | 表 | `insert into t default values` |
   * | --- | --- |
   * | `iot_simulator`（`id BIGINT NOT NULL` 无默认） | `23502` → 运行期 CRUD 判 409 |
   * | 全默认值的表 | 成功，回一行 |
   *
   * 迁移前这一步是端口里的 `throw`，于是「客户端提交了空表单」被报成 **500**，
   * 而 JVM 在同一个请求上回 **409**（数据库的 `23502` 经它自己的错误翻译）。
   * 调用方（浏览器）无法从 500 得到任何可行动的结论，409 才是「你的数据不完整」。
   *
   * ## 两种方言都支持这一句
   *
   * PostgreSQL：`insert into t default values returning …`（标准语法）。
   * SQLite（sql.js 1.17 / SQLite 3.54.1）：同上（实测回 `[{"id":"1","name":"x"}]`）。
   * 所以这里没有方言分支 —— 与 {@link returning} 的「一条语句覆盖两种方言」同一条判据。
   */
  returningDefaults(
    properties: readonly string[],
  ): Promise<Record<string, unknown> | undefined>
}

/** 造一个插入端口。`modelName` 用 `db.modelNamed()` 的口径（模型名，不是表名）。 */
export function createInsertPort(deps: InsertDeps, modelName: string): InsertPort {
  const quote = (name: string): string => deps.strategy().keywordStrategy.quoteIdentifier(name)

  const target = (): {
    readonly descriptor: ModelDescriptor
    readonly table: string
    readonly columnOf: (property: string) => string
  } => {
    const descriptor = descriptorOfModelNamed(modelName)
    if (descriptor === undefined) {
      throw new Error(
        `tgm-ext: 模型 "${modelName}" 没有对应的描述符，无法按属性名插入。`
        + '请用 modelOfDescriptor()/splitModelsOfDescriptors()/buildModelsFromSpecs() 建模型（它们会登记描述符）。',
      )
    }
    return {
      descriptor,
      table: quote(descriptor.tableName),
      columnOf(property) {
        const column = descriptor.columns[property]
        if (column === undefined) {
          throw new Error(
            `tgm-ext: 模型 ${modelName} 没有属性 "${property}"，无法构造插入语句。`
            + '属性名写的是模型属性（驼峰），不是列名 —— 拼错的症状是 SQL 里出现不存在的列。',
          )
        }
        return quote(column.name)
      },
    }
  }

  return {
    async values(rows) {
      const list: readonly Readonly<Record<string, unknown>>[]
        = Array.isArray(rows) ? rows : [rows as Readonly<Record<string, unknown>>]
      if (list.length === 0) return 0
      const first = list[0]
      if (first === undefined) return 0
      const properties = Object.keys(first)
      if (properties.length === 0) {
        throw new Error(
          `tgm-ext: 插入 ${modelName} 时没有给出任何列。`
          + '要写「全默认值」的一行请显式给主键，不要依赖一次空列的插入。',
        )
      }
      for (const [index, row] of list.entries()) {
        const keys = Object.keys(row)
        const missing = properties.filter((property) => !Object.hasOwn(row, property))
        const extra = keys.filter((key) => !properties.includes(key))
        if (missing.length > 0 || extra.length > 0) {
          throw new Error(
            `tgm-ext: 插入 ${modelName} 的第 ${index + 1} 行列集合与第 1 行不一致`
            + `（缺 ${missing.join(', ') || '无'}；多 ${extra.join(', ') || '无'}）。`
            + '多行插入要求每一行给出同一批属性 —— 缺键补 NULL 会在 NOT NULL 列上变成驱动层报错，'
            + '在可空列上变成静默写错。',
          )
        }
      }
      const { descriptor, table, columnOf } = target()
      for (const property of properties) columnOf(property)
      const model = dmlModelIfSupported(descriptor)
      if (model === undefined) {
        const style = deps.placeholder()
        const columns = properties.map((property) => columnOf(property)).join(', ')
        const params: unknown[] = []
        const tuples = list.map((row) => {
          const slots = properties.map((property) => {
            params.push(row[property])
            return placeholderOf(style, params.length)
          })
          return `(${slots.join(', ')})`
        })
        const result = await deps.run({
          sql: `insert into ${table} (${columns}) values ${tuples.join(', ')}`,
          params,
        })
        return result.rowCount
      }
      const client = dmlOf(deps.client())
      return await client.execute(async () => {
        if (list.length > 1 && requiresRowByRowOnPostgres(descriptor, properties, deps.placeholder())) {
          let affected = 0
          for (const row of list) {
            const result = await client
              .createInsert(model, ...properties)
              .row(...properties.map((property) => row[property]))
              .execute()
            affected += result.affectedRowCount
          }
          return affected
        }
        const result = await client
          .createInsert(model, ...properties)
          .rows(...list.map((row) => properties.map((property) => row[property])))
          .execute()
        return result.affectedRowCount
      })
    },

    async returning(row, properties) {
      const descriptor = descriptorOfModelNamed(modelName)
      if (descriptor === undefined) {
        // `target()` 里有同一条文案，但它要的是 `columnOf`；这里先用一次
        // `projectionOfDescriptor` 就会抛，所以两条出口的文案必须一致。
        throw new Error(
          `tgm-ext: 模型 "${modelName}" 没有对应的描述符，无法按属性名插入。`
          + '请用 modelOfDescriptor()/splitModelsOfDescriptors()/buildModelsFromSpecs() 建模型（它们会登记描述符）。',
        )
      }
      const keys = Object.keys(row)
      if (keys.length === 0) {
        throw new Error(
          `tgm-ext: 带 returning 的插入 ${modelName} 没有给出任何列。`
          + '要写「全默认值」的一行请显式给主键，不要依赖一次空列的插入。',
        )
      }
      const { table, columnOf } = target()
      const style = deps.placeholder()
      const params: unknown[] = []
      const columns = keys.map((property) => columnOf(property)).join(', ')
      const slots = keys.map((property) => {
        params.push(row[property])
        return placeholderOf(style, params.length)
      }).join(', ')
      const quote = (name: string): string => deps.strategy().keywordStrategy.quoteIdentifier(name)
      const projection = projectionOfDescriptor(descriptor, properties, quote)
      const result = await deps.run({
        sql: `insert into ${table} (${columns}) values (${slots}) returning ${projection}`,
        params,
      })
      return result.rows?.[0]
    },

    async returningDefaults(properties) {
      const descriptor = descriptorOfModelNamed(modelName)
      if (descriptor === undefined) {
        // 与 `returning()` 同一句文案：两条出口的失败原因相同，措辞必须一致。
        throw new Error(
          `tgm-ext: 模型 "${modelName}" 没有对应的描述符，无法按属性名插入。`
          + '请用 modelOfDescriptor()/splitModelsOfDescriptors()/buildModelsFromSpecs() 建模型（它们会登记描述符）。',
        )
      }
      const { table } = target()
      const quote = (name: string): string => deps.strategy().keywordStrategy.quoteIdentifier(name)
      // 投影先算：拼错的属性在这里就抛，不会先写进库再报「读回失败」。
      const projection = projectionOfDescriptor(descriptor, properties, quote)
      // 没有 `default` 关键字的方言（MySQL 的 `insert into t () values ()`）不在本仓的
      // 交付目标里 —— PostgreSQL 与 SQLite 都认标准写法，所以不写方言分支。
      const result = await deps.run({
        sql: `insert into ${table} default values returning ${projection}`,
      })
      return result.rows?.[0]
    },
  }
}
