// 图元「定义」本身是数据，不是代码：工业图元的几何随 iot-scada 的迁移分批种入数据库
// （iot_scada_asset, kind='SYMBOL'），运行时由宿主按 assets 注入 catalog。
// 本模块只保留协议：分类/状态常量、合法性校验与查找工具。
import * as htmlSymbolModule from '../template/html-symbol.mjs'
import { normalizeChartSpec } from '../template/chart-symbol.mjs'
import { validateSourcePackage } from '../template/source-package.mjs'
import { compositionJson, validateComposition, validateAssetVersion, validateCompositionPorts } from '../composition/definition.mjs'

export const SYMBOL_CATEGORIES = [
  'machines',
  'valves',
  'vessels',
  'treatment',
  'instruments',
  'pipes'
]
export const SYMBOL_STATES = ['idle', 'running', 'alarm', 'offline']
const paletteKeys = new Set(['none', 'body', 'outline', 'muted', 'accent', 'accentDim', 'warm'])
const identifier = (value) => typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_-]{0,79}$/.test(value)
const finite = (value, minimum, maximum) =>
  typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum

const PORT_DIRECTIONS = new Set(['in', 'out', 'both'])
// 与 3D DSL 的设备族保持同一份名单；不在此列的图元不能声明默认设备族。
const EQUIPMENT_TYPES = new Set([
  'basin', 'circular-basin', 'tank', 'pump', 'blower', 'mixer', 'scraper',
  'motor', 'valve', 'filter', 'heat-exchanger', 'cooling-tower'
])
const MEDIUM_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/

/**
 * 端口 = 连线锚点 + 可选的工艺语义。
 *
 * - `medium` 与 `direction` 是「图元自己知道的工艺事实」，声明了就由转换层直接采用，
 *   不允许它再按设备类型猜（猜出来的介质会否掉用户真实画出的连线）。
 * - `mechanical: true` 表示这是机械连接（电机出轴），明确不生成 3D 工艺端口。
 * - 两者都不写 = 未声明（自定义图元），转换时按设备族兜底并在报告里汇总说明。
 */
function validateSymbolPort(port, width, height) {
  if (!port || !identifier(port.id) || !finite(port.x, 0, width) || !finite(port.y, 0, height)) {
    throw new Error('图元端口无效')
  }
  const medium = port.medium === undefined ? undefined : port.medium
  if (medium !== undefined && (typeof medium !== 'string' || !MEDIUM_PATTERN.test(medium))) {
    throw new Error('图元端口介质无效')
  }
  const direction = port.direction === undefined ? undefined : port.direction
  if (direction !== undefined && !PORT_DIRECTIONS.has(direction)) {
    throw new Error('图元端口方向无效')
  }
  if (port.mechanical !== undefined && typeof port.mechanical !== 'boolean') {
    throw new Error('图元端口机械标记无效')
  }
  // 机械出轴与工艺介质互斥：既要生成工艺端口又说它是机械连接，语义自相矛盾。
  if (port.mechanical === true && (medium !== undefined || direction !== undefined)) {
    throw new Error('机械连接端口不能同时声明介质或方向')
  }
  return {
    id: port.id,
    x: port.x,
    y: port.y,
    ...(medium !== undefined ? { medium } : {}),
    ...(direction !== undefined ? { direction } : {}),
    ...(port.mechanical === true ? { mechanical: true } : {})
  }
}

/** 图元声明的默认设备族；只在 3D 转换里当默认值，不参与 2D 绘制。 */
function validateEquipmentType(value) {
  if (typeof value !== 'string' || !EQUIPMENT_TYPES.has(value)) {
    throw new Error('图元设备族无效')
  }
  return value
}

/** 项目图元与内置目录共用的严格协议；只允许可序列化的路径、文本和内嵌图片部件。 */
export function validateSymbolDefinition(value) {
  if (value?.composition !== undefined) compositionJson(value)
  return validateDefinition(value, [])
}

