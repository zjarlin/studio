export type ShapeInputMode = 'value' | 'slider'
export type ShapeInputValueType = 'number' | 'boolean' | 'string'
export type ShapeInputDirection = 'horizontal' | 'vertical'
export interface ShapeInput {
  mode: ShapeInputMode
  valueType: ShapeInputValueType
  direction: ShapeInputDirection
  minimum?: number
  maximum?: number
  step?: number
  safeMinimum?: number
  safeMaximum?: number
  travel: number
  priority: number
  confirm: boolean
}
export const SHAPE_INPUT_MODES: ShapeInputMode[]
export const SHAPE_INPUT_TYPES: ShapeInputValueType[]
export const SHAPE_INPUT_DIRECTIONS: ShapeInputDirection[]
export function validateShapeInput(value: unknown): ShapeInput | undefined
export function normalizeShapeInputValue(value: unknown, input: ShapeInput): string | number | boolean
