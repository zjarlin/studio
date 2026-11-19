/**
 * single = 一卡一属性；batch = 编号区间批量；
 * device = 按来源设备放行整台设备的所有属性；passthrough = 整包透传，仅靠物模型白名单。
 */
export type MappingMode = 'single' | 'batch' | 'device' | 'passthrough'

export interface Capability {
  capabilityKey: string
  displayName: string
  vendor: string
  version: string
  transport: string
  operations: string[]
  configSchema: JsonSchema
  bindingSchema: JsonSchema
  defaultConfig?: Record<string, unknown> | null
  /** false = 轮询型能力（Modbus/S7），只在现场连接配置，不出现在此处下拉。 */
  pushIngestion?: boolean
  /** configSchema/bindingSchema 中 x-* 扩展的契约版本。 */
  schemaVersion?: string
}

export interface JsonSchema {
  type?: string
  title?: string
  description?: string
  required?: string[]
  enum?: unknown[]
  properties?: Record<string, JsonSchema>
  items?: JsonSchema
  default?: unknown
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
  minItems?: number
  maxItems?: number
  format?: string
  writeOnly?: boolean
  'x-schema-version'?: string
  'x-group'?: string
  'x-editor'?: string
  /** path-picker 取路径时相对样例的哪一层；缺省为整个样例根。 */
  'x-path-base'?: string
  /** 字段只在列出的映射模式下出现；缺省表示所有模式都显示。 */
  'x-mode'?: MappingMode[]
  /** Schema 根部声明该协议支持的映射模式；缺省为单属性。 */
  'x-mapping-modes'?: MappingMode[]
  'x-hidden'?: boolean
  'x-transports'?: string[]
  'x-sample'?: unknown
  'x-sample-config'?: Record<string, unknown>
  'x-sample-encoding'?: string
}

export interface ConnectionBinding {
  id?: string | number
  status: number
  capabilityKey?: string | null
  capabilityVersion?: string | null
  configuration: Record<string, unknown>
}

export interface ThingBinding {
  id?: string | number
  status: number
  thingModelId: string | number
  connectionBindingId?: string | number | null
  capabilityKey?: string | null
  capabilityVersion?: string | null
  configuration: Record<string, unknown>
  localConnectionKey?: string
}

/** 映射目标：当前产品/设备有效物模型里的一个属性项。 */
export interface ThingModel {
  /** 属性的完整标识（本体为 identifier，组件为 组件键.实例键.identifier）。 */
  id: string
  identifier: string
  name?: string
  kind: 'PROPERTY'
}

export interface DecodedEvent {
  eventType: string
  sourceNodeKey?: string
  thingIdentifier: string
  value?: unknown
  occurredAtEpochMillis?: number
  attributes?: Record<string, string>
}

export interface OutboundPreview {
  channel: string
  payload: string
  payloadEncoding: string
  attributes: Record<string, string>
}

export type ConnectionDraft = ConnectionBinding & { key: string }
export type ThingDraft = ThingBinding & { key: string }
