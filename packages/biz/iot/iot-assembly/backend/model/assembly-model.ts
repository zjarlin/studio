/**
 * 装配工作台读侧的中间行类型。
 *
 * 字段名是 QueryBuilder `addSelect(..., 'alias')` 的**输出别名**（snake_case，
 * 与 Kotlin JDBC `getString("...")` 读到的列名一致），不是 TypeORM 属性名。
 * 统一在此收口，service 里不再出现散落的 `row.foo` 猜测。
 */

/** `iot_assembly_state` 一行。 */
export interface AssemblyStateRow {
  readonly revision: unknown
  readonly enabled: unknown
  readonly protocol_configuration: unknown
  readonly connection_id: unknown
}

/** `base_node_relation` 的一条 MODEL/PRODUCT 边。 */
export interface TargetRow {
  readonly target_id: unknown
}

/** `iot_component_instance` + MODEL / COMPONENT_CONNECTION 两边。 */
export interface ComponentRow {
  readonly id: unknown
  readonly catalog_id: unknown
  readonly component_key: unknown
  readonly instance_key: unknown
  readonly title: unknown
  readonly model_id: unknown
  readonly connection_id: unknown
  readonly protocol_configuration: unknown
}

/** `iot_connection` 一行（USES_CONNECTION 边目标）。 */
export interface ConnectionRow {
  readonly id: unknown
  readonly name: unknown
  readonly driver_id: unknown
  readonly protocol_code: unknown
  readonly connection_string: unknown
  readonly timeout_millis: unknown
  readonly interval_millis: unknown
  readonly enabled: unknown
}

/** 交互实例 + 所属 owner（本体或组件实例）+ 带前缀的全键。 */
export interface InteractionRow {
  readonly id: unknown
  readonly owner_id: unknown
  readonly full_key: unknown
  readonly kind: unknown
  readonly identifier: unknown
}

/** 交互绑定 + CONNECTION 边目标。 */
export interface BindingRow {
  readonly interaction_id: unknown
  readonly connection_id: unknown
  readonly read_address: unknown
  readonly write_address: unknown
  readonly scale: unknown
  readonly offset_value: unknown
  readonly quadratic: unknown
  readonly configuration: unknown
}

/** 自定义点类型载体（binding.configuration 里的 JSON）。 */
export interface PointConfiguration {
  readonly pointType?: string | null
  readonly parameters?: Readonly<Record<string, unknown>> | null
  readonly historyPrecision?: number | null
}

/** 本体/组件的协议模板（state / component 的 JSON）。 */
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
