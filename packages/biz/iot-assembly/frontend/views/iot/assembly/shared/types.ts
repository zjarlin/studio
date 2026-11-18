export interface ModelDocument { id: string; key: string; version: number; title: string; document: string; referenceCount?: number }
/**
 * 组件库条目：组件就是「一种协议 + 一个物模型」（如 Modbus 电表、Modbus 三色灯）。
 * 组件属于租户、不绑定现场连接；键与标题由服务端派生，向导只让用户选协议和物模型。
 */
export interface ComponentDefinition {
  id: string
  key: string
  title: string
  modelId: string
  protocol: ComponentProtocol
}
/**
 * 装配里的组件实例：这台设备装了哪一个组件、第几个、接哪条现场连接。
 * `key`/`title`/`modelId`/`protocol` 由组件库回填，前端只提交 `catalogId` 与 `instanceKey`。
 */
export interface ComponentInstance {
  id?: string; catalogId?: string | null
  key: string; instanceKey: string; title: string; modelId: string
  protocol?: ComponentProtocol | null; connectionId?: string | null
}
export interface ComponentProtocol {
  driverId: string; protocolCode: string; properties: ComponentProperty[]
}
export interface ComponentProperty {
  key: string; readAddress?: string; writeAddress?: string; scale: number; offset: number
}
export interface ConnectionConfiguration {
  id?: string; name: string; protocolCode: string; driverId: string; connectionString: string
  timeoutMillis: number; intervalMillis: number; enabled: boolean
}
export interface PropertyConfiguration {
  id?: string; key: string; connectionId: string; readAddress?: string; writeAddress?: string; scale: number; offset: number; quadratic: number
  /** 自定义点类型（白皮书 §5.7.7）；默认 NUMERIC。 */
  pointType?: string
  /**
   * 自定义点参数（白皮书 §5.7.7）。当前用于挂字典绑定：
   * `dictType` 引用系统字典，`valueMap` 为内联「值→含义」映射。
   */
  parameters?: Record<string, any>
  /** 历史保存精度（百分数，白皮书 §5.2.5）；空表示不压缩。 */
  historyPrecision?: number | null
}
export interface ActionStep { kind: 'WRITE' | 'WAIT' | 'DELAY'; propertyKey?: string; value?: unknown; inputKey?: string; timeoutMillis: number; delayMillis: number }
export interface ActionBinding { key: string; connectionId?: string; objectAddress?: string; methodAddress?: string; argumentKeys: string[]; steps: ActionStep[] }
export interface EventBinding { key: string; connectionId?: string; subscription?: { address: string; fields: string[] }; condition?: { propertyKey: string; operator: string; value: unknown }; intervalMillis: number }
export interface AssemblyConfiguration {
  expectedRevision: string; modelId?: string; productId?: string; components: ComponentInstance[]
  connections: ConnectionConfiguration[]; properties: PropertyConfiguration[]; actions: ActionBinding[]; events: EventBinding[]; enabled: boolean
  /** 本体协议：装配自身的协议与型号点位模板；点位键不带组件前缀。 */
  protocol?: ComponentProtocol | null
  /** 设备本体绑定的现场连接；产品模板为空。 */
  connectionId?: string | null
}
export interface AssemblyView {
  owner: { kind: 'DEVICE' | 'PRODUCT'; id: string }
  nodeId: string; revision: string; configuration: AssemblyConfiguration; models: ModelDocument[]
  interactions: { id: string; key: string; kind: string }[]
}
export interface DriverDescriptor {
  code: string; name: string; driverId: string; operations: string[]; connectionExample?: string; addressExample?: string
  transports?: string[]; defaultTransport?: string
  subscriptionBased?: boolean
  options: { name: string; type: string; required: boolean; defaultValue?: string; description?: string; secret: boolean; transport?: string }[]
}
export interface Affordance { key: string; title: string; kind: 'PROPERTY' | 'ACTION' | 'EVENT'; schema: Record<string, any> }
export interface PropertySample { propertyId: string; key: string; value: unknown; rawValue: unknown; quality: string; sourceTimeMillis?: number; error?: string }
export interface Observation { id: string; sampledAt: string; sample: PropertySample }
export interface OperationRecord { id: string; requestKey: string; kind: string; key: string; state: string; input: unknown; result: unknown; createdAt: string; completedAt?: string }
