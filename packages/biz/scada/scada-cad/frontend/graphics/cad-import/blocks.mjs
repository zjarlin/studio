// CAD 图元组态转换：把 P&ID 风格的 DXF 图纸转成「图元 + 连线」的组态场景。
//
// 这条路径和 `index.mjs` 的逐条几何导入是两件事：
// - 逐条导入把 CAD 实体原样变成 DrawingShape，适合底图/还原；
// - 这里把顶层 INSERT（阀门/仪表/设备块）映射成图元库定义，把模型空间里
//   画出来的设备按位号 + 名称识别成设备图元，再沿管道线段建立端口连线。
//
// 转换只依赖 DXF 几何与文本，不调用网络；AI 复核是调用方在得到候选表后
// 另行请求的可选步骤，几何始终由本模块确定性产出。
import DxfParser from 'dxf-parser'
import { inspectDxf } from './index.mjs'
import { blockMatrix, entityPoints, identity, multiply, point } from './geometry.mjs'
import { EQUIPMENT_CODES } from './equipment-codes.mjs'

/** CAD 块名 → 图元定义元数据。只收录在顶层 INSERT 里出现过、且带工艺含义的块。 */
export const CAD_BLOCK_SYMBOLS = {
  '球阀': { code: 'custom_cad_ball_valve', name: 'CAD 球阀', category: 'valves', equipmentType: 'valve', kind: 'valve' },
  '截止阀': { code: 'custom_cad_globe_valve', name: 'CAD 截止阀', category: 'valves', equipmentType: 'valve', kind: 'valve' },
  '切断阀': { code: 'custom_cad_shutoff_valve', name: 'CAD 切断阀', category: 'valves', equipmentType: 'valve', kind: 'valve' },
  '蝶阀': { code: 'custom_cad_butterfly_valve', name: 'CAD 蝶阀', category: 'valves', equipmentType: 'valve', kind: 'valve' },
  '止回阀': { code: 'custom_cad_check_valve', name: 'CAD 止回阀', category: 'valves', equipmentType: 'valve', kind: 'valve' },
  '角阀': { code: 'custom_cad_angle_valve', name: 'CAD 角阀', category: 'valves', equipmentType: 'valve', kind: 'valve' },
  '角式安全阀': { code: 'custom_cad_angle_safety_valve', name: 'CAD 角式安全阀', category: 'valves', equipmentType: 'valve', kind: 'valve' },
  '针形阀': { code: 'custom_cad_needle_valve', name: 'CAD 针形阀', category: 'valves', equipmentType: 'valve', kind: 'valve' },
  '气动调节阀': { code: 'custom_cad_pneumatic_control_valve', name: 'CAD 气动调节阀', category: 'valves', equipmentType: 'valve', kind: 'valve' },
  '自力式调节阀': { code: 'custom_cad_self_regulating_valve', name: 'CAD 自力式调节阀', category: 'valves', equipmentType: 'valve', kind: 'valve' },
  '疏水阀1': { code: 'custom_cad_steam_trap', name: 'CAD 疏水阀', category: 'valves', equipmentType: 'valve', kind: 'valve' },
  '视镜': { code: 'custom_cad_sight_glass', name: 'CAD 视镜', category: 'pipes', equipmentType: '', kind: 'pipe' },
  '金属软管': { code: 'custom_cad_pipe_hose', name: 'CAD 金属软管', category: 'pipes', equipmentType: '', kind: 'pipe' },
  '变径': { code: 'custom_cad_reducer', name: 'CAD 变径', category: 'pipes', equipmentType: '', kind: 'pipe' },
  'Y型过滤器': { code: 'custom_cad_y_strainer', name: 'CAD Y 型过滤器', category: 'pipes', equipmentType: '', kind: 'pipe' },
  '篮式过滤器': { code: 'custom_cad_basket_strainer', name: 'CAD 篮式过滤器', category: 'pipes', equipmentType: '', kind: 'pipe' },
  '阻火式呼吸阀': { code: 'custom_cad_flame_arrestor_breather', name: 'CAD 阻火式呼吸阀', category: 'pipes', equipmentType: '', kind: 'pipe' },
  '电磁流量': { code: 'custom_cad_electromagnetic_flow', name: 'CAD 电磁流量计', category: 'instruments', equipmentType: '', kind: 'instrument' },
  '转子流量计': { code: 'custom_cad_rotameter', name: 'CAD 转子流量计', category: 'instruments', equipmentType: '', kind: 'instrument' },
  '#HGCAD~PID~FM~004': { code: 'custom_cad_instrument_bubble', name: 'CAD 仪表气泡', category: 'instruments', equipmentType: '', kind: 'instrument' },
  '#HGCAD~PID~FM~002': { code: 'custom_cad_instrument_bubble', name: 'CAD 仪表气泡', category: 'instruments', equipmentType: '', kind: 'instrument' },
  '#HGCAD~PID~GJ~002': { code: 'custom_cad_instrument_gj', name: 'CAD 仪表 G J', category: 'instruments', equipmentType: '', kind: 'instrument' },
  '#HGCAD~PID~GJ~010': { code: 'custom_cad_instrument_gj', name: 'CAD 仪表 G J', category: 'instruments', equipmentType: '', kind: 'instrument' },
  'DCS仪表框': { code: 'custom_cad_dcs_frame', name: 'CAD DCS 仪表框', category: 'instruments', equipmentType: '', kind: 'instrument' },
  '仪表-DCS': { code: 'custom_cad_dcs_meter', name: 'CAD DCS 仪表', category: 'instruments', equipmentType: '', kind: 'instrument' },
  '泵2': { code: 'custom_cad_pump', name: 'CAD 泵', category: 'machines', equipmentType: 'pump', kind: 'equipment' },
  '反应釜': { code: 'custom_cad_reactor', name: 'CAD 反应釜', category: 'vessels', equipmentType: 'tank', kind: 'equipment' },
  '储罐': { code: 'custom_cad_tank', name: 'CAD 储罐', category: 'vessels', equipmentType: 'tank', kind: 'equipment' },
  '固定顶储罐': { code: 'custom_cad_fixed_roof_tank', name: 'CAD 固定顶储罐', category: 'vessels', equipmentType: 'tank', kind: 'equipment' },
  '中转罐': { code: 'custom_cad_transfer_tank', name: 'CAD 中转罐', category: 'vessels', equipmentType: 'tank', kind: 'equipment' },
  '中间罐': { code: 'custom_cad_intermediate_tank', name: 'CAD 中间罐', category: 'vessels', equipmentType: 'tank', kind: 'equipment' },
  '尾气吸收': { code: 'custom_cad_tail_gas_absorber', name: 'CAD 尾气吸收塔', category: 'vessels', equipmentType: 'tank', kind: 'equipment' },
  '混酸器': { code: 'custom_cad_acid_mixer', name: 'CAD 混酸器', category: 'vessels', equipmentType: 'tank', kind: 'equipment' },
  '硫酸稀释器': { code: 'custom_cad_diluter', name: 'CAD 硫酸稀释器', category: 'vessels', equipmentType: 'tank', kind: 'equipment' },
  'BKYLJ': { code: 'custom_cad_plate_frame_press', name: 'CAD 板框压滤机', category: 'machines', equipmentType: 'filter', kind: 'equipment' },
  '开关阀': { code: 'custom_cad_onoff_valve', name: 'CAD 开关阀', category: 'valves', equipmentType: 'valve', kind: 'valve' }
}

