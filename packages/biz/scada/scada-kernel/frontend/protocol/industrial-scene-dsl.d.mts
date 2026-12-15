export type Vector = [number, number, number]
export type EquipmentType = 'basin' | 'circular-basin' | 'tank' | 'pump' | 'blower' | 'mixer' | 'scraper' | 'motor' | 'valve' | 'filter' | 'heat-exchanger' | 'cooling-tower'
export type PortDirection = 'in' | 'out' | 'both'

export interface Media { id: string; name: string; color: string }
export interface Level { id: string; name: string; elevation: number }
export interface Site { width: number; depth: number; grid: boolean }
export interface Port { id: string; medium: string; direction: PortDirection; at: Vector; diameter: number }
export interface IndustrialShape {
  type: 'Box' | 'Sphere' | 'Cylinder' | 'Motor'
  position: Vector
  rotation: Vector
  size: Vector
  color: string
  spin: boolean
}
export type IndustrialVisual =
  | { kind: 'preset' }
  | { kind: 'glb'; modelId: string }
  | { kind: 'sfc'; shapes: IndustrialShape[]; size: Vector; running: boolean }
export interface IndustrialSymbol {
  type: EquipmentType
  size: Vector
  color: string
  visual: IndustrialVisual
  source?: string
  ports?: Omit<Port, 'medium'>[]
}
export function validateIndustrialSymbol(value: unknown): IndustrialSymbol
export interface EquipmentBinding { level?: string; running?: string; state?: string }
export interface EquipmentParams {
  fill?: number
  wall?: number
  partitions?: number
  bridge?: boolean
  scraper?: boolean
  blades?: number
  wheel?: boolean
  waterColor?: string
}
export interface Equipment {
  id: string
  type: EquipmentType
  label: string
  tag: string
  position: Vector
  rotation: number
  size: Vector
  color: string
  params: EquipmentParams
  ports: Port[]
  binding: EquipmentBinding
  symbol?: { code: string; revision: string; visual: IndustrialVisual }
}
export interface Endpoint { equipment: string; port: string }
export interface Pipeline {
  id: string
  medium: string
  label: string
  diameter: number
  from: Endpoint
  to: Endpoint
  waypoints: Vector[]
  rack?: number
}
export interface IndustrialScene {
  dsl: 'industrial-scene'
  version: 1
  name: string
  site: Site
  levels: Level[]
  media: Media[]
  equipment: Equipment[]
  pipelines: Pipeline[]
}

export const DSL_NAME: string
export const DSL_VERSION: number
export const MAX_EQUIPMENT: number
export const MAX_PIPELINES: number
export const MAX_PORTS_PER_EQUIPMENT: number
export const MAX_POINTS_PER_ROUTE: number
export const MAX_DOCUMENT_BYTES: number
export const EQUIPMENT_TYPES: EquipmentType[]
export const PORT_DIRECTIONS: PortDirection[]
export const INDUSTRIAL_SCENE_SCHEMA: Record<string, unknown>
export const GENERATION_INSTRUCTIONS: string
export class IndustrialSceneError extends Error { code: string; detail: string }
/** allowEmpty 仅用于编辑草稿（新建/本地草稿/编译）；模型输出与 CLI 保持至少一台设备。 */
export interface IndustrialValidateOptions { allowEmpty?: boolean }
export function validateIndustrialScene(value: unknown, options?: IndustrialValidateOptions): IndustrialScene
export function parseIndustrialScene(source: string, options?: IndustrialValidateOptions): IndustrialScene
export function emptyIndustrialScene(): IndustrialScene
export function exampleIndustrialScene(): IndustrialScene
export function portWorldPosition(equipment: Pick<Equipment, 'position' | 'rotation' | 'ports'>, portId: string): Vector
