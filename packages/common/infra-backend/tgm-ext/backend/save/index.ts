import type { AnyModel, SqlClient } from '@ts-grm/core'
import type { Db } from '../index.ts'
import {
  executorOfSession,
  saveOneWithPlan,
  type RootSaveMode,
  type SaveExecutor,
  type SaveOptions,
} from './one.ts'
import { namedResultOf } from '../sql-client-extension.ts'
import { planOf, planOfModel, type EntityPlan } from './plan.ts'

export type {
  RootSaveMode,
  SaveExecutor,
  SaveManyWithViewResult,
  SaveOptions,
  SaveResult,
  SaveWithViewResult,
} from './one.ts'
export { saveOne, saveOneWithPlan } from './one.ts'
export { planOf, planOfModel } from './plan.ts'
export type { EntityPlan, WriteFieldPlan } from './plan.ts'

/**
 * `save` 一族真正用到的 `Db` 面：**按结构**收窄，不是收整个服务类。
 *
 * 为什么不用 `db: Db`：功能包把它收窄成 `Pick<Db, 'queries' | 'transaction' | …>`
 * （读侧不该有刀，见 `system-post` 的 `PostDbConnection`）。`pick` 出来的对象**不是**
 * `Db` 的实例，传进 `db: Db` 会在编译期报
 *
 * ```
 * error TS2345: Argument of type 'PostDbConnection' is not assignable to parameter of type 'Db'.
 *   Property 'writes' is missing …
 * ```
 *
 * 于是调用方只有两条路：把 `Pick` 拆掉（读侧顺手就能开事务、建模型），
 * 或者在每个写函数里 `as unknown as Db`（把真正的类型错误一起吞掉）。两条都不该选。
 *
 * 这里把这件事拆成两个结构端口而不是一个：`save` 造执行面只需要 `connection()`
 * （策略、占位符、语句执行），`client()` 只在 `options.view` 回读时才用得上。
 * 合成一个的话，事务内入口（`saveOnSession` / `saveModelOnSession`）会凭白要求
 * 调用方手里有 `client()` —— 而那正是收窄成 `Pick` 时最容易被漏掉的一个。
 * 换成结构类型之后，收窄过的 `Db` 直接可传，整只 `Db` 也照样可传，两个方向都成立。
 */
export type SaveConnectionPort = Pick<Db, 'connection'>

/**
 * 池上入口要的面：`connection()` + `client()`。
 *
 * 只有 `options.view` 才用得上 `client()`（回读走 `findMany(view, …)`），
 * 而事务内入口不需要它 —— 见 {@link SaveConnectionPort}。
 */
export type SaveDbPort = SaveConnectionPort & Pick<Db, 'client'>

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
 * `@zjarlin/tgm-ext` 的写侧公开面：一个 `save`，签名与上游 `SqlClient.save` 同形。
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
  db: SaveDbPort,
  input: unknown,
  obj: Record<string, unknown>,
  options?: SaveOptions,
): Promise<SaveOneResult>
export function save(
  db: SaveDbPort,
  input: unknown,
  objs: ReadonlyArray<Record<string, unknown>>,
  options?: SaveOptions,
): Promise<SaveManyResult>
export function save(
  db: SaveDbPort,
  input: unknown,
  obj: Record<string, unknown> | ReadonlyArray<Record<string, unknown>>,
  options?: SaveOptions,
): Promise<SaveOneResult | SaveManyResult> {
  const executor = executorOfDb(db)
  return runWith(executor, () => planOf(input, executor.strategy), obj, options)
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
  db: SaveConnectionPort,
  session: Parameters<Parameters<Db['transaction']>[0]>[0],
): (
  input: unknown,
  obj: Record<string, unknown> | ReadonlyArray<Record<string, unknown>>,
  options?: SaveOptions,
) => Promise<SaveOneResult | SaveManyResult> {
  const executor = executorOfSession(session, db.connection().strategy, db.connection().placeholder)
  return (input, obj, options) => runWith(executor, () => planOf(input, executor.strategy), obj, options)
}

