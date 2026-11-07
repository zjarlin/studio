// 3D 内置面板（白皮书 §5.7.3）的公开契约。

export const PANEL_FIELDS: Readonly<Record<string, string>>

export interface Panel {
  attach: string
  winname: string
  wintitle: string
  paneltype: string
  win: string
  url: string
  taglist: string[]
  x: number
  y: number
  z: number
  width: number
  height: number
  show: boolean
  vals: Record<string, unknown>
  templatename: string
  contentsize: number
  marginTop: number
  titleSize: number
}

export const PANEL_DEFAULTS: Readonly<Partial<Panel>>
export function definePanel(input: Partial<Panel> & { attach: string }): Panel
export function applySetPanel(panels: Panel[], panel: Partial<Panel> & { attach: string }): Panel[]
export function applySetPanels(panels: Panel[], panelList: Partial<Panel>[]): Panel[]
export function applyPanelData(panels: Panel[], panelData: { attach: string; vals: Record<string, unknown> }[]): Panel[]
export function applyPanelVisibility(panels: Panel[], attaches: string[], show: boolean): Panel[]
export function visiblePanels(panels: Panel[]): Panel[]
export function panelInitPos(worldPosition: number[], size: number[]): number[]
export function panelOffset(panel: Panel, worldPosition: number[]): { attach: string; offset: number[] }