function validateDefinition(value, ancestors) {
  if (!value || !identifier(value.code) || typeof value.category !== 'string' || !value.category.trim() || value.category.length > 40) {
    throw new Error('图元标识或分类无效')
  }
  if (value.name !== undefined && (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 80)) {
    throw new Error('图元名称无效')
  }
  const maxSize = 8192
  if (!finite(value.width, 16, maxSize) || !finite(value.height, 16, maxSize) || !Array.isArray(value.parts) || value.parts.length < 1 || value.parts.length > 128) {
    throw new Error('图元尺寸或部件数量无效')
  }
  const partIds = new Set()
  const parts = value.parts.map((part) => {
    if (!part || !identifier(part.id) || partIds.has(part.id)) throw new Error('图元部件标识无效')
    partIds.add(part.id)
    if (part.image !== undefined) {
      const isRaster = /^data:image\/(png|jpeg);base64,/i.test(part.image)
      const isInlineSvg = /^data:image\/svg\+xml;charset=utf-8,/i.test(part.image)
      let unsafeSvg = false
      if (isInlineSvg) {
        try {
          const markup = decodeURIComponent(part.image.slice(part.image.indexOf(',') + 1))
          unsafeSvg = /<\s*(?:script|foreignObject|iframe|object|embed)\b|\bon[a-z]+\s*=|(?:href|src)\s*=\s*["']\s*(?:https?:|\/\/|javascript:)|url\(\s*["']?\s*(?:https?:|\/\/)/i.test(markup)
        } catch {
          unsafeSvg = true
        }
      }
      if (typeof part.image !== 'string' || (!isRaster && !isInlineSvg) || unsafeSvg || part.image.length > 2 * 1024 * 1024) {
        throw new Error('图片部件只接受内嵌 PNG、JPEG 或 SVG')
      }
      if (![part.x, part.y, part.width, part.height].every((item) => finite(item, 0, 1024)) || part.width === 0 || part.height === 0) {
        throw new Error('图片部件尺寸无效')
      }
      return { id: part.id, image: part.image, x: part.x, y: part.y, width: part.width, height: part.height }
    }
    if (part.text !== undefined) {
      if (typeof part.text !== 'string' || part.text.length > 200 || !finite(part.x, -1024, 1024) || !finite(part.y, -1024, 1024) || !finite(part.fontSize, 1, 256) || !paletteKeys.has(part.fill)) {
        throw new Error('文本部件无效')
      }
      return { id: part.id, text: part.text, x: part.x, y: part.y, fontSize: part.fontSize, fill: part.fill }
    }
    if (typeof part.d !== 'string' || !part.d.trim() || !paletteKeys.has(part.fill) || !paletteKeys.has(part.stroke) || !finite(part.strokeWidth, 0, 32)) {
      throw new Error('路径部件无效')
    }
    return { id: part.id, d: part.d, fill: part.fill, stroke: part.stroke, strokeWidth: part.strokeWidth }
  })
  if (!Array.isArray(value.ports) || value.ports.length > 32 || !Array.isArray(value.signals) || value.signals.length > 32) {
    throw new Error('图元端口或信号无效')
  }
  const ports = value.ports.map((port) => validateSymbolPort(port, value.width, value.height))
  if (new Set(ports.map((port) => port.id)).size !== ports.length || !value.signals.every(identifier) || new Set(value.signals).size !== value.signals.length) {
    throw new Error('图元端口或信号重复')
  }
  const equipmentType = value.equipmentType === undefined ? undefined : validateEquipmentType(value.equipmentType)
  const html = value.html !== undefined ? validateSymbolHtml(value.html) : undefined
  const svg = value.svg !== undefined ? validateSymbolSvg(value.svg) : undefined
  const chart = value.chart !== undefined ? normalizeChartSpec(value.chart) : undefined
  if (
    [value.template !== undefined, html !== undefined, svg !== undefined, chart !== undefined].filter(Boolean)
      .length > 1
  ) {
    throw new Error('图元模板、HTML、SVG 与图表只能四选一：同一个图元不要同时写多种配方')
  }
  // 组件图元与上面四种互斥：它画的是宿主组件，其余四种画的是资产里的源码。
  const component = value.component !== undefined ? validateSymbolComponent(value.component) : undefined
  if (component && [value.template !== undefined, html !== undefined, svg !== undefined, chart !== undefined].some(Boolean)) {
    throw new Error('组件图元不能再写模板、HTML、SVG 或图表：外观由宿主组件决定')
  }
  const composition = value.composition === undefined ? undefined : validateComposition(value.composition, value.code, validateDefinition, ancestors)
  if (composition && [value.template, html, svg, chart, component].some((entry) => entry !== undefined)) {
    throw new Error('复合图元不能同时声明其他渲染配方')
  }
  if (composition && (value.width !== composition.scene.width || value.height !== composition.scene.height)) {
    throw new Error('复合图元尺寸必须等于局部场景尺寸')
  }
  if (composition) validateCompositionPorts(composition, ports)
  return {
    code: value.code,
    ...(value.name ? { name: value.name } : {}),
    category: value.category,
    width: value.width,
    height: value.height,
    parts,
    ports,
    signals: [...value.signals],
    ...(equipmentType ? { equipmentType } : {}),
    ...(value.template !== undefined ? { template: validateSymbolTemplate(value.template) } : {}),
    ...(html ? { html } : {}),
    ...(svg ? { svg } : {}),
    ...(chart ? { chart } : {}),
    ...(component ? { component } : {}),
    ...(composition ? { composition } : {}),
    ...(value.assetVersion !== undefined ? { assetVersion: validateAssetVersion(value.assetVersion) } : {}),
    ...(value.properties !== undefined ? { properties: validateSymbolProperties(value.properties) } : {}),
  }
}

const SYMBOL_PROPERTY_KINDS = new Set(['text', 'number', 'select', 'color', 'boolean', 'binding', 'list', 'id', 'json'])

/**
 * 图元声明的面板属性（`properties`）：模板/HTML 参数的中文名等元数据，
 * 与 `template.parameters` 按 `key` 对应；只校验面板用得到的形状，不复制模板参数的类型校验。
 */
function validateSymbolProperties(value) {
  if (!Array.isArray(value) || value.length > 64) {
    throw new Error('图元属性声明无效')
  }
  const keys = new Set()
  return value.map((property) => {
    if (!property || typeof property !== 'object' || Array.isArray(property) || !identifier(property.key)) {
      throw new Error('图元属性键无效')
    }
    if (keys.has(property.key)) throw new Error('图元属性键重复')
    keys.add(property.key)
    if (property.label !== undefined && (typeof property.label !== 'string' || !property.label.trim() || property.label.length > 80)) {
      throw new Error('图元属性标签无效')
    }
    if (property.kind !== undefined && !SYMBOL_PROPERTY_KINDS.has(property.kind)) {
      throw new Error('图元属性类型无效')
    }
    return {
      key: property.key,
      ...(property.label !== undefined ? { label: property.label } : {}),
      ...(property.kind !== undefined ? { kind: property.kind } : {}),
      ...(property.default !== undefined ? { default: property.default } : {})
    }
  })
}

/** 组件键：只允许标识符形状，指向宿主在构建期注册的组件，不承载任何源码。 */
const COMPONENT_KEY = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/
function validateSymbolComponent(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('图元组件声明无效')
  }
  if (Object.keys(value).some((key) => key !== 'key')) {
    throw new Error('图元组件声明包含未支持字段')
  }
  if (typeof value.key !== 'string' || !COMPONENT_KEY.test(value.key)) {
    throw new Error('图元组件键无效：应为字母开头的标识符，指向宿主注册的组件')
  }
  return { key: value.key }
}