/**
 * 按**模型**写库：与 {@link save} 完全同一套语义，只是写入计划从 `Entity` 元数据推，
 * 而不是从 `dto.input(...)` 的产物推。
 *
 * ## 为什么需要这条入口
 *
 * 上游 `save(input, obj)` 要求第一参是 Input DTO。而本仓迁到 ts-grm 的功能包
 * （`system-area` / `system-tenant` / `system-user` / `scada-asset`）手里的写入口
 * 都只有一个模型 —— 它们各自有几个「按主键改几列」的端点，为每个端点声明一份
 * Input DTO 等于把迁移量翻一倍，而那份声明只服务一次调用。
 *
 * ```ts
 * // 有 Input DTO（上游形状，将来直接换成 client.save）
 * await save(db, PostInput, { id, code, status })
 *
 * // 只有模型
 * await saveModel(db, db.modelNamed('Post'), { id, code, status })
 * ```
 *
 * ## 与 `save` 的四处差别（其余逐条相同）
 *
 * 1. **键名恒等于属性名**。Input 可以用 `.as('codeX')` 改名，模型没有这一层，
 *    所以 `obj` 的键就是模型属性名（驼峰），不是列名。
 * 2. **可空位来自属性**（`EntityProp.nullable`），不是 Input 字段。
 * 3. **未知键直接拒绝**。`save` 的 `obj` 有 `TypeOf<TInput>` 在编译期把关，
 *    而这里的第二参只能是 `Record<string, unknown>`，写错一个字母就会静默变成
 *    「不动这一列」—— 那是一条查不出来的缺陷，所以运行期补一道。
 * 4. **`options.view` 的读回条件仍是属性名**（`{ [plan.idKey]: id }`），
 *    模型路径的 `idKey` 就是主键属性名 —— 与 `db.view()` 声明的视图天然对齐。
 *
 * 上游 `save` 落地后本函数**不会**变成一次转交（上游没有按模型的入口），
 * 它继续存在；但它的实现会缩成「先用 `dto.input` 现造一个 Input 再转交」——
 * 那时调用点仍然一行不改。
 */
export function saveModel(
  db: SaveDbPort,
  model: AnyModel,
  obj: Record<string, unknown>,
  options?: SaveOptions,
): Promise<SaveOneResult>
export function saveModel(
  db: SaveDbPort,
  model: AnyModel,
  objs: ReadonlyArray<Record<string, unknown>>,
  options?: SaveOptions,
): Promise<SaveManyResult>
export async function saveModel(
  db: SaveDbPort,
  model: AnyModel,
  obj: Record<string, unknown> | ReadonlyArray<Record<string, unknown>>,
  options?: SaveOptions,
): Promise<SaveOneResult | SaveManyResult> {
  const executor = executorOfDb(db)
  const plan = planOfModel(model, executor.strategy)
  // `async` 不是装饰：`assertKnownKeys` 与 `planOfModel` 都可能在**发第一条语句之前**
  // 抛错，同步抛会让调用方拿到一个 throw 而不是 rejected promise —— 而 `save` 那条
  // 入口的错误全是 reject。两条入口对同一次误用的表现必须一致，否则
  // `.catch()` 只挡住一半。
  return await runModel(executor, plan, obj, options)
}

/**
 * 在一个已开的事务里按模型写库。
 *
 * 与 {@link saveOnSession} 是同一条理由：`UPSERT` 是「查一次 + 写一次」两步，
 * 两条语句必须在**同一条连接**上，否则 `db.transaction` 的边界不起作用。
 *
 * ```ts
 * await db.transaction(async (session) => {
 *   const write = saveModelOnSession(db, session)
 *   await write(db.modelNamed('Post'), { id, code, status })
 * })
 * ```
 */
export function saveModelOnSession(
  db: SaveConnectionPort,
  session: Parameters<Parameters<Db['transaction']>[0]>[0],
): (
  model: AnyModel,
  obj: Record<string, unknown> | ReadonlyArray<Record<string, unknown>>,
  options?: SaveOptions,
) => Promise<SaveOneResult | SaveManyResult> {
  const executor = executorOfSession(session, db.connection().strategy, db.connection().placeholder)
  // 同 `saveModel`：参数错误也走 reject，不在这里同步抛 —— 闭包已经是 `async`，
  // `runModel` 里的同步抛会变成 rejected promise。
  return async (model, obj, options) =>
    await runModel(executor, planOfModel(model, executor.strategy), obj, options)
}

/** 按**模型名**写库要的面：`saveModel` 的两位 + `modelNamed`。 */
export type SaveNamedPort = SaveDbPort & Pick<Db, 'modelNamed'>

