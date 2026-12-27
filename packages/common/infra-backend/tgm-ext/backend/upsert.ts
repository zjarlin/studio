import type { SqlClient } from '@ts-grm/core'
import { placeholderOf, type DbStrategy, type PlaceholderStyle } from './contract.ts'
import { dmlOf, requiresRowByRowOnPostgres, upsertModelIfSupported } from './dml.ts'
import { descriptorOfModelNamed, type ModelDescriptor } from './model.ts'

/**
 * 按**描述符**的插入-或-覆盖端口（`insert … on conflict (…代表唯一键) do update`）。
 *
 * ## 为什么 `inserts().values()` 不够用
 *
 * `inserts()` 只会 `insert`：主键冲突时由库报错。而复合主键表上的真实写法是
 * 「整行覆盖」——`system_user_preference`（`user_id + application`）的设置中心保存
 * 就是「有就覆盖、没有就插一行」，上一版是
 * `repo.upsert([…], ['userId','application'])`（见 `system-user/backend/preference-service.ts`
 * 的文件头：那里正是为了消掉 PG / sql.js 两套 `EXCLUDED` 分支才换成 upsert 的）。
 *
 * ## 为什么不用 `saveModelOnSession()`
 *
 * 它走 ts-grm 的模型元数据，而 `model()` 只收**一个** `idKey` —— 复合主键表根本
 * 建不出普通模型（见 `model.ts` 文件头）。这条端口只读描述符，所以 129 张表全覆盖。
 * 0.0.15 下模型可建的描述符走 `createInsert(...).onConflict(...).doUpdate/doNothing`；
 * 冲突列会被显式声明成该次 upsert 专用模型的唯一约束。带 `__tenant` 等非法属性名的
 * 运行期描述符继续回退到参数化 SQL。
 *
 * ## `excluded` 的写法：两种方言都收小写，**别名不加引号**
 *
 * 实测（2026-11-24，sql.js 1.16 + PostgreSQL 15.19）。sql.js 上四种写法都成立，
 * PG 上小写与大写两种都成立：
 *
 * ```
 * sql.js:  set v = excluded.v              → OK
 *          set v = EXCLUDED.v              → OK
 *          set "value" = excluded."value"  → OK
 *          set "value" = "EXCLUDED"."value"→ OK   ← 侥幸：它把 "EXCLUDED" 当表别名解析
 * PG:      set value = excluded.value      → OK
 *          set value = EXCLUDED.value      → OK
 * ```
 *
 * 所以这里不按方言分支，统一产出一种形状：**别名裸写小写、列名由命名策略引用**
 * （`excluded."value"`）。最后那一行虽然能过，但不是能依赖的行为，端口不产出它。
 *
 * ## 冲突列必须显式给
 *
 * 端口**不**从描述符推断「哪几个列是主键」然后自己拼 `on conflict (a, b)`：
 * 「这次按哪几个列判定冲突」是**调用方的语义**（一次 `role_menu_mapping` 的写入
 * 可能按 `(role_id, menu_id)` 判，也可能还有别的唯一键）。推断错了不会报错，
 * 只会静默插出重复行 —— 那比一次缺参数的显式错误难查得多。
 */

/** 一次 upsert 语句的执行面：由 `Db` 或 `DbSession` 提供，SQL 构造只有一份。 */
export interface UpsertDeps {
  run(statement: {
    readonly sql: string
    readonly params?: readonly unknown[]
  }): Promise<{ readonly rowCount: number }>
  strategy(): DbStrategy
  placeholder(): PlaceholderStyle
  /** 执行 DML 的客户端；池与事务会话各自提供同一条连接上的实例。 */
  client(): SqlClient
}

/** 插入-或-覆盖端口。 */
export interface UpsertPort {
  /**
   * 写一行或多行。`rows` 的键是**模型属性名**（驼峰），`conflictOn` 也是属性名。
   *
   * 语义与 `repo.upsert(rows, conflictPaths)` 相同：冲突时把**提交过的列**整体覆盖，
   * 但**不改** `conflictOn` 里的列自身（改它等于「把这行换成另一行」，不是覆盖）。
   * 未出现的属性一律不进列集合（让库侧默认值生效）。空数组回 0、不发语句。
   *
   * 全部列都是冲突列时（纯边表）生成 `do nothing` —— 「已存在则不动」。
   */
  values(
    rows: Readonly<Record<string, unknown>> | readonly Readonly<Record<string, unknown>>[],
    conflictOn: readonly string[],
    overwrite?: readonly string[],
  ): Promise<number>
}

