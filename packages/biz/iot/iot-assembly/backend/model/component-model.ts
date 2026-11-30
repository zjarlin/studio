/**
 * 组件库端点的响应/入参形状，与 `shared/index.ts` 的契约逐字对齐：
 * `ComponentDefinition` / `ModelDocument` / `DriverDescriptor`。
 *
 * 这里不重新定义契约，只把「读到的一行」和「HTTP 回的形状」之间的中间态写清楚。
 * 字段一律按 Kotlin `ComponentCatalogEntry` / `ModelDocumentView` 的口径取值。
 */

/**
 * 物模型行：`iot_model_document`（+ 裸 SQL 那一支的 `reference_count`）。
 *
 * 键名是**模型属性名**（驼峰）—— 谓词读端口按属性名声明投影，读到的一行也按
 * 属性名给键；`reference_count` 是 `latestOnly` 那条裸 SQL 里的 `AS` 别名
 * （那里不走描述符，别名只能手写，所以保留蛇形并在此注明）。
 */
export interface ModelRow {
  readonly id: unknown
  readonly modelKey: unknown
  readonly version: unknown
  readonly title: unknown
  readonly document: unknown
  /** 只有 `modelsLatest()`（裸 SQL）会填；谓词端口那一支由 `referenceCount()` 单独算。 */
  readonly reference_count?: unknown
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

/**
 * `POST /iot/component/models` 的入参。
 *
 * `key` 只在「给已有模型发新版」时有意义（服务端确认该键存在后原样沿用）；
 * 新建时一律由文档标题派生，客户端传什么都不采信。`document` 里的 `title` 是唯一来源。
 */
export interface ModelPublishInput {
  /** 显式允许 `undefined`：`exactOptionalPropertyTypes` 下控制器直接透传解析结果。 */
  readonly key?: string | undefined
  readonly document: string
}
