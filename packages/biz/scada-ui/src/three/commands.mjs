// 3D 命令协议（白皮书 §5.7.3）：按 RealSCADA `ShapeWebThree`/`RWebThree` 逆向结果实现
// `doCommand`/`execCommand` 的 type 分派，以及 `allInit`/`allActions` 载荷校验。
// 纯函数内核：只做命令建模、校验与分派，不接触 DOM、真实 3D 引擎与后端。
//
// 证据：/opt/realscada-target/refs/3d-contract.md（逆向自 ShapeWebThree.dll 与随包
// web3d/ 应用），命令号与字段名与原实现逐字一致，便于与既有画面资产互操作。

/**
 * `doCommand` 命令号。数值取自随包 Three.js 应用 `CanvasWrap` 的 switch 分派。
 */
export const COMMAND_TYPES = {
  PLAY_ANIMA: 3,
  STOP_ANIMA: 4,
  SELECT_COMPONENT: 5,
  UNSELECT_COMPONENT: 6,
  SET_SCENE: 11,
  SET_SCENE_SMOOTH: 12,
  SET_SCENE_FIRST: 13,
  WALK_PAUSE: 14,
  WALK_RESUME: 15,
  WALK_STOP: 16,
  SET_PANEL: 18,
  SET_PANELS: 19,
  CHANGE_PANEL_DATA: 22,
  SHOW_ALL_PANELS: 24,
  HIDE_ALL_PANELS: 25,
  SET_VISIBLE: 31,
  PLAY_HISTORY: 32,
  CHANGE_CONTROL_TYPE: 35,
  ALL_ACTIONS: 36,
  ALL_INIT: 37
}

/** `execCommand` 命令号（有返回值）。 */
export const EXEC_TYPES = {
  GET_SCENE_INFO: 10,
  GET_PANEL_INIT_POS: 20
}

const TYPE_TO_NAME = new Map(Object.entries(COMMAND_TYPES).map(([name, type]) => [type, name]))
const EXEC_TO_NAME = new Map(Object.entries(EXEC_TYPES).map(([name, type]) => [type, name]))

/** 命令号 → 名称；未知命令号返回 null（调用方据此拒绝，而不是静默丢弃）。 */
export function commandName(type) {
  return TYPE_TO_NAME.get(Number(type)) ?? null
}

/** exec 命令号 → 名称；未知返回 null。 */
export function execName(type) {
  return EXEC_TO_NAME.get(Number(type)) ?? null
}

const VECTOR_KEYS = ['position', 'controlTarget']

/**
 * 校验并归一化一条 `doCommand` 命令。
 * 未知 type、缺失必填字段、字段类型不符都抛错——与原实现的 console.error 不同，
 * 内核选择显式失败，避免画面静默不生效。
 * @param command { type, ...payload }
 */
export function normalizeCommand(command) {
  const type = Number(command?.type)
  const commandLabel = commandName(type)
  if (commandLabel === null) throw new Error(`未知 3D 命令：${command?.type}`)
  const payload = command ?? {}
  switch (commandLabel) {
    case 'PLAY_ANIMA':
    case 'STOP_ANIMA':
      return { type, command: commandLabel, names: requireNameList(payload.names, '动画名称') }
    case 'SELECT_COMPONENT':
      // 归一化幂等：同时接受线上字段 name 与归一化字段 component。
      return { type, command: commandLabel, component: requireText(payload.component ?? payload.name, '选择模型缺少名称'), moveCamera: Boolean(payload.moveCamera) }
    case 'UNSELECT_COMPONENT':
    case 'WALK_PAUSE':
    case 'WALK_RESUME':
    case 'WALK_STOP':
      return { type, command: commandLabel }
    case 'SET_SCENE':
    case 'SET_SCENE_FIRST':
      return { type, command: commandLabel, position: requireVector(payload.position, '相机位置'), controlTarget: requireVector(payload.controlTarget, '相机目标') }
    case 'SET_SCENE_SMOOTH':
      return {
        type,
        command: commandLabel,
        position: requireVector(payload.position, '相机位置'),
        controlTarget: requireVector(payload.controlTarget, '相机目标'),
        // 原实现默认 1000ms。
        duration: positiveOr(payload.duration ?? 1000, '平滑时长')
      }
    case 'SET_PANEL':
      return { type, command: commandLabel, panel: requireText(payload.panel, '面板缺少定义') }
    case 'SET_PANELS':
      if (!Array.isArray(payload.panelList)) throw new Error('setPanels 的 panelList 必须是数组')
      return { type, command: commandLabel, panelList: payload.panelList.slice() }
    case 'CHANGE_PANEL_DATA':
      if (!Array.isArray(payload.panelData)) throw new Error('changePanelData 的 panelData 必须是数组')
      return { type, command: commandLabel, panelData: payload.panelData.slice() }
    case 'SHOW_ALL_PANELS':
    case 'HIDE_ALL_PANELS':
      return { type, command: commandLabel, attach: requireNameList(payload.attach ?? [], '面板挂载点', { allowEmpty: true }) }
    case 'SET_VISIBLE':
      return { type, command: commandLabel, names: requireNameList(payload.names, '模型名称'), visible: Boolean(payload.visible) }
    case 'PLAY_HISTORY':
      if (!Array.isArray(payload.list)) throw new Error('playHistory 的 list 必须是数组')
      return { type, command: commandLabel, list: payload.list.map((point) => requireVector(point, '轨迹点')) }
    case 'CHANGE_CONTROL_TYPE':
      return { type, command: commandLabel, control: Number(payload.control), position: requireVector(payload.position, '角色初始位置'), characterPath: payload.characterPath ?? null }
    case 'ALL_ACTIONS':
      return { type, command: commandLabel, allActions: requireObject(payload.allActions, 'allActions') }
    case 'ALL_INIT':
      return { type, command: commandLabel, allInit: requireObject(payload.allInit, 'allInit') }
    default:
      throw new Error(`未实现的 3D 命令：${commandLabel}`)
  }
}

