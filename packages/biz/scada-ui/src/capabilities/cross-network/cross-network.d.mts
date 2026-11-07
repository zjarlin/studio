// 跨网连接（白皮书 §5.4.2）的公开契约。

export const CONNECTION_METHODS: { DIRECT: string; REVERSE: string; PASSTHROUGH: string }

export interface Endpoint {
  id: string
  role?: string
  fixedIp?: boolean
  behindNat?: boolean
  isolated?: boolean
  canListen?: boolean
}

export interface ConnectionPlan {
  method: string
  reason: string
  listener: string | null
  dialer: string[]
  relay: string | null
  channel: string
}

export function defineEndpoint(input: Partial<Endpoint> & { id: string }): Endpoint
export function selectMethod(a: Endpoint, b: Endpoint): { method: string; reason: string }
export function planConnection(
  provider: Partial<Endpoint> & { id: string },
  consumer: Partial<Endpoint> & { id: string },
  options?: { relay?: Partial<Endpoint> & { id: string }; rendezvous?: Partial<Endpoint> & { id: string } }
): ConnectionPlan
export function validatePlan(plan: ConnectionPlan): boolean
