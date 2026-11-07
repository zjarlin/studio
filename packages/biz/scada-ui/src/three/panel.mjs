// 3D 内置面板（白皮书 §5.7.3）：面板融合窗口/模板、按模型挂载、可批量显示隐藏与数据下发。
// 纯函数内核：以不可变方式维护面板列表，不接触 DOM 与后端。
//
// 证据：/opt/realscada-target/refs/3d-contract.md §3.3 与 §3 命令表中
// setPanel(18)/setPanels(19)/changePanelData(22)/showAllPanels(24)/hideAllPanels(25) 的语义。

/**
 * 面板字段。<b>字段名逐字取自原实现</b>（随包 Three.js 应用与 ShapeWebThree 属性表）。
 */
export const PANEL_FIELDS = Object.freeze({
  /** 面板挂载的模型对象名；面板始终跟随该模型。 */
  attach: 'string',
  /** 面板窗口名（内部标识）。 */
  winname: 'string',
  /** 面板标题（显示）。 */
  wintitle: 'string',
  /** 面板类型（融合窗口/模板）。 */
  paneltype: 'string',
  /** 融合的窗口名。 */
  win: 'string',
  url: 'string',
  taglist: 'string[]',
  x: 'number',
  y: 'number',
  z: 'number',
  width: 'number',
  height: 'number',
  show: 'boolean',
  vals: 'object',
  templatename: 'string',
  contentsize: 'number',
  marginTop: 'number',
  titleSize: 'number'
})

const PANEL_KEY_SET = new Set(Object.keys(PANEL_FIELDS))

/** 面板位置默认值（原实现中面板初始位置可被 3D 引擎覆盖，见 panelInitPos）。 */
export const PANEL_DEFAULTS = Object.freeze({
  winname: '',
  wintitle: '',
  paneltype: '',
  win: '',
  url: '',
  taglist: [],
  x: 0,
  y: 0,
  z: 0,
  width: 320,
  height: 200,
  show: true,
  vals: {},
  templatename: '',
  contentsize: 12,
  marginTop: 0,
  titleSize: 14
})

/** 校验并归一化一个面板定义；未知字段报错，避免拼错字段名后面板静默不显示。 */
export function definePanel(input) {
  const attach = requireText(input?.attach, '面板缺少挂载模型名')
  for (const key of Object.keys(input ?? {})) {
    if (!PANEL_KEY_SET.has(key)) throw new Error(`未知面板字段：${key}`)
  }
  const merged = { ...PANEL_DEFAULTS, ...input }
  return {
    attach,
    winname: String(merged.winname),
    wintitle: String(merged.wintitle),
    paneltype: String(merged.paneltype),
    win: String(merged.win),
    url: String(merged.url),
    taglist: requireStringList(merged.taglist, '面板变量表'),
    x: numberOrThrow(merged.x, '面板 X'),
    y: numberOrThrow(merged.y, '面板 Y'),
    z: numberOrThrow(merged.z, '面板 Z'),
    width: positiveOr(merged.width, '面板宽度'),
    height: positiveOr(merged.height, '面板高度'),
    show: Boolean(merged.show),
    vals: requireObject(merged.vals, '面板数据'),
    templatename: String(merged.templatename),
    contentsize: numberOrThrow(merged.contentsize, '面板内容字号'),
    marginTop: numberOrThrow(merged.marginTop, '面板标题上边距'),
    titleSize: positiveOr(merged.titleSize, '面板标题字号')
  }
}

/** 单个面板下发（命令 18）：按 attach 覆盖，其余保持原顺序。 */
export function applySetPanel(panels, panel) {
  const next = definePanel(panel)
  const list = asPanels(panels)
  return [...list.filter((item) => item.attach !== next.attach), next]
}

/** 批量下发（命令 19）：整体替换。 */
export function applySetPanels(panels, panelList) {
  if (!Array.isArray(panelList)) throw new Error('panelList 必须是数组')
  return panelList.map((item) => definePanel(item))
}

/** 面板数据下发（命令 22）：按 attach 合并 vals，未命中的面板原样保留。 */
export function applyPanelData(panels, panelData) {
  if (!Array.isArray(panelData)) throw new Error('panelData 必须是数组')
  const updates = panelData.map((item) => ({ attach: requireText(item?.attach, '面板数据缺少挂载模型名'), vals: requireObject(item?.vals, '面板数据') }))
  return asPanels(panels).map((panel) => {
    const update = updates.find((item) => item.attach === panel.attach)
    return update ? { ...panel, vals: { ...panel.vals, ...update.vals } } : panel
  })
}

/**
 * 批量显示/隐藏（命令 24/25）：attach 为空数组表示全部面板。
 * 与原实现一致——只改 show，不增删面板。
 */
export function applyPanelVisibility(panels, attaches, show) {
  const list = asPanels(panels)
  const targets = requireStringList(attaches ?? [], '面板挂载点')
  const visible = Boolean(show)
  return list.map((panel) => (targets.length === 0 || targets.includes(panel.attach) ? { ...panel, show: visible } : panel))
}

/** 取可见面板（供渲染层使用）。 */
export function visiblePanels(panels) {
  return asPanels(panels).filter((panel) => panel.show)
}

/**
 * 面板初始位置（exec 命令 20）：原实现取模型世界坐标，再抬高「模型高度一半 + 2」，
 * 使面板落在模型上表面之上。
 * @param worldPosition 模型世界坐标 [x, y, z]
 * @param size 模型包围盒尺寸 [w, h, d]
 */
export function panelInitPos(worldPosition, size) {
  const position = requireVector(worldPosition, '模型世界坐标')
  const box = requireVector(size, '模型包围盒尺寸')
  return [position[0], position[1] + box[1] / 2 + 2, position[2]]
}

/** 面板跟随模型：把面板位置换算为相对挂载模型的偏移。 */
export function panelOffset(panel, worldPosition) {
  const normalized = definePanel(panel)
  const position = requireVector(worldPosition, '模型世界坐标')
  return { attach: normalized.attach, offset: [normalized.x - position[0], normalized.y - position[1], normalized.z - position[2]] }
}

function asPanels(panels) {
  if (!Array.isArray(panels)) throw new Error('面板列表必须是数组')
  return panels
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}

function requireObject(value, message) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${message}必须是对象`)
  return { ...value }
}

function requireStringList(value, message) {
  if (!Array.isArray(value)) throw new Error(`${message}必须是数组`)
  return value.map((item) => String(item))
}

function requireVector(value, message) {
  if (!Array.isArray(value) || value.length !== 3) throw new Error(`${message}必须是三元组`)
  return value.map((axis) => numberOrThrow(axis, message))
}

function numberOrThrow(value, message) {
  const number = Number(value)
  if (!Number.isFinite(number)) throw new Error(`${message}必须是数值：${value}`)
  return number
}

function positiveOr(value, message) {
  const number = numberOrThrow(value, message)
  if (number <= 0) throw new Error(`${message}必须为正数：${value}`)
  return number
}