/** 校验并归一化一条 `execCommand`（需要返回值的命令）。 */
export function normalizeExecCommand(command) {
  const type = Number(command?.type)
  const commandLabel = execName(type)
  if (commandLabel === null) throw new Error(`未知 3D exec 命令：${command?.type}`)
  switch (commandLabel) {
    case 'GET_SCENE_INFO':
      return { type, command: commandLabel }
    case 'GET_PANEL_INIT_POS':
      // attach 即面板挂载的模型名（原实现 getPanelInitPos(name)）。
      return { type, command: commandLabel, attach: requireText(command?.attach ?? command?.name, 'getPanelInitPos 缺少挂载点名称') }
    default:
      throw new Error(`未实现的 3D exec 命令：${commandLabel}`)
  }
}

/**
 * 建模一次 doCommand 分派结果：把命令折叠为可由宿主执行的等价动作列表。
 * 与 Three.js 应用一一对应，宿主（浏览器或桌面 sidecar）据此调用真实引擎。
 * @returns { type, command, actions: string[], payload }
 */
export function dispatchCommand(command) {
  const normalized = normalizeCommand(command)
  return { type: normalized.type, command: normalized.command, actions: [normalized.command], payload: normalized }
}

/** `allInit` 默认值：取自随包应用状态（`CanvasWrap` 初始 state）。 */
export const ALL_INIT_DEFAULTS = Object.freeze({
  modelPath: '',
  showGrid: false,
  bgColor: '#FFF',
  bgImage: '',
  showHelper: true,
  light: [0.4, 0.4],
  ground: { show: true, size: [50, 50] },
  shadow: false,
  onlyAboveGround: false,
  far: 2000,
  controlType: 1,
  characterPath: 'image/Xbot.glb',
  thirdPersonPosition: [0, 0, 25]
})

const ALL_INIT_KEYS = new Set(Object.keys(ALL_INIT_DEFAULTS))

/**
 * 校验 `allInit` 载荷：未知字段被拒绝（避免拼错字段名后画面静默不生效）。
 */
export function normalizeAllInit(input = {}) {
  const source = requireObject(input, 'allInit')
  for (const key of Object.keys(source)) {
    if (!ALL_INIT_KEYS.has(key)) throw new Error(`allInit 未知字段：${key}`)
  }
  const merged = { ...ALL_INIT_DEFAULTS, ...source }
  return {
    ...merged,
    showGrid: Boolean(merged.showGrid),
    showHelper: Boolean(merged.showHelper),
    shadow: Boolean(merged.shadow),
    onlyAboveGround: Boolean(merged.onlyAboveGround),
    light: requirePair(merged.light, '光照'),
    ground: { show: Boolean(merged.ground?.show), size: requirePair(merged.ground?.size, '地面尺寸') },
    far: positiveOr(merged.far, '可视距离'),
    controlType: Number(merged.controlType),
    characterPath: merged.characterPath === null ? null : String(merged.characterPath),
    thirdPersonPosition: requireVector(merged.thirdPersonPosition, '第三人称位置')
  }
}

/**
 * 序列化为宿主可下发的 JSON 文本（与 `doCommand(JSON.stringify(...))` 一致）。
 * 输出为归一化形式：多出的 `command` 字段仅供宿主日志/调试，引擎按 `type` 分派，忽略未知键。
 */
export function encodeCommand(command) {
  const normalized = normalizeCommand(command)
  return JSON.stringify(normalized)
}

/** 解析宿主下发/组件回传的 JSON 文本；解析失败与结构不符都显式报错。 */
export function decodeCommand(text) {
  let parsed
  try {
    parsed = JSON.parse(String(text))
  } catch (error) {
    throw new Error(`3D 命令不是合法 JSON：${error.message}`)
  }
  return normalizeCommand(parsed)
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}

function requireObject(value, message) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${message} 必须是对象`)
  return value
}

function requireNameList(value, message, options = {}) {
  if (!Array.isArray(value)) throw new Error(`${message}必须是数组`)
  const list = value.map((item) => requireText(item, `${message}不能为空`))
  if (!options.allowEmpty && list.length === 0) throw new Error(`${message}不能为空数组`)
  return list
}

function requireVector(value, message) {
  if (!Array.isArray(value) || value.length !== 3) throw new Error(`${message}必须是三元组`)
  return value.map((axis) => numberOrThrow(axis, message))
}

function requirePair(value, message) {
  if (!Array.isArray(value) || value.length !== 2) throw new Error(`${message}必须是二元组`)
  return value.map((axis) => numberOrThrow(axis, message))
}

function numberOrThrow(value, message) {
  const number = Number(value)
  if (!Number.isFinite(number)) throw new Error(`${message}必须是数值：${value}`)
  return number
}

function positiveOr(value, message) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) throw new Error(`${message}必须为正数：${value}`)
  return number
}

export { VECTOR_KEYS }
