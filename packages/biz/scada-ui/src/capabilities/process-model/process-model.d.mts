// 多进程/多线程机制（白皮书 §5.2.2）的公开契约。

export const PROCESS_KINDS: Record<string, string>
export const PROCESS_STATES: Record<string, string>

export interface ThreadSnapshot {
  id: string
  busy: boolean
  failed: boolean
}

export interface ProcessSnapshot {
  kind: string
  addressSpace?: string
  state: string
  restarts: number
  threads: ThreadSnapshot[]
  lastFault?: { scope: string; threadId?: string; at: number } | null
}

export interface ProcessModel {
  start(kind: string, threads?: number): ProcessSnapshot
  stop(kind: string): ProcessSnapshot
  threadFault(kind: string, threadId: string): { isolated: boolean; process: ProcessSnapshot }
  processFault(kind: string): { isolated: boolean; affected: string[] }
  supervise(kind: string): { restarted: boolean; reason: string; process: ProcessSnapshot }
  dispatch(kind: string, task?: unknown): { threadId: string | null; accepted: boolean; reason?: string }
  release(kind: string, threadId: string): ProcessSnapshot
  status(): ProcessSnapshot[]
  available(): string[]
  events(): { at: number; type: string; kind: string; detail: unknown }[]
}

export function createProcessModel(options?: { maxRestarts?: number; clock?: () => number }): ProcessModel
export function otherProcessesHealthy(processes: Map<string, ProcessSnapshot>, kind: string): boolean
export function validateTopology(topology: { kind: string; threads?: number; addressSpace?: string }[]): boolean
