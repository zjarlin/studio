import type { SymbolChart } from '../catalog/catalog.mjs'
import type { SymbolPart } from '../catalog/catalog.mjs'

export const CHART_COLORS: string[]
export const CHART_TEXT: string
export const CHART_VALUE: string
export const CHART_GRID: string
export const CHART_TRACK: string
export const CHART_KINDS: readonly string[]

export function chartColor(index: number): string
export function formatChartValue(value: unknown, decimals?: number): string
export function normalizeSeries(
  data: unknown,
  maximum?: number
): { x: number; y: number }[]
export function normalizeCategories(data: unknown): { label: string; value: number }[]
/** 白名单校验；只接受可序列化的展示参数与示例数据。 */
export function normalizeChartSpec(value: unknown): SymbolChart
/** 声明 + 尺寸 + 运行数据 → 标准 SVG。 */
export function chartSymbolSvg(
  spec: SymbolChart | undefined,
  width?: number,
  height?: number,
  data?: unknown
): string
/** 声明 + 尺寸 + 运行数据 → 图元部件；省略数据时用图元自带示例数据。 */
export function chartSymbolParts(
  spec: SymbolChart | undefined,
  width?: number,
  height?: number,
  data?: unknown
): SymbolPart[]
