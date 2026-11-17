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
