import type { DrawingNode, DrawingShape, DrawingScene } from '../scene.mjs'
export interface DataPort {
  id: string
  dataType: string
  direction: 'input' | 'output'
  x: number
  y: number
}
export const FBD_BLOCKS: Record<string, { inputs: Record<string, string>; output: string }>
export function blockType(node?: DrawingNode | DrawingShape): string | undefined
export function dataPorts(node: DrawingNode | DrawingShape): DataPort[]
export function validateDataGraph(scene: DrawingScene): void
