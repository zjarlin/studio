// 流媒体平台（白皮书 §5.7.5）的公开契约。

export const STREAM_PROTOCOLS: { code: string; label: string; transport: string; latency: string; note: string }[]
export const VIDEO_COMPONENTS: { code: string; label: string; vendor: string | null; protocols: string[]; capabilities: string[] }[]
export const PANEL_CAPABILITIES: string[]
export const PTZ_ACTIONS: string[]
export const STREAM_STATES: { IDLE: string; LIVE: string; PAUSED: string; STOPPED: string }

export function listProtocols(): { code: string; label: string; transport: string; latency: string; note: string }[]
export function describeProtocol(code: string): { code: string; label: string; transport: string; latency: string; note: string } | null
export function componentCapabilities(code: string): { code: string; capabilities: string[]; protocols: string[] }

export interface StreamDefinition {
  id?: string
  component?: string
  protocol: string
  cameraId: string
  ptz?: boolean
  audio?: boolean
  recording?: boolean
}

export interface StreamSession {
  play(): { state: string; changed: boolean }
  pause(): { state: string; changed: boolean }
  resume(): { state: string; changed: boolean }
  stop(): { state: string; changed: boolean }
  ptzControl(action: string): { action: string; state: string }
  split(rows: number, columns: number, index?: number): { rows: number; columns: number; index: number }
  snapshot(at?: number): { at: number; streamId: string }
  record(on?: boolean, at?: number): { recording: boolean; startAt: number; endAt?: number }
  talkback(on?: boolean): { talking: boolean }
  status(): {
    streamId: string
    component: string
    state: string
    layout: { rows: number; columns: number; index: number }
    ptz: string | null
    snapshots: number
    recordings: { startAt: number; endAt: number | null }[]
  }
  events(): { at: number; type: string; detail: unknown }[]
}

export function buildStream(config: StreamDefinition): { id: string; component: string; protocol: string; cameraId: string; ptz: boolean; audio: boolean; recording: boolean }
export function createStreamSession(stream: { id: string; component?: string }, options?: { now?: () => number }): StreamSession
