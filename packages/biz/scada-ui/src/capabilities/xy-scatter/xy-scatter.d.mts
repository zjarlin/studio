export interface XYPoint {
  t: number
  v: number | null
}

export interface XYDomain {
  min: number
  max: number
}

export interface XYScale {
  xDomain: XYDomain
  yDomain: XYDomain
  width: number
  height: number
  pad: number
  dashed?: boolean
}

export const MARKER_SHAPES: { value: string; label: string }[]
export function buildPairs(
  xPoints: readonly XYPoint[],
  yPoints: readonly XYPoint[]
): { t: number; x: number; y: number }[]
export function xyDomain(
  pairs: readonly { t: number; x: number; y: number }[],
  axis: 'x' | 'y'
): XYDomain
export function scale(value: number, domain: XYDomain, size: number, pad: number): number
export function xyPath(
  pairs: readonly { t: number; x: number; y: number }[],
  scale: XYScale
): string
export function nearestMarkers(
  pairs: readonly { t: number; x: number; y: number }[],
  reference: { x?: number; y?: number } | null,
  count: number
): { t: number; x: number; y: number }[]
export function markerSymbol(
  shape: string,
  cx: number,
  cy: number,
  radius: number
): { type: string; [key: string]: unknown }
