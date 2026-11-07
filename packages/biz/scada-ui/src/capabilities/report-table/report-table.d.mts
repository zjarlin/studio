export interface MergeRange {
  rowStart: number
  rowEnd: number
  colStart: number
  colEnd: number
}

export interface MergeSpan {
  hidden: boolean
  rowSpan?: number
  colSpan?: number
}

export interface TableCell {
  value?: unknown
  variable?: string
  expression?: string
  format?: string
  enumDictionary?: { value: unknown; label: string }[]
}

export interface RenderContext {
  variables?: Record<string, unknown>
  dictionary?: { value: unknown; label: string }[]
  format?: string
  merges?: MergeRange[]
}

export const CELL_FORMATS: { value: string; label: string }[]
export const REPORT_FUNCTIONS: Record<string, (values: unknown[]) => unknown>
export function formatCell(value: unknown, format?: string): string
export function enumLabel(value: unknown, dictionary?: { value: unknown; label: string }[]): string
export function normalizeMerge(merge: MergeRange): MergeRange
export function mergeCells(merges: readonly MergeRange[], candidate: MergeRange): MergeRange[]
export function unmergeCells(merges: readonly MergeRange[], row: number, col: number): MergeRange[]
export function mergeSpan(merges: readonly MergeRange[], row: number, col: number): MergeSpan
export function parseExpression(text: string): { name: string; args: string[] } | null
export function parseCellRef(ref: string): { row: number; col: number } | null
export function expandRange(range: string): { row: number; col: number }[]
export function resolveCellValue(cell: TableCell, variables?: Record<string, unknown>): unknown
export function renderCell(cell: TableCell, context?: RenderContext): string
export function evaluateExpression(
  text: string,
  grid: readonly (readonly TableCell[])[],
  options?: RenderContext
): string | number
export function renderTable(
  grid: readonly (readonly TableCell[])[],
  options?: RenderContext
): string[][]
