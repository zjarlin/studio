// 物联接口能力（白皮书 §5.5.3）的公开契约。

export const IOT_BROKERS: { code: string; label: string; kind: string; defaultPort: number; tlsPort: number }[]
export const SOCKET_ROLES: { code: string; transport: string; role: string }[]

export interface EndpointConfig {
  protocol: string
  role: string
  host?: string
  port?: number
  tls?: boolean
  topic?: string
}

export interface NormalizedEndpoint {
  protocol: string
  role: string
  host: string
  port: number
  tls: boolean
  topic?: string
  transport?: string
}

export function validateEndpoint(config: EndpointConfig): NormalizedEndpoint
export function buildJson(payload: unknown): string
export function parseJson(text: string): unknown
export function buildXml(root: string, payload: unknown): string
export function parseXml(text: string): Record<string, unknown>
export function decodeXmlValue(value: unknown): unknown
