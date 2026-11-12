import type { DrawingScene } from '../scene.mjs'
import type { SymbolDefinition } from '../catalog.mjs'
import type { Equipment, EquipmentType, IndustrialScene, Vector } from '../../views/scada/text-to-3d/industrial/dsl.mjs'
export interface ConversionOptions {
  layout?: 'schematic' | 'plan'
  metersPerUnit?: number
  elevation?: number
  rack?: number
  spacing?: number
  name?: string
  defaultSizeByType?: Partial<Record<EquipmentType, Vector>>
  equipmentOverrides?: Record<string, Partial<Omit<Equipment, 'id'>>>
}
export interface ConversionResult {
  document: IndustrialScene
  warnings: string[]
  sources: Record<string, string>
}
export const DEFAULT_CONVERSION_OPTIONS: Readonly<Required<ConversionOptions>>
export const CONVERSION_OPTIONS_SCHEMA: Record<string, unknown>
export function drawingToIndustrial(scene: DrawingScene, catalog: SymbolDefinition[], options?: ConversionOptions): ConversionResult