/** 图框、标题、箭头等不属于工艺对象；名称可能随 CAD 版本变化，统一在这里排掉。 */
export const CAD_EXCLUDED_BLOCKS = new Set([
  '进出箭头', 'Arrow1', '框1', 'P&CS-A2', '工艺流程图框', '工艺流程图签', '2', '8', 'U_A16RGP',
  '金鑫', 'sysTK', 'A$C75EA4BFA', 'A$C28BC5BC6', 'A$C99d759b6', '$AUDIT_BAD_BLOCK_RECORD1', '', '角式节流阀'
])

const TAG_RE = /^([A-Z]{1,3})(\d{2,6})([A-Z]?)$/
const FUNC_RE = /^(LIAS|LIA|LICA|LIC|LI|LT|LG|LS|LAH|LAL|PIAS|PIA|PIC|PI|PT|PG|PS|TIAS|TIA|TIC|TI|TE|TG|TS|TV|FIC|FIQS|FIQ|FI|FT|FV|IIAS|IA|SI|SC|HS|YA|YL|HV|XV)$/
const VALVE_FUNC_RE = /^(XV|FV|HV|TV|HS|SC)$/
const NAME_RE = /釜|罐|槽|泵|器|塔|机|炉|过滤器|干燥|压滤|粉碎|反应|冷凝|换热|吸收|稀释|混合|加料|高位|接收|中间|储|缓冲|计量|离心|水解|酸化|缩合|配酸|打浆|沸腾|结晶|分离|尾气|风机|压缩机|鹤管|料仓|溶解|配制|沉降|过滤|萃取|蒸馏|精馏|蒸发|输送|卸车|装车/
const EQUIPMENT_PREFIXES = new Set(['V', 'P', 'R', 'E', 'X', 'T', 'C', 'M', 'K', 'F', 'S'])
const NOT_TAG = new Set(['GY', 'FM', 'GJ', 'DCS'])

export { EQUIPMENT_CODES }

export const CAD_SCENE_WIDTH = 1440
export const CAD_SCENE_HEIGHT = 1017

const round2 = (value) => Math.round(value * 100) / 100
const round3 = (value) => Math.round(value * 1000) / 1000
const numberText = (value) => String(round2(value)).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1')

function matrixOfInsert(block, entity, column = 0, row = 0) {
  return blockMatrix(entity, block, column, row)
}

function sampleEllipse(entity, count = 48) {
  const center = entity.center
  const major = entity.majorAxisEndPoint
  const a = Math.hypot(major.x, major.y) || 1e-6
  const b = a * (entity.axisRatio ?? 1)
  const rotation = Math.atan2(major.y, major.x)
  let start = entity.startAngle ?? 0
  let sweep = (entity.endAngle ?? Math.PI * 2) - start
  if (sweep <= 0) sweep += Math.PI * 2
  const points = []
  for (let index = 0; index <= count; index++) {
    const angle = start + sweep * index / count
    const x = a * Math.cos(angle)
    const y = b * Math.sin(angle)
    points.push({
      x: center.x + x * Math.cos(rotation) - y * Math.sin(rotation),
      y: center.y + x * Math.sin(rotation) + y * Math.cos(rotation)
    })
  }
  return points
}

