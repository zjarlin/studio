import type { DrawingScene } from './scene.mjs'
import type { SymbolState } from './catalog.mjs'
import type { VariableReading } from '../runtime/assets.mjs'
export interface DrawingObservation {
  sampledAt: string
  sample: {
    key: string
    value: unknown
    quality: string
    sourceTimeMillis?: number
  }
}
export interface DrawingReading {
  state: SymbolState
  status: 'unbound' | 'missing' | 'bad' | 'stale' | 'good'
  text?: string
  quality?: string
  sampledAt?: number
}
export function drawingReadings(
  scene: DrawingScene,
  observations: Record<string, DrawingObservation[]>,
  now?: number,
  variables?: VariableReading[]
): Record<string, DrawingReading>
