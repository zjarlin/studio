import type { SqlClient } from '@ts-grm/core'
import type { Db } from '@zjarlin/grm-db'
import { executorOfSession, saveOne, type RootSaveMode, type SaveExecutor, type SaveOptions } from './save.ts'
import { planOf } from './meta.ts'

export type {
  RootSaveMode,
  SaveExecutor,
  SaveManyWithViewResult,
  SaveOptions,
  SaveResult,
  SaveWithViewResult,
} from './save.ts'
export { saveOne } from './save.ts'
export { planOf } from './meta.ts'
export type { EntityPlan, WriteFieldPlan } from './meta.ts'

/** 一次 `save` 的结果：`{ affected: { $total } }`；带 `view` 时多一个 `data`。 */
export interface SaveOneResult {
  readonly affected: { readonly $total: number }
  readonly data?: Record<string, unknown>
}

/** 批量 `save` 的结果。 */
export interface SaveManyResult {
  readonly affected: { readonly $total: number }
  readonly data?: readonly Record<string, unknown>[]
}

/**
 * `@zjarlin/ts-grm-ext` 的公开面：一个 `save`，签名与上游 `SqlClient.save` 同形。
 *
 * ## 用法（与上游一致）
 *
 * ```ts
 * const input = dto.input(SystemPost, (c) => [c.id, c.code, c.name, c.status])
 *
 * await save(db, input, { id: '4', code: 'user', status: 0 })                 // UPSERT（缺省）
 * await save(db, input, [{ code: 'a', status: 1 }, { code: 'b', status: 1 }])  // 批量 INSERT
 * await save(db, input, row, { root: 'UPDATE' })                               // 无条件 UPDATE
 * await save(db, input, row, { view: PostView })                               // 写完回读
 * ```
 *
 * ## 为什么第一个参数是 `Db`
 *
 * 上游的 `save` 是 `SqlClient` 上的方法，而 `@ts-grm/sql` 的客户端是内部类
 * `SqlClientImpl`，本包改不了它（给实例打补丁会在上游实现落地后被覆盖，
 * 而且补丁对 `db.transaction()` 里派生的新客户端不生效）。所以这里用一个**显式**入口：
 * 上游实现可用时，本函数体缩成 `db.client().save(input, obj, options)` 一行，
 * 调用点逐字不变。
 *
 * ## 原子性
 *
 * `save` 的 UPSERT 是「查一次 + 写一次」两步。单条 `save(db, …)` 每条语句各取一条池连接；
 * 需要两步原子（并发下「查不到」与「插入」之间不被插入）时，用
 * {@link saveOnSession} 放进同一个 `db.transaction()`。
 */
export function save(
  db: Db,
  input: unknown,
  obj: Record<string, unknown>,
  options?: SaveOptions,
): Promise<SaveOneResult>
export function save(
  db: Db,
  input: unknown,
  objs: ReadonlyArray<Record<string, unknown>>,
  options?: SaveOptions,
): Promise<SaveManyResult>
export function save(
  db: Db,
  input: unknown,
  obj: Record<string, unknown> | ReadonlyArray<Record<string, unknown>>,
  options?: SaveOptions,
): Promise<SaveOneResult | SaveManyResult> {
  return runWith(executorOfDb(db), input, obj, options)
}

/**
 * 在一个已开的事务里跑 `save`。
 *
 * ```ts
 * await db.transaction(async (session) => {
 *   const scoped = saveOnSession(db, session)
 *   await scoped(input, { id, code, status })
 * })
 * ```
 *
 * 为什么不能写成 `db.transaction(() => save(db, …))`：那样 `save` 自己再取池连接，
 * 事务里的前一次读与后一次写落在不同连接上，`db.transaction` 的边界等于没起作用。
 */
export function saveOnSession(
  db: Db,
  session: Parameters<Parameters<Db['transaction']>[0]>[0],
): (
  input: unknown,
  obj: Record<string, unknown> | ReadonlyArray<Record<string, unknown>>,
  options?: SaveOptions,
) => Promise<SaveOneResult | SaveManyResult> {
  const executor = executorOfSession(session, db.connection().strategy)
  return (input, obj, options) => runWith(executor, input, obj, options)
}