/**
 * {@link UpsertPort.values} 的第三个参数。
 *
 * 省略时「提交过的非冲突列全部覆盖」（`repo.upsert()` 的语义）。给了就**只**覆盖
 * 名单里的列 —— 这一位是 `system_menu` 目录同步需要的：那里 `create_time` 必须
 * 留在原值（它是「这条菜单什么时候被创建」的审计事实），而 `update_time` 要刷新。
 * 两者都出现在 `values()` 里（新行需要它们），所以只能靠一份覆盖白名单区分。
 *
 * ## 为什么名字（属性名）而不是列名
 *
 * 与 `values()` 的键同源：调用点写 `'updateTime'`，落库的 `update_time` 由描述符给。
 * TypeORM 的 `orUpdate()` 在这一位上收**列名**（`replacePropertyNames` 不翻译它，
 * 传属性名会得到 `SET "updateTime" = EXCLUDED."updateTime"` → PG 42703，实测
 * okm252 / typeorm 0.3.31）。那条坑在端口这一层被吸收掉，功能包不再分两种命名。
 *
 * ## 名单里的列必须在 `values()` 里出现
 *
 * 否则 `do update set` 会引用一个 EXCLUDED 里不存在的列 —— 两种方言都是语法错，
 * 但报错点在驱动栈里。这里提前抛，并点名是哪一个。
 */

