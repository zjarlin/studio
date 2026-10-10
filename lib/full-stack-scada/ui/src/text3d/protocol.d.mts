export type Vector = [number, number, number]
export type Shape = 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'pipe' | 'tank' | 'pump'
export interface SceneObject {
  id: string
  label: string
  kind: Shape
  position: Vector
  rotation: Vector
  size: Vector
  color: string
  points: Vector[]
  tag: string
}
export interface SceneDocument { version: 1; name: string; objects: SceneObject[] }
export const KINDS: Shape[]
export const MAX_OBJECTS: number
export const MAX_DOCUMENT_BYTES: number
export const SCENE_SCHEMA: Record<string, unknown>
export const GENERATION_INSTRUCTIONS: string
export class SceneError extends Error { code: string; detail: string }
export function validateScene(value: unknown): SceneDocument
export function parseScene(source: string): SceneDocument
export function emptyScene(): SceneDocument
export function exampleScene(): SceneDocument
