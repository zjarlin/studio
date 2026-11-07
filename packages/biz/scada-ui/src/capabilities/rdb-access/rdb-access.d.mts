// 关系库交互能力（白皮书 §5.5.4）的公开契约。

export const CONNECTIONS: { code: string; label: string; defaultPort: number | null; driver: string }[]
export const COMM_TYPES: { SYNC: string; ASYNC: string }
export const SCRIPT_SCOPES: { DATABASE: string; CLIENT_GLOBAL: string; WINDOW: string; COMPONENT: string }
export const TRIGGER_KINDS: { ONCE: string; PERIODIC: string; CONDITIONAL: string; SCHEDULED: string }

export interface ConnectionDescription {
  connection: string
  driver: string
  host: string
  port: number | null
  database: string
  url: string
}

export function buildConnection(config: {
  connection: string
  host?: string
  port?: number
  database: string
  user?: string
  options?: Record<string, unknown>
}): ConnectionDescription

export function validateCommType(type: string): string

export interface RdbQuery {
  connection: ConnectionDescription
  sql: string
  commType: string
  scope: string
}

export function buildQuery(
  request: { sql: string; commType?: string; scope?: string },
  config: { connection: string; host?: string; port?: number; database: string; user?: string; options?: Record<string, unknown> }
): RdbQuery

export function evaluateTrigger(
  trigger: { kind: string; intervalMillis?: number; condition?: string; atMillis?: number },
  state?: Record<string, unknown>,
  context?: { now?: number; conditionResult?: boolean }
): { fire: boolean; state: Record<string, unknown> }

export function evaluateTriggers(
  triggers: { kind: string; intervalMillis?: number; atMillis?: number }[],
  states?: Record<number, Record<string, unknown>>,
  context?: { now?: number; conditionResult?: boolean }
): { fired: { index: number; trigger: unknown }[]; states: Record<number, Record<string, unknown>> }
