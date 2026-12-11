import type { AnyModel } from '@ts-grm/core'
import { namedResultOf } from '../sql-client-extension.ts'
import { placeholderOf, type DbStrategy, type OrmSession, type PlaceholderStyle } from '../contract.ts'
import { planOf, type EntityPlan, type WriteFieldPlan } from './plan.ts'

/**
 * ts-grm 的过渡 `save`：签名逐字对齐上游，语义按上游 `SaveOptions` 分派。
 *
 * ## 为什么存在这个包
 *
 * `@ts-grm/sql@0.0.13`（也实测了 `0.0.14`）的 `save()` 是
 *
 * ```js
 * async save(_input, _data, _options) { throw new Error("UnsupportedOperation") }
 * ```
 *
 * 上游只给了类型签名，实现留给后续版本。本仓不能等它：半数端点要写库。
 * 但**也不能另造一套签名**——否则上游落地时，业务代码要逐处改调用形状。
 * 所以这里的 `save(input, obj, options?)` 与上游逐字同形，
 * 返回 `{ affected: { $total } }` 也是上游的 `SaveResult` 形状。
 * 上游落地后，本包退化为「把参数转发给 `session.sql.save(...)`」一次转交。
 *
 * ## 语义（按上游文档 `mutation/save-command/save-mode` 与 `data-classification`）
 *
 * | `options.root` | 行为 |
 * | --- | --- |
 * | `UPSERT`（缺省） | 按主键查一次：存在则 UPDATE 提交过的列，不存在则 INSERT |
 * | `INSERT` | 无条件 INSERT；主键冲突由库报错 |
 * | `INSERT_IF_ABSENT` | 按主键查一次：存在则**一行都不写**，`$total = 0` |
 * | `UPDATE` | 无条件 UPDATE；主键不存在则 `$total = 0` |
 * | `NON_IDEMPOTENT_UPSERT` | 主键没给就是 INSERT，给了就是 UPSERT |
 *
 * 「提交过的列」= `obj` 上 `!== undefined` 的键。`undefined` 与 `null` 必须分开：
 * 前者是「这次不动这一列」，后者是「写 NULL」。上游文档对这件事的原话是
 * 「strict distinction between unknown data (not specifying object properties)
 * and no data (setting object properties to null)」。
 *
 * ## 为什么 UPSERT 是「查一次再写」而不是 `on conflict`
 *
 * `on conflict do update set c = excluded.c` 在**只提交部分列**时会炸：PG 与 sql.js
 * 都先校验 NOT NULL 再决定分支，所以「更新已有行的两个列」这条最常见用法会得到
 *
 * ```
 * PG:    23502  null value in column "code" violates not-null constraint
 * sql.js: SQLITE_CONSTRAINT_NOTNULL  NOT NULL constraint failed: t.code
 * ```
 *
 * 实测（`wt_grm_probe` 的 `pc` / `pd` 两张表，见 `tests/save.test.ts` 的用例名「部分列」）。
 * 而且 `INSERT ... on conflict do update set <主键> = excluded.<主键>` 这种「只想探测存在」
 * 的写法在两张表上同样先撞 NOT NULL。所以预查是唯一在两种方言上同形的路径；
 * 多一次往返换「部分列 UPSERT 可用」，对低代码的 PATCH 语义是必要的。
 *
 * ## 边界：只做标量列
 *
 * 关联（`m2o` / `o2m` / `m2m`）与嵌入属性的处理需要级联语义，本层不猜：
 * `planOf()` 对嵌入属性直接抛错，对关联字段静默跳过（它的外键列是 Input 里的
 * `ref` 隐式字段，值为 `undefined` 时本就不写）。本仓的表没有 relation 声明，
 * 关联表按普通表读写，所以这条边界不影响现有模型。
 */

/** 上游 `RootSaveMode` 的本地镜像；值逐个对齐，便于将来直接换名。 */
export type RootSaveMode = 'UPSERT' | 'INSERT' | 'INSERT_IF_ABSENT' | 'UPDATE' | 'NON_IDEMPOTENT_UPSERT'