function collectGeometry(parsed, blockName, matrix, out, depth = 0, stack = []) {
  const block = parsed.blocks?.[blockName]
  if (!block || depth > 16) return
  for (const entity of block.entities ?? []) {
    if (entity.type === 'INSERT') {
      const child = parsed.blocks?.[entity.name]
      if (!child || stack.includes(entity.name)) continue
      const rows = entity.rowCount ?? 1
      const columns = entity.columnCount ?? 1
      const rowMax = Math.min(rows, 100)
      const columnMax = Math.min(columns, 100)
      for (let row = 0; row < rowMax; row++) {
        for (let column = 0; column < columnMax; column++) {
          const next = multiply(matrix, blockMatrix(entity, child, column, row))
          collectGeometry(parsed, entity.name, next, out, depth + 1, [...stack, entity.name])
        }
      }
      continue
    }
    if (entity.type === 'LINE') {
      const points = (entity.vertices ?? []).map((vertex) => point(vertex, matrix))
      if (points.length >= 2) out.lines.push({ points, closed: false })
    } else if (entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE') {
      const raw = entityPoints(entity)
      if (raw?.length >= 2) out.lines.push({ points: raw.map((vertex) => point(vertex, matrix)), closed: false })
    } else if (entity.type === 'CIRCLE') {
      out.circles.push({
        center: point(entity.center, matrix),
        radius: Math.abs(entity.radius * Math.hypot(matrix[0], matrix[1]))
      })
    } else if (entity.type === 'ARC') {
      const raw = entityPoints(entity)
      if (raw?.length >= 2) out.lines.push({ points: raw.map((vertex) => point(vertex, matrix)), closed: false })
    } else if (entity.type === 'ELLIPSE') {
      out.lines.push({ points: sampleEllipse(entity).map((vertex) => point(vertex, matrix)), closed: true })
    } else if (entity.type === 'SOLID') {
      const points = (entity.points ?? []).map((vertex) => point(vertex, matrix))
      if (points.length >= 3) out.polygons.push(points)
    }
  }
}

function geometryOf(parsed, blockName, matrix) {
  const out = { lines: [], circles: [], polygons: [] }
  collectGeometry(parsed, blockName, matrix, out)
  return out
}

function bboxOf(geometry) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const eat = (value) => {
    minX = Math.min(minX, value.x)
    minY = Math.min(minY, value.y)
    maxX = Math.max(maxX, value.x)
    maxY = Math.max(maxY, value.y)
  }
  for (const line of geometry.lines) for (const value of line.points) eat(value)
  for (const circle of geometry.circles) {
    eat({ x: circle.center.x - circle.radius, y: circle.center.y - circle.radius })
    eat({ x: circle.center.x + circle.radius, y: circle.center.y + circle.radius })
  }
  for (const polygon of geometry.polygons) for (const value of polygon) eat(value)
  if (!Number.isFinite(minX)) return null
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY }
}

/**
 * 把一个 CAD 块的几何归一化成 96px 基准的图元定义。
 * 复杂块仍可能超过 1024（图元内容上限），因此调用方应只把真正的工艺块放进来。
 */
export function cadDefinitionFromBlock(parsed, blockName, meta) {
  const geometry = geometryOf(parsed, blockName, identity)
  const box = bboxOf(geometry)
  if (!box || (box.w < 1e-6 && box.h < 1e-6)) return null
  const w = Math.max(box.w, 1e-6)
  const h = Math.max(box.h, 1e-6)
  const base = 96
  const scale = Math.max(base / Math.max(w, h), 16 / w, 16 / h)
  const width = Math.max(16, Math.round(w * scale))
  const height = Math.max(16, Math.round(h * scale))
  const offsetX = (width - w * scale) / 2
  const offsetY = (height - h * scale) / 2
  const X = (value) => round2(offsetX + (value - box.minX) * scale)
  const Y = (value) => round2(offsetY + (box.maxY - value) * scale)
  let path = ''
  for (const line of geometry.lines) {
    const points = line.points
    if (points.length < 2) continue
    path += `M ${numberText(X(points[0].x))} ${numberText(Y(points[0].y))}`
    for (let index = 1; index < points.length; index++) {
      path += ` L ${numberText(X(points[index].x))} ${numberText(Y(points[index].y))}`
    }
  }
  let solids = ''
  for (const polygon of geometry.polygons) {
    if (polygon.length < 3) continue
    solids += `M ${numberText(X(polygon[0].x))} ${numberText(Y(polygon[0].y))}`
    for (let index = 1; index < polygon.length; index++) {
      solids += ` L ${numberText(X(polygon[index].x))} ${numberText(Y(polygon[index].y))}`
    }
    solids += ' Z'
  }
  const parts = []
  if (path) parts.push({ id: 'outline', d: path, fill: 'none', stroke: 'outline', strokeWidth: 1.5 })
  if (solids) parts.push({ id: 'solid', d: solids, fill: 'outline', stroke: 'outline', strokeWidth: 0.5 })
  if (geometry.circles.length) {
    let circles = ''
    for (const circle of geometry.circles) {
      const cx = X(circle.center.x)
      const cy = Y(circle.center.y)
      const radius = Math.abs(circle.radius * scale)
      if (radius < 0.15) continue
      circles += `M ${numberText(cx - radius)} ${numberText(cy)} A ${numberText(radius)} ${numberText(radius)} 0 1 0 ${numberText(cx + radius)} ${numberText(cy)} A ${numberText(radius)} ${numberText(radius)} 0 1 0 ${numberText(cx - radius)} ${numberText(cy)} Z`
    }
    if (circles) parts.push({ id: 'circles', d: circles, fill: 'none', stroke: 'outline', strokeWidth: 1.5 })
  }
  if (!parts.length) return null
  const ports = [
    { x: 0, y: height / 2, id: 'left', medium: 'process', direction: 'both' },
    { x: width, y: height / 2, id: 'right', medium: 'process', direction: 'both' },
    { x: width / 2, y: 0, id: 'top', medium: 'process', direction: 'both' },
    { x: width / 2, y: height, id: 'bottom', medium: 'process', direction: 'both' }
  ]
  return {
    code: meta.code,
    name: meta.name,
    category: meta.category,
    ...(meta.equipmentType ? { equipmentType: meta.equipmentType } : {}),
    width,
    height,
    parts,
    ports,
    signals: ['running', 'alarm']
  }
}

