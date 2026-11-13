import type { DrawingScene } from '../graphics/scene.mjs'
import type { IndustrialScene } from '../views/scada/text-to-3d/industrial/dsl.mjs'

export const ASSET_LIMIT_BYTES: number
export const INDUSTRIAL_HINT_BYTES: number

export interface ScreenContentWithDrawing {
  [key: string]: unknown
  type?: string
  name?: string
  profile?: Record<string, unknown>
  scadaDrawing?: DrawingScene
  industrialScene?: IndustrialScene
}

export function byteSize(value: unknown): number

export function applyIndustrialScene<
  T extends { industrialScene?: IndustrialScene }
>(content: T, industrialScene?: IndustrialScene | null): T

export function withDrawingContent(
  content: Record<string, unknown> | undefined,
  document: DrawingScene,
  options?: { name?: string; industrialScene?: IndustrialScene | null }
): ScreenContentWithDrawing

export interface ContentMeasurement {
  total: number
  scene: number
  overLimit: boolean
  overHint: boolean
}

export function measureContent(content: { industrialScene?: unknown } | undefined): ContentMeasurement
