export interface ClampInput {
  x: number
  y: number
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
  gutter?: number
}

export function clampToViewport(input: ClampInput): { left: number; top: number }