function fallbackDefinition(code) {
  return {
    code,
    name: code,
    category: 'vessels',
    width: 128,
    height: 128,
    parts: [{ id: 'x', d: 'M 12 12 H 116 V 116 H 12 Z', fill: 'none', stroke: 'outline', strokeWidth: 2 }],
    ports: [
      { x: 0, y: 64, id: 'left' },
      { x: 128, y: 64, id: 'right' },
      { x: 64, y: 0, id: 'top' },
      { x: 64, y: 128, id: 'bottom' }
    ],
    signals: []
  }
}

export function buildCadSymbolDefinitions(parsed, existingCodes = new Set()) {
  const definitions = []
  const built = new Set(existingCodes)
  for (const [blockName, meta] of Object.entries(CAD_BLOCK_SYMBOLS)) {
    if (built.has(meta.code)) continue
    if (!parsed.blocks?.[blockName]) continue
    const definition = cadDefinitionFromBlock(parsed, blockName, meta)
    if (!definition) continue
    built.add(meta.code)
    definitions.push(definition)
  }
  return definitions
}

function textsOfSheet(parsed, sheet, included = () => true) {
  return parsed.entities
    .filter((entity) => included(entity) && (entity.type === 'TEXT' || entity.type === 'MTEXT') && (entity.startPoint ?? entity.position))
    .map((entity) => {
      const position = entity.startPoint ?? entity.position
      return {
        text: String(entity.text ?? '')
          .replace(/\\P/g, ' ')
          .replace(/\\[A-Za-z][^;]*;/g, '')
          .replace(/[{}]/g, '')
          .trim(),
        x: position.x,
        y: position.y,
        h: entity.textHeight ?? entity.height ?? 1
      }
    })
    .filter((item) => item.text && item.x >= sheet.minX && item.x <= sheet.maxX && item.y >= sheet.minY && item.y <= sheet.maxY)
}

function nearestText(texts, x, y, filter, maxDistance = 60) {
  let best = null
  let bestDistance = Infinity
  for (const text of texts) {
    if (filter && !filter(text)) continue
    const distance = Math.hypot(text.x - x, text.y - y)
    if (distance < bestDistance) {
      bestDistance = distance
      best = text
    }
  }
  return bestDistance <= maxDistance ? { text: best, d: bestDistance } : null
}

function nearestFunc(texts, x, y, maxDistance = 40) {
  const result = nearestText(texts, x, y, (text) => FUNC_RE.test(text.text), maxDistance)
  return result ? result.text.text : null
}

function nearestValveFunc(texts, x, y, maxDistance = 60) {
  const result = nearestText(texts, x, y, (text) => VALVE_FUNC_RE.test(text.text), maxDistance)
  return result ? result.text.text : null
}

function nearestTagLike(texts, x, y, maxDistance = 40) {
  const result = nearestText(
    texts,
    x,
    y,
    (text) => TAG_RE.test(text.text) && !NOT_TAG.has(TAG_RE.exec(text.text)[1]),
    maxDistance
  )
  return result ? result.text.text : null
}

/**
 * 位号前缀 + 中文名称 → 内置设备族。
 *
 * 只做“前缀决定大族、名称决定小族”的保守推断；无法判断时回落到常见容器/泵，
 * 用户可以在分步表单的识别表里改。
 */
export function equipmentCodeFor(prefix, name) {
  const text = String(name ?? '')
  if (prefix === 'R') return text.includes('夹套') ? 'jacketed-reactor' : 'reactor'
  if (prefix === 'E') return 'heat-exchanger'
  if (prefix === 'P') return text.includes('计量') ? 'dosing-pump' : (text.includes('真空') ? 'vacuum-pump' : 'centrifugal-pump')
  if (prefix === 'X') {
    if (text.includes('压滤')) return 'plate-frame-press'
    if (text.includes('干燥')) return 'fluid-bed-dryer'
    if (text.includes('粉碎')) return 'cage-mill'
    if (text.includes('离心')) return 'sludge-centrifuge'
    return 'belt-filter-press'
  }
  if (prefix === 'T') return 'wet-scrubber'
  if (prefix === 'C') return text.includes('风机') ? 'fan' : (text.includes('压缩') ? 'compressor' : 'centrifugal-blower')
  if (prefix === 'V') {
    if (text.includes('加料仓') || text.includes('料仓')) return 'silo'
    if (text.includes('埋地')) return 'horizontal-tank'
    if (text.includes('固定顶')) return 'atmospheric-storage-tank'
    if (text.includes('高位槽') || text.includes('中间罐') || text.includes('接收罐') || text.includes('缓冲罐') || text.includes('计量罐') || text.includes('中转罐')) return 'vertical-tank'
    if (text.includes('储罐') || text.includes('罐')) return 'atmospheric-storage-tank'
    return 'vertical-tank'
  }
  if (prefix === 'F') return 'fan'
  if (prefix === 'M' || prefix === 'K' || prefix === 'S') return 'centrifugal-pump'
  return 'vertical-tank'
}