const TEMPLATE_PARAMETER_TYPES = new Set(['number', 'string', 'boolean', 'array'])

/** 模板 / HTML 参数的默认值校验：标量按类型，数组要求元素是有界纯 JSON 且整体不超过 32K 字符。 */
function validTemplateParameter(parameter) {
  if (parameter.type === 'number') return typeof parameter.value === 'number' && Number.isFinite(parameter.value)
  if (parameter.type === 'boolean') return typeof parameter.value === 'boolean'
  if (parameter.type === 'array') {
    if (!Array.isArray(parameter.value)) return false
    try {
      return JSON.stringify(parameter.value).length <= 32 * 1024
    } catch {
      return false
    }
  }
  return typeof parameter.value === 'string' && parameter.value.length <= 2000
}

/**
 * 图元的模板声明：源码 + 参数默认值。这里只校验形状，语法与求值仍由
 * template/symbol-template.mjs 负责；两边不各写一份语法规则。
 */
function validateSymbolTemplate(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('图元模板无效')
  }
  const source = value.source
  if (typeof source !== 'string' || !source.trim()) {
    throw new Error('图元模板源码无效')
  }
  const parameters = value.parameters ?? []
  if (!Array.isArray(parameters) || parameters.length > 32) {
    throw new Error('图元模板参数无效')
  }
  const names = new Set()
  const normalized = parameters.map((parameter) => {
    if (!parameter || !identifier(parameter.name) || names.has(parameter.name)) {
      throw new Error('图元模板参数名无效或重复')
    }
    names.add(parameter.name)
    if (!TEMPLATE_PARAMETER_TYPES.has(parameter.type)) {
      throw new Error('图元模板参数类型无效')
    }
    if (!validTemplateParameter(parameter)) throw new Error('图元模板参数默认值与类型不一致')
    return { name: parameter.name, type: parameter.type, value: parameter.value }
  })
  return { source, parameters: normalized }
}

/**
 * HTML 图元：源码 + 参数默认值。安全清洗与求值仍在 template/html-symbol.mjs 里，
 * 这里只校验形状与「源码清洗后不能为空」，不复制一份 HTML 解析规则。
 */
