// 数据服务能力（白皮书 §5.5.2）的公开契约。

export const SERVICE_CLASSES: { STANDARD: string; HIGH_SPEED: string }

export interface DataService {
  code: string
  label: string
  serviceClass: string
  adapted: boolean
  protocol: string
  secure: boolean
  transport: string
  proprietary?: boolean
  requiresToken: boolean
}

export const DATA_SERVICES: DataService[]

export function servicesOf(serviceClass: string): DataService[]
export function standardServices(): DataService[]
export function highSpeedServices(): DataService[]
export function describeService(code: string): DataService | null

export interface RestEndpoint {
  service: string
  method: string
  path: string
  query: string
  url: string
}

export function buildRestEndpoint(resource: string, options?: { basePath?: string; prefix?: string; params?: Record<string, unknown> }): RestEndpoint
export function selectService(requirement?: { standard?: boolean; speed?: boolean; confidential?: boolean; adapted?: boolean }): { service: string; reason: string }
export function authorizeService(code: string, credential?: { token?: string; allowedTokens?: string[] }): { allowed: boolean; reason: string }
export function capabilitySummary(): Record<string, { serviceClass: string; adapted: boolean; secure: boolean }>