/** 造一个 upsert 端口。`modelName` 用 `db.modelNamed()` 的口径（模型名，不是表名）。 */
export function createUpsertPort(deps: UpsertDeps, modelName: string): UpsertPort {
  const quote = (name: string): string => deps.strategy().keywordStrategy.quoteIdentifier(name)

  const target = (): {
    readonly descriptor: ModelDescriptor
    readonly table: string
    readonly columnOf: (property: string) => string
  } => {
    const descriptor = descriptorOfModelNamed(modelName)
    if (descriptor === undefined) {
      throw new Error(
        `tgm-ext: 模型 "${modelName}" 没有对应的描述符，无法按属性名做 upsert。`
        + '请用 modelOfDescriptor()/splitModelsOfDescriptors()/buildModelsFromSpecs() 建模型（它们会登记描述符）。',
      )
    }
    return {
      descriptor,
      table: quote(descriptor.tableName),
      columnOf(property: string): string {
        const column = descriptor.columns[property]
        if (column === undefined) {
          throw new Error(
            `tgm-ext: 模型 ${modelName} 没有属性 "${property}"，无法构造 upsert 语句。`
            + '属性名写的是模型属性（驼峰），不是列名 —— 拼错的症状是 SQL 里出现不存在的列。',
          )
        }
        return quote(column.name)
      },
    }
  }

  return {
    async values(rows, conflictOn, overwrite) {
      const list: readonly Readonly<Record<string, unknown>>[]
        = Array.isArray(rows) ? rows : [rows as Readonly<Record<string, unknown>>]
      if (list.length === 0) return 0
      if (conflictOn.length === 0) {
        throw new Error(
          `tgm-ext: upsert ${modelName} 时没有给出冲突列。`
          + '缺 `on conflict (…)` 的 upsert 在两种方言上都是语法错；'
          + '而「按哪个唯一键判定冲突」是调用方的语义，本端口不替你从主键推断。',
        )
      }
      const first = list[0]
      if (first === undefined) return 0
      const properties = Object.keys(first)
      if (properties.length === 0) {
        throw new Error(
          `tgm-ext: upsert ${modelName} 时没有给出任何列。`
          + '要写「全默认值」的一行请显式给主键，不要依赖一次空列的写入。',
        )
      }
      /**
       * 冲突列必须出现在**每一行**的列集合里。
       *
       * 判定的是库里的行，而一行若没给冲突列，它插进去的是默认值 / NULL ——
       * 冲突判定与调用方的意图不符，且不会报错（插出一条本不该存在的行）。
       */
      const missingConflict = conflictOn.filter((property) => !properties.includes(property))
      if (missingConflict.length > 0) {
        throw new Error(
          `tgm-ext: upsert ${modelName} 的冲突列 ${missingConflict.join(', ')} 没有出现在值里。`
          + '判定冲突的列必须与要写的列一起给出 —— 否则这一行写进去的是默认值，冲突不会命中它。',
        )
      }
      for (const [index, row] of list.entries()) {
        const keys = Object.keys(row)
        const missing = properties.filter((property) => !Object.hasOwn(row, property))
        const extra = keys.filter((key) => !properties.includes(key))
        if (missing.length > 0 || extra.length > 0) {
          throw new Error(
            `tgm-ext: upsert ${modelName} 的第 ${index + 1} 行列集合与第 1 行不一致`
            + `（缺 ${missing.join(', ') || '无'}；多 ${extra.join(', ') || '无'}）。`
            + '多行写入要求每一行给出同一批属性 —— 缺键补 NULL 会在 NOT NULL 列上变成驱动层报错，'
            + '在可空列上变成静默写错。',
          )
        }
      }
      const { descriptor, table, columnOf } = target()
      for (const property of properties) columnOf(property)
      /**
       * 覆盖白名单：省略时是「提交过的非冲突列」，给了就按名单过滤。
       *
       * 名单里出现冲突列是**显式拒绝**：写它等于「把这行换成另一行」。名单里出现
       * `values()` 没给的列也拒绝 —— `do update set` 会引用 EXCLUDED 里不存在的列。
       */
      let updatable: string[]
      if (overwrite === undefined) {
        updatable = properties.filter((property) => !conflictOn.includes(property))
      } else {
        const conflictInOverwrite = overwrite.filter((property) => conflictOn.includes(property))
        if (conflictInOverwrite.length > 0) {
          throw new Error(
            `tgm-ext: upsert ${modelName} 的覆盖名单里出现了冲突列 ${conflictInOverwrite.join(', ')}。`
            + '改写判定冲突的列等于「把这行换成另一行」，不是覆盖。',
          )
        }
        const absent = overwrite.filter((property) => !properties.includes(property))
        if (absent.length > 0) {
          throw new Error(
            `tgm-ext: upsert ${modelName} 的覆盖名单里有 ${absent.join(', ')}，但它们在值里没有出现。`
            + 'do update set 引用 EXCLUDED 里不存在的列在两种方言上都是语法错。',
          )
        }
        updatable = [...overwrite]
      }
      for (const property of conflictOn) columnOf(property)
      for (const property of updatable) columnOf(property)

      const model = upsertModelIfSupported(descriptor, conflictOn)
      if (model === undefined) {
        const style = deps.placeholder()
        const params: unknown[] = []
        const columns = properties.map((property) => columnOf(property)).join(', ')
        const tuples = list.map((row) => {
          const slots = properties.map((property) => {
            params.push(row[property])
            return placeholderOf(style, params.length)
          })
          return `(${slots.join(', ')})`
        })
        const conflict = conflictOn.map(columnOf).join(', ')
        const assignments = updatable.length === 0
          ? 'do nothing'
          : `do update set ${updatable
            .map((property) => `${columnOf(property)} = excluded.${columnOf(property)}`)
            .join(', ')}`
        const result = await deps.run({
          sql: `insert into ${table} (${columns}) values ${tuples.join(', ')}`
            + ` on conflict (${conflict}) ${assignments}`,
          params,
        })
        return result.rowCount
      }
      const client = dmlOf(deps.client())
      const applyConflict = (inserted: ReturnType<typeof client.createInsert>) => {
        const conflict = inserted.onConflict(...conflictOn)
        return updatable.length === 0
          // 全部列都是冲突列（纯边表）：`do nothing` 才是「已存在则不动」。
          ? conflict.doNothing()
          : conflict.doUpdate((ctx) => {
            for (const property of updatable) ctx.update(property, ctx.new[property])
          })
      }
      const result = await client.execute(async () => {
        if (list.length > 1 && requiresRowByRowOnPostgres(descriptor, properties, deps.placeholder())) {
          let affected = 0
          for (const row of list) {
            const inserted = client.createInsert(model, ...properties)
              .row(...properties.map((property) => row[property]))
            const result = await applyConflict(inserted).execute()
            affected += result.affectedRowCount
          }
          return { affectedRowCount: affected }
        }
        const inserted = client.createInsert(model, ...properties)
          .rows(...list.map((row) => properties.map((property) => row[property])))
        return await applyConflict(inserted).execute()
      })
      return result.affectedRowCount
    },
  }
}
