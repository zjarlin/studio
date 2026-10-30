export type ScadaTheme = 'dark' | 'light'
export const SCADA_THEMES: ScadaTheme[]
export interface CanvasPalette {
  canvasBg: string
  grid: string
  label: string
  track: string
  accent: string
  highlight: string
  scrim: string
}
export function normalizeScadaTheme(value: unknown, fallback?: ScadaTheme): ScadaTheme
export function canvasPalette(theme?: ScadaTheme): CanvasPalette
export function symbolPalette(state?: string, theme?: ScadaTheme): Record<string, string>
export function detectScadaTheme(root?: { classList?: { contains(value: string): boolean } }): ScadaTheme
export function watchScadaTheme(
  listener: (theme: ScadaTheme) => void,
  root?: unknown
): () => void
