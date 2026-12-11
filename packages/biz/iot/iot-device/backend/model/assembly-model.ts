/**
 * 装配工作台读侧的中间行类型。
 *
 * 字段名是**模型属性名**（驼峰）—— 谓词读端口 `db.queries()` / `queriesIn()` 按
 * 属性名声明投影、按属性名给判据，于是读到的一行也按属性名给键（见
 * `tgm-ext/backend/query.ts`）。迁移前这里是 TypeORM `addSelect(..., 'alias')` 的
 * 输出别名（snake_case），两者不能混：拼错一个键的症状是 `row.foo` 恒为
 * `undefined`，而 `undefined` 经 `String()` 之后是字符串 `"undefined"`，页面照常渲染。
 *
 * 收在此处而不是散在 service 里：同一个「一行」的键集合只有一份，改端口口径时
 * 编译器能一次点出所有读点。
 */

/** `iot_assembly_state` 一行。 */
export interface AssemblyStateRow {
  readonly revision: unknown
  readonly enabled: unknown
  readonly protocolConfiguration: unknown
  readonly connectionId: unknown
  /**
   * 私有能力 WoT 片段（`V20261227_100000__assembly_private_model.sql` 加的列）。
   *
   * PG 上是 `TEXT`、sql.js 上也是 `TEXT`，两种方言都直接拿到 JSON 原文 —— 不需要
   * 像 `iot_model_document.document` 那样走 `textOf()` 计算列（那一列在 PG 上是 `jsonb`）。
   */
  readonly privateModel: unknown
}

/** `base_node_relation` 的一条 MODEL / PRODUCT 边（本体持有的那一对）。 */
export interface TargetRow {
  readonly toNodeId: unknown
  readonly relation: unknown
}

/** `iot_component_instance` 一行（不含 MODEL / COMPONENT_CONNECTION 边，边另查）。 */
export interface ComponentInstanceRow {
  readonly id: unknown
  readonly catalogId: unknown
  readonly componentKey: unknown
  readonly instanceKey: unknown
  readonly title: unknown
  readonly protocolConfiguration: unknown
}

/** `iot_connection` 一行。 */
export interface ConnectionRow {
  readonly id: unknown
  readonly name: unknown
  readonly driverId: unknown
  readonly protocolCode: unknown
  readonly connectionString: unknown
  readonly timeoutMillis: unknown
  readonly intervalMillis: unknown
  readonly enabled: unknown
}

/** `iot_interaction_instance` 一行。带前缀的 `fullKey` 由 service 在 JS 里拼。 */
export interface InteractionRow {
  readonly id: unknown
  readonly kind: unknown
  readonly identifier: unknown
}

/** `iot_interaction_binding` 一行（`CONNECTION` 边的目标另查）。 */
export interface InteractionBindingRow {
  readonly id: unknown
  readonly readAddress: unknown
  readonly writeAddress: unknown
  readonly scale: unknown
  readonly offsetValue: unknown
  readonly quadratic: unknown
  readonly configuration: unknown
}

/**
 * `iot_model_document` 一行（装配视图只读「本体 + 组件引用的模型」）。
 *
 * `document` 是**已经 cast 成文本**的 JSON：PG 上那列是 `jsonb`（驱动直接交对象）、
 * sql.js 上是 TEXT。读侧走 `textOf('document')` 计算列，两种方言拿到同一份原文，
 * 否则 `String(object)` 会给出 `"[object Object]"`。
 */
export interface ModelDocumentRow {
  readonly id: unknown
  readonly modelKey: unknown
  readonly version: unknown
  readonly title: unknown
  readonly document: unknown
}

/** 自定义点类型载体（binding.configuration 里的 JSON）。 */
export interface PointConfiguration {
  readonly pointType?: string | null
  readonly parameters?: Readonly<Record<string, unknown>> | null
  readonly historyPrecision?: number | null
}

/**
 * 本体/组件的协议配置（state / component 的 JSON）。
 *
 * 新语义下它只表达协议种类（`driverId` / `protocolCode`）。`properties` 仍留在类型里，
 * 是为了读回改造前的存量模板地址（迁移提示与旧条目审计）；装配写侧落库前会清空它，
 * 设备现场点位只来自「接入」页。本体协议与组件实例协议共用这一条落库边界。
 */
export interface AssemblyProtocolConfiguration {
  readonly driverId?: unknown
  readonly protocolCode?: unknown
  readonly properties?: readonly {
    readonly key?: unknown
    readonly readAddress?: unknown
    readonly writeAddress?: unknown
    readonly scale?: unknown
    readonly offset?: unknown
  }[]
}