function sheetScene(parsed, sheet, definitions, options = {}) {
  const width = options.width ?? CAD_SCENE_WIDTH
  const height = options.height ?? CAD_SCENE_HEIGHT
  const padding = 28
  const layerSet = options.layers ? new Set(options.layers) : null
  const included = (entity) => !layerSet || layerSet.has(entity.layer ?? '0')
  const texts = textsOfSheet(parsed, sheet, included)
  const scaleX = (width - 2 * padding) / Math.max(sheet.maxX - sheet.minX, 1e-9)
  const scaleY = (height - 2 * padding) / Math.max(sheet.maxY - sheet.minY, 1e-9)
  const scale = Math.min(scaleX, scaleY)
  const offsetX = (width - (sheet.maxX - sheet.minX) * scale) / 2
  const offsetY = (height - (sheet.maxY - sheet.minY) * scale) / 2
  const toCanvas = (x, y) => ({ x: offsetX + (x - sheet.minX) * scale, y: offsetY + (sheet.maxY - y) * scale })
  const nodes = []
  const usedIds = new Set()
  const usedEquipmentTags = new Set()
  const candidates = []
  let sequence = 0
  const nodeId = () => {
    let id
    do {
      sequence++
      id = `cad-${sequence}`
    } while (usedIds.has(id))
    usedIds.add(id)
    return id
  }

  // 1) 顶层 INSERT：阀门、仪表、小型设备块。按块的外接框中心落点。
  const inserts = parsed.entities
    .filter((entity) => included(entity) && entity.type === 'INSERT' && entity.position)
    .filter((entity) => entity.position.x >= sheet.minX && entity.position.x <= sheet.maxX && entity.position.y >= sheet.minY && entity.position.y <= sheet.maxY)
  for (const entity of inserts) {
    const meta = CAD_BLOCK_SYMBOLS[entity.name]
    if (!meta || CAD_EXCLUDED_BLOCKS.has(entity.name)) continue
    const block = parsed.blocks?.[entity.name]
    if (!block) continue
    const geometry = geometryOf(parsed, entity.name, matrixOfInsert(block, entity))
    const box = bboxOf(geometry)
    if (!box) continue
    const code = options.blockOverrides?.[entity.name] ?? meta.code
    const definition = definitions.get(code)
    if (!definition) continue
    const worldX = (box.minX + box.maxX) / 2
    const worldY = (box.minY + box.maxY) / 2
    const center = toCanvas(worldX, worldY)
    const cadWidth = box.w * scale
    const wanted = meta.kind === 'instrument' ? 26 : Math.max(22, Math.min(46, cadWidth))
    let nodeScale = Math.max(0.25, Math.min(8, wanted / definition.width))
    if (definition.height * nodeScale > 64) nodeScale = 64 / definition.height
    nodeScale = Math.max(0.25, nodeScale)
    const x = center.x - definition.width * nodeScale / 2
    const y = center.y - definition.height * nodeScale / 2
    let label
    if (meta.kind === 'instrument') {
      const func = nearestFunc(texts, worldX, worldY, 140)
      const tag = nearestTagLike(texts, worldX, worldY, 150)
      label = [func, tag].filter(Boolean).join(' ') || meta.name
    } else if (meta.kind === 'valve' || meta.kind === 'pipe') {
      const func = nearestValveFunc(texts, worldX, worldY, 110)
      const tag = nearestTagLike(texts, worldX, worldY, 110)
      label = func ? [func, tag].filter(Boolean).join(' ') : (tag || entity.name)
    } else {
      const tag = nearestTagLike(texts, center.x, center.y, 80)
      label = tag ? `${tag} ${entity.name}` : entity.name
    }
    nodes.push({ id: nodeId(), symbol: code, x, y, scale: nodeScale, rotation: 0, label, state: 'idle' })
  }

  // 2) 设备常常在模型空间里直接用线条绘制，不在块里。这里用「位号 + 名称」识别：
  //    图例行（同一 y 上一排设备名）只是目录，不作为工艺位置；同族只出现在图例的
  //    成员按同族已定位成员的 x 偏移复制。这些规则来自真实 A1 工艺图的形状，
  //    不是对某个项目写死的坐标。
  const groups = new Map()
  for (const text of texts) {
    const match = TAG_RE.exec(text.text)
    if (!match) continue
    const prefix = match[1]
    if (!EQUIPMENT_PREFIXES.has(prefix) || NOT_TAG.has(prefix)) continue
    if (!groups.has(text.text)) groups.set(text.text, [])
    groups.get(text.text).push(text)
  }
  const nameTexts = texts.filter((text) => NAME_RE.test(text.text) && !TAG_RE.test(text.text))
  const rowCount = new Map()
  for (const text of nameTexts) {
    const key = Math.round(text.y)
    rowCount.set(key, (rowCount.get(key) ?? 0) + 1)
  }
  const densestRow = [...rowCount].sort((a, b) => b[1] - a[1])[0]
  const legendY = densestRow && densestRow[1] >= 4 ? densestRow[0] : null
  const inLegend = (text) => legendY !== null && Math.abs(text.y - legendY) <= 6
  const groupList = [...groups.entries()]
  const placeOf = new Map()
  for (const [tag, occurrences] of groupList) {
    if (usedEquipmentTags.has(tag)) continue
    const processOccurrences = occurrences.filter((text) => !inLegend(text))
    if (!processOccurrences.length) continue
    let nameHit = null
    let nameDistance = Infinity
    const prefixWant = /^T/.test(tag) ? /塔/
      : /^V/.test(tag) ? /罐|槽|仓|储/
      : /^P/.test(tag) ? /泵|机组/
      : /^R/.test(tag) ? /釜|反应/
      : /^E/.test(tag) ? /冷凝|换热|冷却|加热/
      : /^X/.test(tag) ? /压滤|干燥|粉碎|离心|过滤|机/
      : /^C/.test(tag) ? /风机|机组|压缩|真空/
      : null
    for (const occurrence of occurrences) {
      const radius = /^T/.test(tag) ? 300 : /^V/.test(tag) ? 200 : 160
      const matches = (candidate) => NAME_RE.test(candidate.text) && !TAG_RE.test(candidate.text) && (!prefixWant || prefixWant.test(candidate.text))
      let hit = nearestText(texts, occurrence.x, occurrence.y, matches, radius)
      if (!hit && prefixWant) hit = nearestText(texts, occurrence.x, occurrence.y, (candidate) => NAME_RE.test(candidate.text) && !TAG_RE.test(candidate.text), radius)
      if (hit && hit.d < nameDistance) {
        nameHit = hit
        nameDistance = hit.d
      }
    }
    if (!nameHit) continue
    const place = [...processOccurrences].sort((a, b) => b.y - a.y)[0]
    placeOf.set(tag, { place, name: nameHit.text.text })
  }
  // 同族名称修复：T0101/T0102/T0103 可能共用一个名称；最近名称类型不对时，
  // 借用同族已定位成员的类型正确名称。
  for (const [tag, data] of placeOf) {
    const match = TAG_RE.exec(tag)
    if (!match) continue
    const family = match[1] + match[2]
    const want = /^T/.test(tag) ? /塔/
      : /^V/.test(tag) ? /罐|槽|仓|储/
      : /^P/.test(tag) ? /泵|机组/
      : /^R/.test(tag) ? /釜|反应/
      : /^E/.test(tag) ? /冷凝|换热|冷却|加热/
      : /^X/.test(tag) ? /压滤|干燥|粉碎|离心|过滤|机/
      : /^C/.test(tag) ? /风机|机组|压缩|真空/
      : null
    if (!want || want.test(data.name)) continue
    for (const [sibling, siblingData] of placeOf) {
      const siblingMatch = TAG_RE.exec(sibling)
      if (!siblingMatch || siblingMatch[1] + siblingMatch[2] !== family) continue
      if (want.test(siblingData.name)) {
        data.name = siblingData.name
        break
      }
    }
  }
  // 同族偏移复制：E0101A 出现在工艺区，E0101B/C/D 只在图例里时，按图例中的
  // x 偏移把它们摆到 A 旁边。
  for (const [tag, occurrences] of groupList) {
    if (placeOf.has(tag) || usedEquipmentTags.has(tag)) continue
    const match = TAG_RE.exec(tag)
    if (!match) continue
    const family = match[1] + match[2]
    const legend = occurrences.find(inLegend)
    if (!legend) continue
    let best = null
    for (const [sibling, data] of placeOf) {
      const siblingMatch = TAG_RE.exec(sibling)
      if (!siblingMatch || siblingMatch[1] + siblingMatch[2] !== family) continue
      const siblingLegend = groups.get(sibling)?.find(inLegend)
      if (!siblingLegend) continue
      const dx = legend.x - siblingLegend.x
      if (!best || Math.abs(dx) < Math.abs(best.dx)) best = { dx, data }
    }
    if (!best) continue
    placeOf.set(tag, { place: { x: best.data.place.x + best.dx, y: best.data.place.y }, name: best.data.name })
  }
  for (const [tag, { place, name }] of placeOf) {
    if (usedEquipmentTags.has(tag)) continue
    const prefix = TAG_RE.exec(tag)[1]
    const fallbackCode = equipmentCodeFor(prefix, name)
    const override = options.tagOverrides?.[tag]
    const code = override && definitions.has(override) ? override : fallbackCode
    const definition = definitions.get(code)
    if (!definition) continue
    usedEquipmentTags.add(tag)
    const center = toCanvas(place.x, place.y)
    const wanted = code === 'reactor' || code === 'jacketed-reactor' ? 64 : (code === 'centrifugal-pump' ? 44 : 56)
    const nodeScale = Math.max(0.25, Math.min(8, wanted / definition.width))
    nodes.push({
      id: nodeId(),
      symbol: code,
      x: center.x - definition.width * nodeScale / 2,
      y: center.y - definition.height * nodeScale / 2,
      scale: nodeScale,
      rotation: 0,
      label: `${tag} ${name}`,
      state: 'idle'
    })
    candidates.push({ tag, name, code, fallbackCode })
  }

  // 3) 连线：只沿顶层 LINE/POLYLINE 段的相邻点连；同一段上命中多个图元时按
  //    沿线顺序两两相连。端点附近 30 单位也算命中，兼容设备中心略微偏离管道。
  const pipeLines = []
  for (const entity of parsed.entities) {
    if (!included(entity)) continue
    if (entity.type !== 'LINE' && entity.type !== 'LWPOLYLINE' && entity.type !== 'POLYLINE') continue
    let points = null
    if (entity.type === 'LINE') points = (entity.vertices ?? []).map((value) => ({ x: value.x, y: value.y }))
    else {
      const raw = entityPoints(entity)
      if (raw) points = raw.map((value) => ({ x: value.x, y: value.y }))
    }
    if (!points || points.length < 2) continue
    if (!points.some((value) => value.x >= sheet.minX && value.x <= sheet.maxX && value.y >= sheet.minY && value.y <= sheet.maxY)) continue
    for (let index = 0; index < points.length - 1; index++) {
      const a = points[index]
      const b = points[index + 1]
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-9) continue
      pipeLines.push([a, b])
    }
  }
  const nodeBox = (node) => {
    const definition = definitions.get(node.symbol)
    return {
      n: node,
      cx: node.x + definition.width * node.scale / 2,
      cy: node.y + definition.height * node.scale / 2
    }
  }
  const pipeNodes = nodes.filter((node) => !/^custom_cad_(instrument|dcs)/.test(node.symbol) && !node.symbol.includes('flow') && !node.symbol.includes('rotameter'))
  const centers = pipeNodes.map(nodeBox)
  const connections = []
  const edgeSet = new Set()
  function portPair(a, b) {
    const from = definitions.get(a.symbol)
    const to = definitions.get(b.symbol)
    const fromPorts = from?.ports ?? []
    const toPorts = to?.ports ?? []
    let best = null
    for (const fromPort of fromPorts) {
      const ax = a.x + fromPort.x * a.scale
      const ay = a.y + fromPort.y * a.scale
      for (const toPort of toPorts) {
        const bx = b.x + toPort.x * b.scale
        const by = b.y + toPort.y * b.scale
        let score = Math.hypot(ax - bx, ay - by)
        if (fromPort.direction && toPort.direction && fromPort.direction !== 'both' && toPort.direction !== 'both' && fromPort.direction === toPort.direction) score += 40
        if (fromPort.direction && toPort.direction && fromPort.direction !== 'both' && toPort.direction !== 'both' && fromPort.direction !== toPort.direction) score -= 15
        if (!best || score < best.score) best = { score, from: fromPort.id, to: toPort.id }
      }
    }
    return best ? { from: best.from, to: best.to } : null
  }
  function addEdge(a, b) {
    if (a.id === b.id) return
    const key = [a.id, b.id].sort().join('|')
    if (edgeSet.has(key) || connections.length >= 500) return
    const pair = portPair(a, b)
    if (!pair) return
    edgeSet.add(key)
    connections.push({ id: `l-${connections.length + 1}`, from: { node: a.id, port: pair.from }, to: { node: b.id, port: pair.to } })
  }
  function nodeCanvasCenter(node) {
    const definition = definitions.get(node.symbol)
    return { x: node.x + definition.width * node.scale / 2, y: node.y + definition.height * node.scale / 2 }
  }
  function toWorld(x, y) {
    return { x: (x - offsetX) / scale + sheet.minX, y: sheet.maxY - (y - offsetY) / scale }
  }
  for (const [a, b] of pipeLines) {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const lengthSquared = dx * dx + dy * dy
    const hits = []
    for (const entry of centers) {
      const world = toWorld(entry.cx, entry.cy)
      const t = ((world.x - a.x) * dx + (world.y - a.y) * dy) / lengthSquared
      if (t < -0.02 || t > 1.02) continue
      const px = a.x + t * dx
      const py = a.y + t * dy
      const distance = Math.hypot(world.x - px, world.y - py)
      if (distance > 14) continue
      hits.push({ n: entry.n, t, d: distance })
    }
    for (const entry of centers) {
      if (hits.some((hit) => hit.n === entry.n)) continue
      const world = toWorld(entry.cx, entry.cy)
      const d0 = Math.hypot(world.x - a.x, world.y - a.y)
      const d1 = Math.hypot(world.x - b.x, world.y - b.y)
      if (d0 <= 30) hits.push({ n: entry.n, t: 0, d: 0 })
      else if (d1 <= 30) hits.push({ n: entry.n, t: 1, d: 0 })
    }
    hits.sort((left, right) => left.t - right.t || left.d - right.d)
    const seen = new Set()
    const order = []
    for (const hit of hits) {
      if (!seen.has(hit.n.id)) {
        seen.add(hit.n.id)
        order.push(hit.n)
      }
    }
    for (let index = 0; index < order.length - 1; index++) addEdge(order[index], order[index + 1])
  }

  // 孤立节点补边：位号离管道较远时仍要读成一条流程，最多连三轮最近的邻居。
  const degree = new Map()
  for (const connection of connections) {
    degree.set(connection.from.node, (degree.get(connection.from.node) ?? 0) + 1)
    degree.set(connection.to.node, (degree.get(connection.to.node) ?? 0) + 1)
  }
  for (let round = 0; round < 3; round++) {
    let changed = false
    for (const node of pipeNodes) {
      if ((degree.get(node.id) ?? 0) > 0) continue
      const center = nodeCanvasCenter(node)
      let best = null
      for (const other of pipeNodes) {
        if (other.id === node.id) continue
        const distance = Math.hypot(center.x - nodeCanvasCenter(other).x, center.y - nodeCanvasCenter(other).y)
        if (distance < 300 && (!best || distance < best.distance)) best = { other, distance }
      }
      if (!best) continue
      addEdge(node, best.other)
      degree.set(node.id, (degree.get(node.id) ?? 0) + 1)
      degree.set(best.other.id, (degree.get(best.other.id) ?? 0) + 1)
      changed = true
    }
    if (!changed) break
  }

  return {
    scene: { version: 1, width, height, background: '#ffffff', nodes, connections, shapes: [] },
    candidates
  }
}

