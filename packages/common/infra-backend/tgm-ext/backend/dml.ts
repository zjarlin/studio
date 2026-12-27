import { dsl, type AnyModel, type Predicate, type SqlClient } from '@ts-grm/core'
import { dmlModelOfDescriptor, upsertModelOfDescriptor, type ModelDescriptor } from './model.ts'

/**
 * 描述符端口（`db.inserts()` 等）内部使用的**动态 DML 门面**。
 *
 * 上游 `SqlClient` 的 `createInsert` / `createUpdate` / `createDelete` 在类型层用
 * 模型的具体属性集合推导键名；描述符端口的模型是运行期建的 `AnyModel`，键名来自
 * 调用方传入的驼峰属性。这里把动态键面的结构集中成一层，业务调用点仍只用原来的
 * 端口签名。
 */
export interface DynamicColumn {
  eq(value: unknown): Predicate
  in(...values: readonly unknown[]): Predicate
  isNull(): Predicate
  isNotNull(): Predicate
}

export type DynamicTable = Readonly<Record<string, DynamicColumn>>

export interface DynamicUpdateBuilder {
  set(property: string, value: unknown): DynamicUpdateBuilder
  where(...predicates: ReadonlyArray<Predicate | null | undefined>): DynamicUpdateBuilder
}

export interface DynamicMutation {
  execute(): Promise<{ readonly affectedRowCount: number }>
}

export interface DynamicConflictContext {
  readonly old: Readonly<Record<string, unknown>>
  readonly new: Readonly<Record<string, unknown>>
  update(property: string, value: unknown): unknown
}

export interface DynamicConflictBuilder {
  doNothing(): DynamicInsertBuilder
  doUpdate(fn: (ctx: DynamicConflictContext) => void): DynamicInsertBuilder
}

export interface DynamicInsertBuilder {
  row(...values: unknown[]): DynamicInsertBuilder
  rows(...rows: ReadonlyArray<ReadonlyArray<unknown>>): DynamicInsertBuilder
  onConflict(...keys: string[]): DynamicConflictBuilder
  execute(): Promise<{ readonly affectedRowCount: number }>
}

/** 描述符端口实际用到的 `SqlClient` 子集（运行期是完整的 `SqlClient`）。 */
export interface DynamicDmlClient {
  execute<R>(fn: () => Promise<R>): Promise<R>
  createInsert(model: AnyModel, ...keys: string[]): DynamicInsertBuilder
  createUpdate(
    model: AnyModel,
    fn: (update: DynamicUpdateBuilder, table: DynamicTable) => void,
  ): DynamicMutation
  createDelete(
    model: AnyModel,
    fn: (table: DynamicTable) => Predicate | null | undefined,
  ): DynamicMutation
}

export function dmlOf(client: SqlClient): DynamicDmlClient {
  return client as unknown as DynamicDmlClient
}

export function columnOf(table: DynamicTable, property: string): DynamicColumn {
  const column = table[property]
  if (column === undefined) {
    throw new Error(`tgm-ext: ts-grm 模型没有属性 "${property}"`)
  }
  return column
}

function alwaysFalse(column: DynamicColumn): Predicate {
  return dsl.and(column.isNull(), column.isNotNull()) as Predicate
}

/**
 * `= value` 谓词。`null` 在上游 `eq()` 里被拒绝（要求显式 `isNull()`），而本端口的
 * 历史行为是 SQL 的 `col = NULL` —— 恒不命中。这里映射成恒假谓词，保持 0 行结果。
 */
export function eqOf(table: DynamicTable, property: string, value: unknown): Predicate {
  const column = columnOf(table, property)
  return value === null ? alwaysFalse(column) : column.eq(value)
}

/** `IN (...)` 谓词。SQL 的 `IN (NULL, x)` 等同于只匹配 x；全为 null 时恒假。 */
export function inOf(table: DynamicTable, property: string, values: readonly unknown[]): Predicate {
  const column = columnOf(table, property)
  const nonNull = values.filter((value) => value !== null)
  if (nonNull.length === 0) return alwaysFalse(column)
  return column.in(...nonNull)
}

const MODEL_PROP_NAME = /^[a-z][A-Za-z\d]*$/
const MODEL_NAME = /^[A-Z][A-Za-z\d]*$/
const DSL_KEYWORDS = new Set([
  'join', 'fetch', 'as', 'is', 'match', 'none', 'noneIf', 'some', 'someIf', 'every', 'count',
])

/** 描述符能否投影成 ts-grm 模型（属性名必须满足上游的 camelCase 与保留字约束）。 */
function modelableOf(descriptor: ModelDescriptor): boolean {
  return MODEL_NAME.test(descriptor.name) && Object.keys(descriptor.columns).every(
    (property) => MODEL_PROP_NAME.test(property) && !DSL_KEYWORDS.has(property),
  )
}

/** 模型可建时返回 DML 模型；运行期描述符带 `__tenant` 等非法属性名时返回 undefined，走裸 SQL 回退。 */
export function dmlModelIfSupported(descriptor: ModelDescriptor): AnyModel | undefined {
  return modelableOf(descriptor) ? dmlModelOfDescriptor(descriptor) : undefined
}

export function upsertModelIfSupported(
  descriptor: ModelDescriptor,
  conflictOn: readonly string[],
): AnyModel | undefined {
  return modelableOf(descriptor) ? upsertModelOfDescriptor(descriptor, conflictOn) : undefined
}

/**
 * 是否必须避开 PostgreSQL 的多行 `unnest($1::type[])` 批量写法。
 *
 * `PostgresNodeRender.renderSourceRows` 会按描述符的逻辑类型给数组参数加 `::type[]`。
 * 但描述符的 `varchar` 可能实际是 `jsonb`（SCADA 的 JSON 列），`simple-json` 可能落在
 * 文本列，`numeric` 又没有精度位；强行加 `text[]` / `varchar[]` 会被 PG 拒绝
 * （`column is of type numeric but expression is of type text`）。这些列改成逐行
 * `INSERT ... VALUES (…)`，由 PG 按目标列推导参数类型；纯数值/布尔的批量走原来的
 * 单条 `unnest`。SQLite 没有这个类型后缀，始终批量。
 */
export function requiresRowByRowOnPostgres(
  descriptor: ModelDescriptor,
  properties: readonly string[],
  placeholder: string,
): boolean {
  if (placeholder !== 'numbered') return false
  return properties.some((property) => {
    const type = descriptor.columns[property]?.type
    return type === 'varchar' || type === 'simple-json' || type === 'numeric'
  })
}
