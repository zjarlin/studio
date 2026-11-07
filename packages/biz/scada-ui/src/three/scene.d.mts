// 3D 场景与控制模式（白皮书 §5.7.3）的公开契约。

export const CONTROL_TYPES: {
  ORBIT: 0
  FIRST_PERSON: 1
  RESET: 2
  THIRD_PERSON: 3
  CRUISE_FOLLOW: 4
}

export interface ControlTypeMeta {
  controlType: number
  label: string
  cameraMode: string | null
  engineModule: string | null
  keepsCharacter: boolean
}

export function resolveControlType(value: number): ControlTypeMeta

export const CHARACTER_DEFAULTS: Readonly<{
  characterPath: string
  thirdPersonPosition: number[]
  runSpeed: number
  walkSpeed: number
  turnLerp: number
  animationTimeScale: number
}>
export const FIRST_PERSON_DEFAULTS: Readonly<{ pointerSpeed: number; sensitivity: number; eulerOrder: string }>

export interface Character {
  characterPath: string | null
  thirdPersonPosition: number[]
  runSpeed: number
  walkSpeed: number
  turnLerp: number
  animationTimeScale: number
}

export function defineCharacter(input?: Partial<Character>): Character
export function switchControlType(from: number, to: number): {
  from: number
  to: number
  changed: boolean
  applyControl: boolean
  releaseCharacter: boolean
  attachCharacter: boolean
  resetCamera: boolean
}
export function thirdPersonIntent(keys?: { w?: boolean; a?: boolean; s?: boolean; d?: boolean; shift?: boolean }): {
  moving: boolean
  running: boolean
  heading: number
  idle: boolean
}

export const WORLD_PERSIST_KEYS: readonly string[]
export function normalizeWorldPersist(input?: Record<string, unknown>): Record<string, unknown>