function fitScene(scene, definitions, width, height) {
  if (!scene.nodes.length) return scene
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const node of scene.nodes) {
    const definition = definitions.get(node.symbol)
    const cx = node.x + definition.width * node.scale / 2
    const cy = node.y + definition.height * node.scale / 2
    minX = Math.min(minX, cx)
    minY = Math.min(minY, cy)
    maxX = Math.max(maxX, cx)
    maxY = Math.max(maxY, cy)
  }
  const contentWidth = Math.max(1, maxX - minX)
  const contentHeight = Math.max(1, maxY - minY)
  const availableWidth = width - 240
  const availableHeight = height - 240
  const scale = Math.min(availableWidth / contentWidth, availableHeight / contentHeight, 3.2)
  const offsetX = (width - contentWidth * scale) / 2
  const offsetY = (height - contentHeight * scale) / 2
  const nodes = scene.nodes.map((node) => {
    const definition = definitions.get(node.symbol)
    const cx = node.x + definition.width * node.scale / 2
    const cy = node.y + definition.height * node.scale / 2
    const nx = offsetX + (cx - minX) * scale
    const ny = offsetY + (cy - minY) * scale
    const cap = node.symbol.startsWith('custom_cad_') ? 0.72 : 0.95
    const nextScale = Math.max(0.25, Math.min(cap, node.scale * scale))
    return { ...node, x: nx - definition.width * nextScale / 2, y: ny - definition.height * nextScale / 2, scale: nextScale }
  })
  return { ...scene, nodes }
}

