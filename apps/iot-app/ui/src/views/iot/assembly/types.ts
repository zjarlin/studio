export interface ModelDocument { id: string; key: string; version: number; title: string; document: string }
export interface ComponentInstance { id?: string; key: string; instanceKey: string; title: string; modelId: string }
export interface ConnectionConfiguration {
  id?: string; name: string; protocolCode: string; driverId: string; connectionString: string
  timeoutMillis: number; intervalMillis: number; enabled: boolean
}
export interface PropertyConfiguration {
  id?: string; key: string; connectionId: string; readAddress?: string; writeAddress?: string; scale: number; offset: number; quadratic: number
}
export interface ActionStep { kind: 'WRITE' | 'WAIT' | 'DELAY'; propertyKey?: string; value?: unknown; inputKey?: string; timeoutMillis: number; delayMillis: number }
export interface ActionBinding { key: string; connectionId?: string; objectAddress?: string; methodAddress?: string; argumentKeys: string[]; steps: ActionStep[] }
export interface EventBinding { key: string; connectionId?: string; subscription?: { address: string; fields: string[] }; condition?: { propertyKey: string; operator: string; value: unknown }; intervalMillis: number }
export interface AssemblyConfiguration {
  expectedRevision: string; modelId?: string; productId?: string; components: ComponentInstance[]
  connections: ConnectionConfiguration[]; properties: PropertyConfiguration[]; actions: ActionBinding[]; events: EventBinding[]; enabled: boolean
}
export interface AssemblyView {
  owner: { kind: 'DEVICE' | 'PRODUCT'; id: string }
  nodeId: string; revision: string; configuration: AssemblyConfiguration; models: ModelDocument[]
  interactions: { id: string; key: string; kind: string }[]
}
export interface DriverDescriptor {
  code: string; name: string; driverId: string; operations: string[]; connectionExample?: string; addressExample?: string
  options: { name: string; type: string; required: boolean; defaultValue?: string; description?: string; secret: boolean }[]
}
export interface Affordance { key: string; title: string; kind: 'PROPERTY' | 'ACTION' | 'EVENT'; schema: Record<string, any> }
export interface PropertySample { propertyId: string; key: string; value: unknown; rawValue: unknown; quality: string; sourceTimeMillis?: number; error?: string }
export interface Observation { id: string; sampledAt: string; sample: PropertySample }
export interface OperationRecord { id: string; requestKey: string; kind: string; key: string; state: string; input: unknown; result: unknown; createdAt: string; completedAt?: string }
