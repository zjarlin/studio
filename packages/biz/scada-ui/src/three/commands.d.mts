// 3D 命令协议（白皮书 §5.7.3）的公开契约。

export const COMMAND_TYPES: {
  PLAY_ANIMA: 3
  STOP_ANIMA: 4
  SELECT_COMPONENT: 5
  UNSELECT_COMPONENT: 6
  SET_SCENE: 11
  SET_SCENE_SMOOTH: 12
  SET_SCENE_FIRST: 13
  WALK_PAUSE: 14
  WALK_RESUME: 15
  WALK_STOP: 16
  SET_PANEL: 18
  SET_PANELS: 19
  CHANGE_PANEL_DATA: 22
  SHOW_ALL_PANELS: 24
  HIDE_ALL_PANELS: 25
  SET_VISIBLE: 31
  PLAY_HISTORY: 32
  CHANGE_CONTROL_TYPE: 35
  ALL_ACTIONS: 36
  ALL_INIT: 37
}

export const EXEC_TYPES: { GET_SCENE_INFO: 10; GET_PANEL_INIT_POS: 20 }

export interface AllInit {
  modelPath: string
  showGrid: boolean
  bgColor: string
  bgImage: string
  showHelper: boolean
  light: number[]
  ground: { show: boolean; size: number[] }
  shadow: boolean
  onlyAboveGround: boolean
  far: number
  controlType: number
  characterPath: string | null
  thirdPersonPosition: number[]
}

export const ALL_INIT_DEFAULTS: Readonly<AllInit>
export const VECTOR_KEYS: string[]

export function commandName(type: number): string | null
export function execName(type: number): string | null
/** 归一化后的命令：`command` 为命令名，其余字段来自载荷。 */
export interface NormalizedCommand {
  type: number
  command: string
  [key: string]: unknown
}

export function normalizeCommand(command: { type: number; [key: string]: unknown }): NormalizedCommand
export function normalizeExecCommand(command: { type: number; [key: string]: unknown }): NormalizedCommand
export function dispatchCommand(command: { type: number; [key: string]: unknown }): { type: number; command: string; actions: string[]; payload: NormalizedCommand }
export function normalizeAllInit(input?: Partial<AllInit>): AllInit
export function encodeCommand(command: { type: number; [key: string]: unknown }): string
export function decodeCommand(text: string): NormalizedCommand
