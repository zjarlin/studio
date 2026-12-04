export interface PlacementBox {
  x: number
  y: number
  width: number
  height: number
}

export interface PlacementSize {
  width: number
  height: number
}

export declare const PLACEMENT_GAP: number

export function freeSpotOf(options: {
  candidate: { x: number; y: number }
  size: PlacementSize
  occupied: ReadonlyArray<PlacementBox>
  scene: PlacementSize
}): { x: number; y: number }

export declare const PLACEMENT_LABEL_BOTTOM: number
export declare const PLACEMENT_LABEL_RIGHT: number
export declare const PLACEMENT_MAX_SIZE: number

/**
 * 画布装不下这个落点时，算出需要的最小画面尺寸。
 * 只放大不缩小；`grown` 为 false 表示原尺寸就够，调用方不该多发一条 resize。
 */
export function canvasForSpot(options: {
  spot: { x: number; y: number } & PlacementSize
  scene: PlacementSize
}): { width: number; height: number; grown: boolean }