function validateSymbolHtml(value) {
  const { htmlSymbolSavable, htmlSymbolVisible, HtmlSymbolError, htmlSymbolScriptVariables } =
    htmlSymbolModule
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('图元 HTML 无效')
  }
  if (Object.keys(value).some((key) => !['source', 'parameters', 'script', 'vueSource', 'sourcePackage'].includes(key))) {
    throw new Error('图元 HTML 包含未支持字段')
  }
  const source = value.source
  if (typeof source !== 'string' || !source.trim()) {
    throw new Error('图元 HTML 源码无效')
  }
  // 有脚本的图元由 iframe 实时文档显示（不清洗），静态快照只是缩略图兜底：
  // 这时快照清洗失败不算错误，否则「HTML + 脚本 + 远程图片」存不进图元库。
  // 没有脚本的图元只有快照这一条显示路径，所以快照必须真的画得出东西。
  const saved = htmlSymbolSavable(source)
  if (saved.error) {
    throw new Error(saved.error instanceof HtmlSymbolError ? saved.error.detail : saved.error.message ?? String(saved.error))
  }
  const sourcePackage = value.sourcePackage === undefined ? undefined : validateSourcePackage(value.sourcePackage)
  const liveVue = (typeof value.vueSource === 'string' || sourcePackage !== undefined) && /<script\b/i.test(source) && /id=["']symbol-vue-root["']/.test(String(saved.html))
  if (!saved.live && !liveVue && !htmlSymbolVisible(saved.html)) {
    throw new Error('图元 HTML 清洗后没有可见内容：没有脚本时快照就是它唯一的显示方式')
  }
  const parameters = value.parameters ?? []
  if (!Array.isArray(parameters) || parameters.length > 32) {
    throw new Error('图元 HTML 参数无效')
  }
  const names = new Set()
  const normalized = parameters.map((parameter) => {
    if (!parameter || !identifier(parameter.name) || names.has(parameter.name)) {
      throw new Error('图元 HTML 参数名无效或重复')
    }
    names.add(parameter.name)
    if (!TEMPLATE_PARAMETER_TYPES.has(parameter.type)) {
      throw new Error('图元 HTML 参数类型无效')
    }
    if (!validTemplateParameter(parameter)) throw new Error('图元 HTML 参数默认值与类型不一致')
    return { name: parameter.name, type: parameter.type, value: parameter.value }
  })
  if (value.vueSource !== undefined && typeof value.vueSource !== 'string') throw new Error('Vue 源码无效')
  const script = value.script
  if (script !== undefined) {
    if (typeof script !== 'string') {
      throw new Error('图元取值脚本无效')
    }
    try {
      htmlSymbolScriptVariables(script)
    } catch (cause) {
      throw new Error(cause instanceof Error ? cause.detail ?? cause.message : String(cause))
    }
  }
  return {
    source,
    parameters: normalized,
    ...(typeof script === 'string' && script.trim() ? { script } : {}),
    ...(typeof value.vueSource === 'string' ? { vueSource: value.vueSource } : {}),
    ...(sourcePackage ? { sourcePackage } : {})
  }
}

/**
 * SVG 图元：只保存「标准 SVG 源码」。真正的解析与取色映射在
 * template/svg-symbol.mjs；这里校验形状与不可执行内容，落库后仍以 parts 绘制。
 */
function validateSymbolSvg(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('图元 SVG 无效')
  }
  if (Object.keys(value).some((key) => key !== 'source')) {
    throw new Error('图元 SVG 包含未支持字段')
  }
  const source = value.source
  if (typeof source !== 'string' || !source.trim()) {
    throw new Error('图元 SVG 源码无效')
  }
  if (/<\s*(?:script|foreignObject|iframe|object|embed)\b|\bon[a-z]+\s*=|(?:href|src)\s*=\s*["']\s*(?:https?:|\/\/|javascript:)|url\(\s*["']?\s*(?:https?:|\/\/)/i.test(source)) {
    throw new Error('图元 SVG 不能包含脚本、事件、外链资源，也不接受外链图片')
  }
  return { source }
}

export { symbolPalette } from '../theme/canvas-theme.mjs'

/**
 * 按 code 在**调用方传入的** catalog 里查图元。
 *
 * 图元定义来自数据库（iot_scada_asset, kind='SYMBOL'），内核不再持有任何内置几何，
 * 因此 catalog 是必填参数：漏传就当场失败，不要静默回落到一份「代码里的图元表」。
 */
export function findSymbol(code, catalog) {
  if (!Array.isArray(catalog)) {
    throw new Error('findSymbol 需要传入 catalog（图元定义来自数据库，内核不再内置）')
  }
  const entry = catalog.find((item) => item.code === code)
  if (!entry) {
    throw new Error('Unknown symbol: ' + code)
  }
  return entry
}