/** 上游 `SaveOptions` 里本层**真正读取**的那一位。 */
export interface SaveOptions {
  readonly root?: RootSaveMode
  /**
   * 带视图的读回。上游用 `view` 关键字；这里同名，因为调用点会写 `{ root, view }`。
   *
   * 只接受 `dto.view(...)` 的产物；给了就多读一次并回 `data`。
   */
  readonly view?: unknown
}

/** 上游 `SaveResult` 的形状。关联计数恒为 0（本层不做关联）。 */
export interface SaveResult {
  readonly affected: { readonly $total: number }
}

/** 带视图的 `save` 结果：`data` 是回读的行。 */
export interface SaveWithViewResult extends SaveResult {
  readonly data: Record<string, unknown>
}

/** 带视图的批量结果。 */
export interface SaveManyWithViewResult extends SaveResult {
  readonly data: readonly Record<string, unknown>[]
}

/** 一次写入的执行面：由 `Db` 或 `OrmSession` 提供，`save` 不关心具体媒介。 */
export interface SaveExecutor {
  readonly strategy: DbStrategy
  readonly placeholder: PlaceholderStyle
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<{ rows: R[]; rowCount: number }>
  /** 回读一行（带 `view` 时用）。 */
  readView(view: unknown, criteria: Record<string, unknown>): Promise<Record<string, unknown> | null>
}

/** 从 `Db` / `OrmSession` 造一个执行面。 */
export function executorOfSession(
  session: OrmSession,
  strategy: DbStrategy,
  placeholder: PlaceholderStyle,
): SaveExecutor {
  return {
    strategy,
    // 占位符风格由**连接**给，不写死。
    //
    // 这一位曾经写死成 `'numbered'`。它在本仓生成的语句上**碰巧**一直成立，因为
    // 语句里的占位符恒为升序（`insert … values ($1,$2)` / `update … set a=$1 where id=$2`）。
    // 但两种方言对 `$N` 的解释其实不同，实测（`probe31.ts`，sql.js 1.16）：
    //
    // ```
    // insert into t (id, code) values ($2, $1)   bind ['a','b']
    //   → datatype mismatch（sql.js 按**首次出现的位置**绑定，不按字面 N）
    // insert into t (id, code) values ($1, $1)   bind ['7']
    //   → 正常写入 (7, '7')（同一个 $1 可以重复引用）
    // ```
    //
    // PostgreSQL 按**字面 N** 绑定，所以乱序在它那边是对的、在 sql.js 上是错的。
    // 「本仓当前恒为升序」是巧合而不是保证：将来谁写一条 `where cast(id …) = $2 and a = $1`
    // 就会只在浏览器形态上错，且错法是 `datatype mismatch` 这种离原因很远的报错。
    // 拿连接的风格就与池上那条入口（`executorOfDb`）同源，不必依赖这条巧合。
    placeholder,
    query: async (text, params) => namedResultOf(await session.sql.rawSql(text, params ?? [])),
    readView: async (view, criteria) => {
      const rows = await (session.sql as unknown as {
        findMany(v: unknown, o: unknown): Promise<Record<string, unknown>[]>
      }).findMany(view, { criteria })
      return rows[0] ?? null
    },
  }
}

/**
 * 真正干活的那个函数。
 *
 * 与 `save()` 分开：`save()` 负责「参数规范成数组 + 逐条分派 + 汇总 `$total`」，
 * 这里负责「一条记录怎么写」。分开之后「批量」只是循环，不会在每条语句里再判断一次数组。
 */
export async function saveOne(
  executor: SaveExecutor,
  input: unknown,
  obj: Record<string, unknown> | undefined,
  mode: RootSaveMode,
): Promise<number> {
  return await saveOneWithPlan(executor, planOf(input, executor.strategy), obj, mode)
}

/**
 * 与 {@link saveOne} 同一条实现，但**写入计划已经算好**。
 *
 * 两条入口（Input DTO / 模型）只差「计划从哪来」这一件事，写库的分派必须共用：
 * 各写一份的话，「六种模式 + 部分列 + 双 cast 主键」要在两处同时改对，而漂移的症状
 * 是「同一个模式在一条入口上对、在另一条上错」—— 那是最难查的一类。
 */
