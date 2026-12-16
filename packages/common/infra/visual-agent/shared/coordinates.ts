/** 屏幕坐标的校验、钳制和归一化转换。 */

/** 归一化坐标的最大值，x/y 的有效范围为 0..1000。 */
export const COORDINATE_MAX = 1000

export interface ScreenSize {
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

export type ScreenSizeLike = ScreenSize | readonly [number, number]

function finiteNumber(value: unknown, name: string): number {
  if (typeof value === "boolean" || value === null || value === "") {
    throw new TypeError(`${name} must be a finite number`)
  }
  const result = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(result)) {
    throw new TypeError(`${name} must be a finite number`)
  }
  return result
}

function positiveInteger(value: unknown, name: string): number {
  const result = finiteNumber(value, name)
  if (!Number.isInteger(result) || result <= 0) {
    throw new RangeError(`${name} must be a positive integer`)
  }
  return result
}

/** 校验并复制屏幕尺寸，避免调用方在转换过程中修改尺寸对象。 */
export function validateScreenSize(size: ScreenSizeLike): ScreenSize {
  if (Array.isArray(size)) {
    if (size.length !== 2) throw new TypeError("screen size tuple must contain width and height")
    return { width: positiveInteger(size[0], "screen width"), height: positiveInteger(size[1], "screen height") }
  }
  if (typeof size !== "object" || size === null) {
    throw new TypeError("screen size must be an object or [width, height] tuple")
  }
  const candidate = size as Partial<ScreenSize>
  return {
    width: positiveInteger(candidate.width, "screen width"),
    height: positiveInteger(candidate.height, "screen height"),
  }
}

/** 与 validateScreenSize 相同，但名称更适合断言式调用。 */
export const assertScreenSize = validateScreenSize

/** 将数值钳制到闭区间 [min, max]。 */
export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max) || min > max) {
    throw new RangeError("clamp arguments must be finite and min must not exceed max")
  }
  return Math.max(min, Math.min(max, value))
}

/** 校验并钳制一个 0..1000 的归一化坐标。 */
export function normalizeCoordinate(value: unknown, name = "coordinate"): number {
  return clamp(finiteNumber(value, name), 0, COORDINATE_MAX)
}

/** 校验并钳制归一化点。 */
export function normalizePoint(point: Point): Point {
  if (typeof point !== "object" || point === null) throw new TypeError("point must be an object")
  return {
    x: normalizeCoordinate(point.x, "point.x"),
    y: normalizeCoordinate(point.y, "point.y"),
  }
}

/** 校验并钳制像素点到屏幕的有效像素范围。 */
export function clampPixelPoint(point: Point, size: ScreenSizeLike): Point {
  const screen = validateScreenSize(size)
  if (typeof point !== "object" || point === null) throw new TypeError("point must be an object")
  return {
    x: clamp(finiteNumber(point.x, "point.x"), 0, screen.width - 1),
    y: clamp(finiteNumber(point.y, "point.y"), 0, screen.height - 1),
  }
}

/** 将 0..1000 的归一化点转换成屏幕像素点。坐标映射包含屏幕两端。 */
export function normalizedPointToPixel(point: Point, size: ScreenSizeLike): Point {
  const normalized = normalizePoint(point)
  const screen = validateScreenSize(size)
  return {
    x: Math.round(normalized.x * (screen.width - 1) / COORDINATE_MAX),
    y: Math.round(normalized.y * (screen.height - 1) / COORDINATE_MAX),
  }
}

/** 将屏幕像素点转换成 0..1000 的归一化点。 */
export function pixelPointToNormalized(point: Point, size: ScreenSizeLike): Point {
  const screen = validateScreenSize(size)
  const pixel = clampPixelPoint(point, screen)
  return {
    x: Math.round(pixel.x * COORDINATE_MAX / (screen.width - 1 || 1)),
    y: Math.round(pixel.y * COORDINATE_MAX / (screen.height - 1 || 1)),
  }
}

/** 便于调用方使用的同义 API。 */
export const toPixelPoint = normalizedPointToPixel
export const toNormalizedPoint = pixelPointToNormalized
export const coordinateToPixel = (value: unknown, extent: number): number =>
  normalizedPointToPixel({ x: normalizeCoordinate(value), y: 0 }, { width: extent, height: 1 }).x
export const pixelToCoordinate = (value: unknown, extent: number): number =>
  pixelPointToNormalized({ x: finiteNumber(value, "pixel coordinate"), y: 0 }, { width: extent, height: 1 }).x