/** 事务内按模型名写库要的面（不需要 `client()`，理由同 {@link SaveConnectionPort}）。 */
export type SaveNamedSessionPort = SaveConnectionPort & Pick<Db, 'modelNamed'>

/**
 * 事务内 `saveNamed` 的形状。
 *
 * 返回值保持 `SaveOneResult | SaveManyResult` 的联合而不是两个重载：这里拿到的是
 * **变量**（`const write = saveNamedOnSession(db, session)`），而联合的重载在变量上
 * 无法按实参收窄 —— 写成两个重载只会让「单条」那次调用拿到 `Promise<SaveOneResult>`、
 * 批量那次编译不过，收益是零，代价是多一层要同步的类型。
 * 两条分支的 `affected` 同形（批量是逐条之和），调用方读 `affected.$total` 两边都成立。
 */
export type SaveNamed = (
  modelName: string,
  obj: Record<string, unknown> | ReadonlyArray<Record<string, unknown>>,
  options?: SaveOptions,
) => Promise<SaveOneResult | SaveManyResult>

/**
 * 按**模型名**写库：`db.modelNamed(name)` 解析一次后走 {@link saveModel} 的同一条流水线。
 *
 * ## 为什么需要这条入口
 *
 * 本仓的写侧端口是按**名字**收窄的（`Pick<Db, 'modelNamed' | …>`，见
 * `system-user/backend/contract.ts` 的成员清单），功能包手里的恒常量就是
 * `'SystemUser'` / `'SystemDept'` 这样的名字，而不是模型对象。没有这条入口时，
 * 每个调用点都要写
 *
 * ```ts
 * await saveModelOnSession(db, session)(db.modelNamed(USER_MODEL), row, { root: 'UPDATE' })
 * ```
 *
 * —— 同一句解析抄 N 遍，而且模型名打错时报错栈指在 `saveModel` 里，不在调用点。
 *
 * ## 与 `saveModel` 的差别只有「模型从哪来」
 *
 * 计划、未知键拒绝、五种 `root` 模式、`cast(主键 as text)` 的定位条件全部共用
 * {@link runModel} → `runWith()` → `saveOneWithPlan()`。上游 `SqlClient.save` 落地后
 * 本函数也只改内部一行（把 `runModel` 换成 `client.save`）。
 */
export function saveNamed(
  db: SaveNamedPort,
  modelName: string,
  obj: Record<string, unknown>,
  options?: SaveOptions,
): Promise<SaveOneResult>
export function saveNamed(
  db: SaveNamedPort,
  modelName: string,
  objs: ReadonlyArray<Record<string, unknown>>,
  options?: SaveOptions,
): Promise<SaveManyResult>
export async function saveNamed(
  db: SaveNamedPort,
  modelName: string,
  obj: Record<string, unknown> | ReadonlyArray<Record<string, unknown>>,
  options?: SaveOptions,
): Promise<SaveOneResult | SaveManyResult> {
  const executor = executorOfDb(db)
  return await runModel(executor, planOfModel(db.modelNamed(modelName), executor.strategy), obj, options)
}

/**
 * 事务内按模型名写库。理由与 {@link saveOnSession} 相同：`UPSERT` 是两步，
 * 必须落在同一条连接上。
 *
 * 计划按模型名**缓存在这次事务里**：一个写端点常常要写同几张表（主行 + 关联目标行
 * + 边表），而元数据反查（`Entity.of` / `prop.toStorage`）每张表只需一次。
 *
 * ```ts
 * await db.transaction(async (session) => {
 *   const write = saveNamedOnSession(db, session)
 *   await write('SystemDept', { id, name })
 *   await write('SystemDept', { id: parentId, updateTime: now }, { root: 'UPDATE' })
 * })
 * ```
 */
export function saveNamedOnSession(
  db: SaveNamedSessionPort,
  session: Parameters<Parameters<Db['transaction']>[0]>[0],
): SaveNamed {
  const strategy = db.connection().strategy
  const placeholder = db.connection().placeholder
  const executor = executorOfSession(session, strategy, placeholder)
  const plans = new Map<string, EntityPlan>()
  const planFor = (modelName: string): EntityPlan => {
    const cached = plans.get(modelName)
    if (cached !== undefined) return cached
    const plan = planOfModel(db.modelNamed(modelName), executor.strategy)
    plans.set(modelName, plan)
    return plan
  }
  return async (modelName, obj, options) =>
    await runModel(executor, planFor(modelName), obj, options)
}