export async function saveOneWithPlan(
  executor: SaveExecutor,
  plan: EntityPlan,
  obj: Record<string, unknown> | undefined,
  mode: RootSaveMode,
): Promise<number> {
  // `undefined` 单独处理：`save(input, undefined)` 不是「插入空行」，而是参数错误。
  if (obj === undefined) {
    throw new Error(`tgm-ext.save: save 的数据是 undefined（模型 ${plan.entityName}）`)
  }
  const idValue = obj[plan.idKey]
  const pending = submittedOf(plan, obj)

  switch (mode) {
    case 'INSERT':
      await insertOf(executor, plan, pending, idValue)
      return 1

    case 'UPDATE':
      return await updateOf(executor, plan, pending, idValue)

    case 'INSERT_IF_ABSENT':
      if (await existsOf(executor, plan, idValue)) return 0
      await insertOf(executor, plan, pending, idValue)
      return 1

    case 'NON_IDEMPOTENT_UPSERT':
      if (isAbsent(idValue)) {
        await insertOf(executor, plan, pending, undefined)
        return 1
      }
      return await upsertOf(executor, plan, pending, idValue)

    case 'UPSERT':
      if (isAbsent(idValue)) {
        throw new Error(
          `tgm-ext.save: 模型 ${plan.entityName} 的 UPSERT 缺主键 "${plan.idKey}"；`
          + '要无条件插入请用 root: "INSERT"（或 "NON_IDEMPOTENT_UPSERT"）',
        )
      }
      return await upsertOf(executor, plan, pending, idValue)
  }
}

/** `UPSERT` 的公共段：查一次再分派。 */
async function upsertOf(
  executor: SaveExecutor,
  plan: EntityPlan,
  pending: readonly PendingWrite[],
  idValue: unknown,
): Promise<number> {
  if (await existsOf(executor, plan, idValue)) {
    return await updateOf(executor, plan, pending, idValue)
  }
  await insertOf(executor, plan, pending, idValue)
  return 1
}

/**
 * 主键存在性。
 *
 * **两边都 cast**：`id = cast($1 as text)` 在 PostgreSQL 上是
 * `operator does not exist: bigint = text`（实测 SQLSTATE 42883，`hint` 要求显式转型），
 * 而 `cast(id as text) = cast($1 as text)` 在两种方言上都成立，并且
 * 19 位编号在 sql.js 上也能比中（见 {@link castOf}）。
 */
async function existsOf(executor: SaveExecutor, plan: EntityPlan, idValue: unknown): Promise<boolean> {
  const quoted = executor.strategy.keywordStrategy.quoteIdentifier(plan.idColumn)
  const table = executor.strategy.keywordStrategy.quoteIdentifier(plan.table)
  const placeholder = placeholderOf(executor.placeholder, 1)
  const { rows } = await executor.query(
    `select ${quoted} from ${table} where ${castOf(quoted)} = ${castOf(placeholder)}`,
    [idValue],
  )
  return rows.length > 0
}

async function insertOf(
  executor: SaveExecutor,
  plan: EntityPlan,
  pending: readonly PendingWrite[],
  idValue: unknown,
): Promise<void> {
  // 主键没提交就不进列集合：`INSERT` 模式常用于「让库生成主键 / 走库默认值」，
  // 显式塞一个 `null` 会把「没给」变成「给了 NULL」，PG 上直接撞 NOT NULL。
  const columns: WriteFieldPlan[] = []
  const values: unknown[] = []
  if (!isAbsent(idValue)) {
    columns.push(idPlanOf(plan))
    values.push(idValue)
  }
  for (const { field, value } of pending) {
    // 主键已经单独处理；`pending` 里可能也带它（Input 声明了 id 时），跳过避免写两遍。
    if (field.id) continue
    columns.push(field)
    values.push(value)
  }

  if (columns.length === 0) {
    throw new Error(`tgm-ext.save: 模型 ${plan.entityName} 的插入没有任何列（数据为空且没有主键）`)
  }
  const quote = executor.strategy.keywordStrategy.quoteIdentifier
  const table = quote(plan.table)
  const names = columns.map((field) => quote(field.column)).join(', ')
  const slots = columns.map((_, index) => placeholderOf(executor.placeholder, index + 1)).join(', ')
  await executor.query(`insert into ${table} (${names}) values (${slots})`, values)
}

