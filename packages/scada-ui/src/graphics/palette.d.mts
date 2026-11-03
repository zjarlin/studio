export interface PaletteEntry {
  code: string
  label: string
}

export interface PaletteGroup {
  name: string
  entries: PaletteEntry[]
  total: number
}
