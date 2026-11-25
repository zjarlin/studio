import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import type { Equipment, EquipmentType, IndustrialScene, Vector } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'
import type { SymbolDefinition } from '@studio/common/components/canvas-kernel/frontend/catalog/catalog.mjs'
export interface ConversionOptions {
    layout?: 'schematic' | 'plan'
    metersPerUnit?: number
    elevation?: number
    rack?: number
    spacing?: number
    name?: string
    defaultSizeByType?: Partial<Record<EquipmentType, Vector>>
    equipmentOverrides?: Record<string, Partial<Omit<Equipment, 'id'>>>
    /**
     * 图元 code → 3D 设备族。只覆盖需要改的那几条；未列出的沿用默认表。
     * 取值必须是 DSL 里真实存在的设备类型，否则转换直接抛错。
     */
    symbolMapping?: Partial<Record<string, EquipmentType>>
}
export interface ConversionResult {
    document: IndustrialScene
    warnings: string[]
    sources: Record<string, string>
}
export const SYMBOL_EQUIPMENT_TYPES: Readonly<Record<string, EquipmentType>>
export const DEFAULT_CONVERSION_OPTIONS: Readonly<Required<ConversionOptions>>
export const CONVERSION_OPTIONS_SCHEMA: Record<string, unknown>
export function drawingToIndustrial(scene: DrawingScene, catalog: SymbolDefinition[], options?: ConversionOptions): ConversionResult
