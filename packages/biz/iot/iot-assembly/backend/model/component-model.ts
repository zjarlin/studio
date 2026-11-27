/**
 * 组件库端点的响应/入参形状，与 `shared/index.ts` 的契约逐字对齐：
 * `ComponentDefinition` / `ModelDocument` / `DriverDescriptor`。
 *
 * 这里不重新定义契约，只把「读到的一行」和「HTTP 回的形状」之间的中间态写清楚。
 * 字段一律按 Kotlin `ComponentCatalogEntry` / `ModelDocumentView` 的口径取值。
 */

/** 组件行：`iot_component_catalog` + MODEL 边上的 model_id。 */
export interface ComponentRow {
  readonly id: unknown
  readonly component_key: unknown
  readonly title: unknown
  readonly model_id: unknown
  readonly protocol_configuration: unknown
}

/** 物模型行：`iot_model_document` + 引用计数子查询。 */
export interface ModelRow {
  readonly id: unknown
  readonly model_key: unknown
  readonly version: unknown
  readonly title: unknown
  readonly document: unknown
  readonly reference_count: unknown
}

/** `AssemblyProtocolConfiguration`（存进 `protocol_configuration` 的 JSON）。 */
export interface ProtocolConfiguration {
  readonly driverId: string
  readonly protocolCode: string
  readonly properties: readonly ProtocolPoint[]
}

export interface ProtocolPoint {
  readonly key: string
  readonly readAddress?: string | null
  readonly writeAddress?: string | null
  readonly scale?: number
  readonly offset?: number
}

/** `GET /iot/component` 的响应项。 */
export interface ComponentDefinitionView {
  readonly id: string
  readonly key: string
  readonly title: string
  readonly modelId: string
  readonly protocol: ProtocolConfiguration
}

/** `GET /iot/component/models*` 的响应项。 */
export interface ModelDocumentView {
  readonly id: string
  readonly key: string
  readonly version: number
  readonly title: string
  readonly document: string
  readonly referenceCount?: number
}

/** `POST /iot/component` 的入参（key 由服务端派生，前端不传）。 */
export interface ComponentSaveInput {
  // saveInputOf 会把非字符串字段归一成显式 undefined；空值在写服务里另有 null 语义。
  readonly id?: string | null | undefined
  readonly title?: string | null | undefined
  readonly modelId: string
  readonly protocol: ProtocolConfiguration
}

/** `POST /iot/component/models` 的入参。 */
export interface ModelPublishInput {
  readonly key: string
  readonly document: string
}
