// 不间断运行 / 在线配置（白皮书 §5.2.1）的公开契约。

export const CONFIG_ENTITIES: string[]
export const CHANGE_OPERATIONS: string[]

export interface ConfigChange {
  id: number
  entity: string
  key: string
  targetId: string
  operation: string
  payload: unknown
  submittedAt: number
  deadline: number
  appliedAt: number | null
}

export interface ConfigView {
  revision: number
  payload: unknown
  deleted: boolean
  exists?: boolean
}

export interface ConfigAvailability {
  collection: boolean
  client: boolean
  external: boolean
  serviceRestarts: number
}

export interface OnlineConfig {
  submit(entity: string, id: string, operation: string, payload?: unknown): { changeId: number; deadline: number }
  applyDue(now?: number): ConfigChange[]
  hasPending(): boolean
  overdue(now?: number): ConfigChange[]
  config(entity: string, id: string): ConfigView
  revisions(): Record<string, number>
  changedSince(watched?: Record<string, number>): { changed: boolean; revisions: Record<string, number> }
  availability(): ConfigAvailability
  recordRestart(): void
  status(): { pending: number; applied: number; effectiveWindowMillis: number; serviceRestarts: number }
}

export function createOnlineConfig(options?: { effectiveWindowMillis?: number; clock?: () => number }): OnlineConfig
export function validateBatch(changes: { entity: string; operation: string; id: string }[]): boolean