async function updateOf(
  executor: SaveExecutor,
  plan: EntityPlan,
  pending: readonly PendingWrite[],
  idValue: unknown,
): Promise<number> {
  if (isAbsent(idValue)) {
    throw new Error(
      `tgm-ext.save: 模型 ${plan.entityName} 的 UPDATE 缺主键 "${plan.idKey}"，无法定位要改的行`,
    )
  }
  // 主键不进 SET：`save` 的语义是「改这一行的其他列」，顺手改主键等于换了一条记录。
  const sets = pending.filter(({ field }) => !field.id)
  if (sets.length === 0) {
    // 只提交了主键：没有任何列要改。回 0（而不是拼出 `update t set where ...`）。
    return 0
  }
  const quote = executor.strategy.keywordStrategy.quoteIdentifier
  const table = quote(plan.table)
  const assignments = sets
    .map(({ field }, index) => `${quote(field.column)} = ${placeholderOf(executor.placeholder, index + 1)}`)
    .join(', ')
  const idSlot = placeholderOf(executor.placeholder, sets.length + 1)
  const idColumn = quote(plan.idColumn)
  const { rowCount } = await executor.query(
    `update ${table} set ${assignments} where ${castOf(idColumn)} = ${castOf(idSlot)}`,
    [...sets.map(({ value }) => value), idValue],
  )
  return rowCount
}

/**
 * 主键列的形状。
 *
 * `pending` 里**没有**它（`INSERT` 时主键常由库生成或由调用方单独给），所以要造一条。
 * 属性名优先取计划里那条真记录：按模型入口时 `key === property === 主键属性名`，
 * 而按 Input 入口时 `key` 可能是别名（`c.id.as('postId')`），此时属性名只有计划知道 ——
 * 拿 `key` 顶替会让 `id` 这一列的诊断文案报出一个不存在的属性。
 */
function idPlanOf(plan: EntityPlan): WriteFieldPlan {
  const declared = plan.fields.find((field) => field.id)
  if (declared !== undefined) return declared
  return {
    key: plan.idKey,
    property: plan.idKey,
    column: plan.idColumn,
    nullable: false,
    id: true,
  }
}

/** 一列 + 它这一次要写的值。 */
interface PendingWrite {
  readonly field: WriteFieldPlan
  readonly value: unknown
}

/**
 * `obj` 上**提交过**的可写列。
 *
 * `undefined` 的键整条跳过（= 不动这一列），`null` 保留（= 写 NULL）。
 * 这条判据与上游 Input DTO 的 `fuzzy` 模式同义；上游的 `fixed` / `static` / `dynamic`
 * 依赖 DTO 语言里的修饰符，本仓的 `dto.input` 没有那一层，所以只有 fuzzy 一种行为。
 */
function submittedOf(plan: EntityPlan, obj: Record<string, unknown>): PendingWrite[] {
  const out: PendingWrite[] = []
  for (const field of plan.fields) {
    const value = obj[field.key]
    // `undefined` 整条跳过；`null` 是「显式写 NULL」，必须留下。
    if (value === undefined) continue
    out.push({ field, value })
  }
  return out
}

/** 「没给主键」的统一判据：`undefined` / `null` 都算没给。 */
function isAbsent(value: unknown): boolean {
  return value === undefined || value === null
}

/**
 * `cast(? as text)` 与 `cast($1 as text)`。
 *
 * 两侧都 cast 才在两种方言上同形：sql.js 把 `integer` 主键按 double 解析，
 * 19 位编号在**交给 JS 之前**就舍入了（`2080523674778288146` → `...000`），
 * 所以拿字符串参数去比 `id` 会命中，拿数字参数去比反而不命中。
 * 实测（`affinityprobe.ts`）：
 *
 * ```
 * where id = <text 参数>   → 命中
 * where id = <number 参数> → 不命中
 * where cast(id as text) = cast(? as text) → 命中
 * ```
 */
function castOf(placeholder: string): string {
  return `cast(${placeholder} as text)`
}

/** `AnyModel` 只在这里出现一次，便于将来把 `save` 做成按模型的入口。 */
export type SaveModel = AnyModel