function fallbackSheet(parsed) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const eat = (value) => {
    if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.y)) return
    minX = Math.min(minX, value.x)
    minY = Math.min(minY, value.y)
    maxX = Math.max(maxX, value.x)
    maxY = Math.max(maxY, value.y)
  }
  let count = 0
  for (const entity of parsed.entities) {
    count++
    if (entity.type === 'LINE') for (const vertex of entity.vertices ?? []) eat(vertex)
    else if (entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE') for (const vertex of entityPoints(entity) ?? []) eat(vertex)
    else if (entity.type === 'CIRCLE' || entity.type === 'ARC') {
      eat({ x: entity.center.x - Math.abs(entity.radius), y: entity.center.y - Math.abs(entity.radius) })
      eat({ x: entity.center.x + Math.abs(entity.radius), y: entity.center.y + Math.abs(entity.radius) })
    } else if (entity.type === 'TEXT' || entity.type === 'MTEXT') eat(entity.startPoint ?? entity.position)
    else if (entity.type === 'INSERT') eat(entity.position)
  }
  if (!Number.isFinite(minX)) {
    minX = 0
    minY = 0
    maxX = 100
    maxY = 100
  }
  return { id: 'sheet-all', name: '整图', title: '', number: '', entityCount: count, minX, minY, maxX, maxY }
}

