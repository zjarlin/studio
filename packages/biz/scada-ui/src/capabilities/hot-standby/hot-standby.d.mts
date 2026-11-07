// 系统冗余（白皮书 §5.4.1）的公开契约。

export const REPLICATION_STREAMS: string[]
export const NODE_ROLES: { PRIMARY: string; STANDBY: string; OFFLINE: string }

export interface StandbyStatus {
  role: string
  disconnectedSince: number | null
  streams: { stream: string; applied: number; committed: number }[]
  lag: number[]
}

export interface CatchUpPlan {
  streams: { stream: string; applied: number; committed: number; missing: number }[]
  window: number
}

export interface HotStandby {
  nodeId: string
  role(): string
  heartbeat(peer: string, at: number): void
  commit(stream: string, seq: number): number
  notice(stream: string, seq: number): number
  apply(stream: string, seq: number): number
  primaryHealthy(now: number): { offline: boolean; since: number }
  takeover(now: number): { elected: boolean; role: string; since: number | null }
  catchUpPlan(now: number): CatchUpPlan
  completeCatchUp(): void
  status(): StandbyStatus
  inSync(): boolean
}

export function createHotStandby(options?: { nodeId: string; heartbeatTimeout?: number; catchUpWindow?: number; role?: string }): HotStandby
