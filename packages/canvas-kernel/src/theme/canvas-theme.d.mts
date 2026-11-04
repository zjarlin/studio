export type CanvasTheme = 'dark' | 'light'
export const CANVAS_THEMES: CanvasTheme[]
export interface CanvasPalette {
  canvasBg: string
  grid: string
  label: string
  track: string
  accent: string
  highlight: string
  scrim: string
}
export function normalizeCanvasTheme(value: unknown, fallback?: CanvasTheme): CanvasTheme
export function canvasPalette(theme?: CanvasTheme): CanvasPalette
export function symbolPalette(state?: string, theme?: CanvasTheme): Record<string, string>
export function detectCanvasTheme(root?: {
  classList?: { contains(value: string): boolean }
  dataset?: { theme?: string }
}): CanvasTheme
export function watchCanvasTheme(
  listener: (theme: CanvasTheme) => void,
  root?: unknown
): () => void
