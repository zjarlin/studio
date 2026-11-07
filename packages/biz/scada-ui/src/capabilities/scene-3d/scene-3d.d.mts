// 3D 组件（白皮书 §5.7.3）的公开契约。

export const CAMERA_MODES: { ORBIT: string; FIRST_PERSON: string; THIRD_PERSON: string }
export const SUBMODEL_ANIMATIONS: { MOVE: string; ROTATE: string; SCALE: string; BLINK: string }
export const CRUISE_KINDS: { WAYPOINT: string; TRAJECTORY: string }
export const WORLD_FEATURES: string[]

export interface World3D {
  view: { mode: string; distance: number; target: number[] }
  lighting: { ambient: number; directional: number }
  ground: { visible: boolean; grid: boolean }
  panel: { visible: boolean; template: string | null }
  features: string[]
}

export function defineWorld(input?: Partial<World3D> & { features?: string[]; panelTemplate?: string }): World3D

export interface SubModel {
  id: string
  model: string
  position: number[]
  rotation: number[]
  scale: number[]
  animations: { kind: string; [key: string]: unknown }[]
}

export function defineSubModel(input: { id: string; model?: string; position?: number[]; rotation?: number[]; scale?: number[]; animations?: { kind: string; [key: string]: unknown }[] }): SubModel

export interface Cruise {
  kind: string
  points: number[][]
  dwellMillis: number
  durationMillis: number
}

export function defineCruise(input: { kind: string; points: number[][]; dwellMillis?: number; durationMillis?: number }): Cruise
export function cameraTransform(world: World3D, mode: string, options?: { angle?: number; distance?: number; elevation?: number; target?: number[]; eye?: number[]; offset?: number[] }): { mode: string; eye: number[]; target: number[]; up: number[] }
export function advanceCruise(cruise: Cruise, elapsedMillis: number): { done: boolean; index: number; position: number[] }
export function advanceAnimation(animation: { kind: string; [key: string]: unknown }, elapsedMillis: number): { kind: string; [key: string]: unknown }