/**
 * 未知键的显式拒绝（只用于按模型的入口，理由见 {@link saveModel} 第 3 条）。
 *
 * 判据是「写计划里有没有这个键」，而不是「模型有没有这个属性」：后者会把关联 /
 * 公式属性算作合法键，而它们本来就不进写计划 —— 那样拒绝的理由就变成了猜。
 * 报错文案列出该模型的可写键，省掉一次「去实体声明里翻驼峰写法」。
 */
function assertKnownKeys(
  plan: EntityPlan,
  obj: Record<string, unknown> | ReadonlyArray<Record<string, unknown>>,
): void {
  const known = new Set(plan.fields.map((field) => field.key))
  const rows: ReadonlyArray<Record<string, unknown>> = isArray(obj) ? obj : [obj]
  for (const row of rows) {
    const unknown = Object.keys(row).filter((key) => !known.has(key))
    if (unknown.length === 0) continue
    throw new Error(
      `tgm-ext.save: 模型 ${plan.entityName} 没有可写属性 ${unknown.join(', ')}；`
      + `可写键是 ${[...known].join(', ')}`,
    )
  }
}

/**
 * 三条按模型的入口共用的尾巴：**先拒绝未知键，再进流水线**。
 *
 * 抽出来而不是各写一遍：`assertKnownKeys` 是「写错一个字母会静默变成『不动这一列』」
 * 的唯一防线，任何一条入口漏调都会让那道防线在该入口上消失 —— 而症状是「同一个
 * 模型名在 A 入口报错、在 B 入口静默不写」，最难查的一类。
 */
async function runModel(
  executor: SaveExecutor,
  plan: EntityPlan,
  obj: Record<string, unknown> | ReadonlyArray<Record<string, unknown>>,
  options: SaveOptions | undefined,
): Promise<SaveOneResult | SaveManyResult> {
  assertKnownKeys(plan, obj)
  return await runWith(executor, () => plan, obj, options)
}

/**
 * 单条与批量共享的一条实现。批量是逐条串行，见下面的注释。
 *
 * `resolvePlan` 是函数而不是计划本身：两条入口（Input DTO / 模型）算计划的来源
 * 不同，但后面的流水线必须只有一条。每次调用 `runWith` 只算一次计划，批量共享它
 * —— 元数据反查（`Entity.of` / `toStorage`）不必在每条记录上重做一遍。
 */
async function runWith(
  executor: SaveExecutor,
  resolvePlan: () => EntityPlan,
  obj: Record<string, unknown> | ReadonlyArray<Record<string, unknown>>,
  options: SaveOptions | undefined,
): Promise<SaveOneResult | SaveManyResult> {
  const mode = modeOf(options)
  const plan = resolvePlan()
  // 批量逐条串行，不 `Promise.all`：主键相同时并发写会让「UPSERT 先查后写」的
  // 两条语句互相插进来，结果依赖时序。
  if (isArray(obj)) {
    let total = 0
    const rows: Record<string, unknown>[] = []
    for (const item of obj) {
      total += await saveOneWithPlan(executor, plan, item, mode)
      const read = await readBackOf(executor, plan, item, options)
      if (read !== undefined) rows.push(read)
    }
    return options?.view === undefined
      ? { affected: { $total: total } }
      : { affected: { $total: total }, data: rows }
  }
  const total = await saveOneWithPlan(executor, plan, obj, mode)
  const read = await readBackOf(executor, plan, obj, options)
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
  plan: EntityPlan,
  obj: Record<string, unknown>,
  options: SaveOptions | undefined,
): Promise<Record<string, unknown> | undefined> {
  const view = options?.view
  if (view === undefined) return undefined
  const idValue = obj[plan.idKey]
  const row = await executor.readView(view, { [plan.idKey]: idValue })
  if (row === null) {
    throw new Error(
      `tgm-ext.save: save 之后按 "${plan.idKey}" = ${String(idValue)} 读不回 ${plan.entityName}；`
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
function executorOfDb(db: SaveDbPort): SaveExecutor {
  const connection = db.connection()
  const client = db.client() as unknown as {
    findMany(v: unknown, o: unknown): Promise<Record<string, unknown>[]>
  }
  return {
    strategy: connection.strategy,
    placeholder: connection.placeholder,
    query: async (text, params) => namedResultOf(await db.client().rawSql(text, params ?? [])),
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
