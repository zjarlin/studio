import type {
  Endpoint,
  Equipment,
  EquipmentParams,
  EquipmentType,
  IndustrialScene,
  IndustrialSymbol,
  Vector
} from '@scada-kernel/protocol/industrial-scene-dsl.mjs'

export interface EquipmentPreset {
  type: EquipmentType
  labelKey: string
  tagPrefix: string
  medium: string
  size: Vector
  color: string
  params: EquipmentParams
}

export interface AddEquipmentOptions {
  symbol?: { code: string; revision: string; definition: IndustrialSymbol }
  id?: string
  label?: string
  tag?: string
}

export interface AddResult {
  scene: IndustrialScene
  id: string
}

export const EQUIPMENT_PALETTE: EquipmentPreset[]
export const PALETTE_TYPES: readonly EquipmentType[]
export const DSL_EQUIPMENT_TYPES: readonly EquipmentType[]
export function equipmentPreset(type: EquipmentType): EquipmentPreset
export function nextEntityId(scene: IndustrialScene, base: string): string
export function addEquipment(scene: IndustrialScene, type: EquipmentType, options?: AddEquipmentOptions): AddResult
export function duplicateEquipment(scene: IndustrialScene, id: string, options?: AddEquipmentOptions): AddResult
export function removeEquipment(scene: IndustrialScene, id: string): IndustrialScene
export function connectPorts(scene: IndustrialScene, from: Endpoint, to: Endpoint): AddResult
export function removePipeline(scene: IndustrialScene, id: string): IndustrialScene
export function findPlacement(scene: IndustrialScene, size: Vector, origin?: Vector): Vector