/**
 * 把一整份 DXF 转成可导入的图元场景。
 *
 * @param {string} source ASCII DXF 文本
 * @param {{
 *   catalog?: Array<{code:string,width:number,height:number,ports:Array<{id:string,x:number,y:number,direction?:string}>}>,
 *   sheetIds?: string[],
 *   tagOverrides?: Record<string,string>,
 *   blockOverrides?: Record<string,string>,
 *   width?: number,
 *   height?: number
 * }} options
 * - `catalog` 只需要 code/width/height/ports；由宿主把 583 个图元裁剪到最小字段，
 *   避免把 Vue 组件或大图片传进 Worker。
 * - `sheetIds` 为空时转换全部图幅；分步表单一次只选一张。
 */
export function buildCadGraphics(source, options = {}) {
  if (typeof source !== 'string' || !source.trim()) throw new Error('DXF 内容为空。')
  let parsed
  try {
    parsed = new DxfParser().parseSync(source)
  } catch (error) {
    throw new Error(`DXF 解析失败：${error instanceof Error ? error.message : String(error)}`)
  }
  if (!parsed || !Array.isArray(parsed.entities)) throw new Error('DXF 缺少 ENTITIES 段。')
  const inspection = inspectDxf(source)
  const allSheets = inspection.sheets.length ? inspection.sheets : [fallbackSheet(parsed)]
  const selected = options.sheetIds?.length
    ? allSheets.filter((sheet) => options.sheetIds.includes(sheet.id))
    : allSheets
  if (!selected.length) throw new Error('没有找到可转换的图幅。')
  const width = options.width ?? CAD_SCENE_WIDTH
  const height = options.height ?? CAD_SCENE_HEIGHT
  const catalog = Array.isArray(options.catalog) ? options.catalog : []
  const catalogCodes = new Set(catalog.map((definition) => definition.code).filter(Boolean))
  const definitions = new Map()
  for (const definition of catalog) {
    if (definition?.code) definitions.set(definition.code, definition)
  }
  const built = buildCadSymbolDefinitions(parsed, new Set(definitions.keys()))
  for (const symbol of built) definitions.set(symbol.code, symbol)
  for (const code of EQUIPMENT_CODES) {
    if (!definitions.has(code)) definitions.set(code, fallbackDefinition(code))
  }
  const sheets = selected.map((sheet) => {
    const result = sheetScene(parsed, sheet, definitions, {
      width,
      height,
      tagOverrides: options.tagOverrides,
      blockOverrides: options.blockOverrides,
      layers: options.layers
    })
    return {
      sheet,
      scene: fitScene(result.scene, definitions, width, height),
      candidates: result.candidates
    }
  })
  // 回传「这次新补且真的被识别结果引用」的定义：自定义块定义 + 目录里没有的
  // 内置设备族兜底。未用到的兜底不应触发「内置图元缺失」而阻塞导入，也不该
  // 被无谓写进全局图库。
  const usedCodes = new Set(sheets.flatMap((entry) => entry.scene.nodes.map((node) => node.symbol)))
  const symbols = [...definitions.values()].filter(
    (definition) => !catalogCodes.has(definition.code) && usedCodes.has(definition.code)
  )
  return { symbols, sheets, warnings: inspection.warnings }
}

/** 供分步表单做「AI 复核」：只输出识别到的设备位号，不重复传输几何。 */
export function recognitionCandidatesOf(graphics) {
  return graphics.sheets.flatMap((entry) => entry.candidates.map((candidate) => ({
    tag: candidate.tag,
    name: candidate.name,
    code: candidate.code
  })))
}