/** 单条与批量共享的一条实现。批量是逐条串行，见 {@link runWith} 的注释。 */
async function runWith(
  executor: SaveExecutor,
  input: unknown,
  obj: Record<string, unknown> | ReadonlyArray<Record<string, unknown>>,
  options: SaveOptions | undefined,
): Promise<SaveOneResult | SaveManyResult> {
  const mode = modeOf(options)
  // 批量逐条串行，不 `Promise.all`：主键相同时并发写会让「UPSERT 先查后写」的
  // 两条语句互相插进来，结果依赖时序。
  if (isArray(obj)) {
    let total = 0
    const rows: Record<string, unknown>[] = []
    for (const item of obj) {
      total += await saveOne(executor, input, item, mode)
      const read = await readBackOf(executor, input, item, options)
      if (read !== undefined) rows.push(read)
    }
    return options?.view === undefined
      ? { affected: { $total: total } }
      : { affected: { $total: total }, data: rows }
  }
  const total = await saveOne(executor, input, obj, mode)
  const read = await readBackOf(executor, input, obj, options)
  return read === undefined ? { affected: { $total: total } } : { affected: { $total: total }, data: read }
}

/**
 * 读回。`options.view` 缺省时不读，返回值里也就没有 `data` 键 ——
 * 与上游 `SaveResult` / `SaveOneWithViewResult` 的差别一致（后者多 `data`）。
 *
 * 读的条件用**主键**：`save` 之后主键必然已知（本仓的编号是雪花值，
 * 库不生成主键，所以 `INSERT` 也要调用方给）。
 */
async function readBackOf(
  executor: SaveExecutor,
  input: unknown,
  obj: Record<string, unknown>,
  options: SaveOptions | undefined,
): Promise<Record<string, unknown> | undefined> {
  const view = options?.view
  if (view === undefined) return undefined
  const plan = planOf(input, executor.strategy)
  const idValue = obj[plan.idKey]
  const row = await executor.readView(view, { [plan.idKey]: idValue })
  if (row === null) {
    throw new Error(
      `ts-grm-ext: save 之后按 "${plan.idKey}" = ${String(idValue)} 读不回 ${plan.entityName}；`
      + '带 view 的读回用模型属性名做条件，视图必须包含该属性',
    )
  }
  return row
}

/** `options.root` 缺省是上游的 `UPSERT`。 */
function modeOf(options: SaveOptions | undefined): RootSaveMode {
  return options?.root ?? 'UPSERT'
}

/**
 * `Array.isArray` 对 `readonly T[]` 不窄化（TS 的守卫签名是 `arg is any[]`），
 * 所以在联合类型上它会保留两侧。显式判据让下面的分支拿到正确类型。
 */
function isArray(
  value: Record<string, unknown> | ReadonlyArray<Record<string, unknown>>,
): value is ReadonlyArray<Record<string, unknown>> {
  return Array.isArray(value as unknown)
}

/** 从 `Db` 造执行面：策略与占位符都取该连接的，写与读因此同源。 */
function executorOfDb(db: Db): SaveExecutor {
  const connection = db.connection()
  const client = db.client() as unknown as {
    findMany(v: unknown, o: unknown): Promise<Record<string, unknown>[]>
  }
  return {
    strategy: connection.strategy,
    placeholder: connection.placeholder,
    query: (text, params) => connection.query(text, params),
    readView: async (view, criteria) => (await client.findMany(view, { criteria }))[0] ?? null,
  }
}

/**
 * 上游 `SqlClient.save` 的类型，供**编译期对拍**。
 *
 * `tests/signature.test.ts` 把它的参数形状与本地 `save` 比一遍：上游加参数、
 * 或把某个可选位改成必填，都会在那里变成编译错误，而不是等业务侧调用炸。
 */
export type UpstreamSaveSignature = SqlClient['save']
