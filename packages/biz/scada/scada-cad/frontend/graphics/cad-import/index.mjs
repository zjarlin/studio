import DxfParser from 'dxf-parser'
import { validateScene } from '@scada-kernel/graphics/scene.mjs'
import { identity, point, multiply, blockMatrix, entityPoints, bounds } from './geometry.mjs'

export const MAX_CAD_FILE_BYTES = 10 * 1024 * 1024
export const MAX_DECODED_CAD_BYTES = 64 * 1024 * 1024
export class CadImportError extends Error {
  constructor(code, message) { super(message); this.name = 'CadImportError'; this.code = code }
}
const supported = new Set(['LINE','LWPOLYLINE','POLYLINE','CIRCLE','ARC','TEXT','MTEXT','INSERT'])
const unitNames = ['未指定','英寸','英尺','英里','毫米','厘米','米','千米','微英寸','密耳','码','埃','纳米','微米','分米','十米','百米','吉米','天文单位','光年','秒差距','美制测量英尺','美制测量英寸','美制测量码','美制测量英里']
export function validateCadFile(file) {
  if (!/\.(dxf|dwg)$/i.test(file.name)) { throw new CadImportError('invalidExtension','请选择 .dxf 或 .dwg 文件。') }
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > MAX_CAD_FILE_BYTES) { throw new CadImportError('fileSize','CAD 文件必须大于 0 且不超过 10 MiB。') }
}
function parse(text) {
  if (typeof text !== 'string' || !text.trim()) { throw new CadImportError('empty','DXF 内容为空。') }
  if (/^AC10\d\d|^AutoCAD Binary DXF/.test(text)) { throw new CadImportError('binaryUnsupported','请将 DWG 或二进制 DXF 转换为 ASCII DXF。') }
  if (new TextEncoder().encode(text).length > MAX_DECODED_CAD_BYTES) { throw new CadImportError('fileSize','解码后的 DXF 超过 64 MiB，请拆分图纸。') }
  let parsed
  try { parsed = new DxfParser().parseSync(text) } catch (error) { throw new CadImportError('invalidDxf',`DXF 解析失败：${error.message}`) }
  if (!parsed || !Array.isArray(parsed.entities)) { throw new CadImportError('invalidDxf','DXF 缺少 ENTITIES 段。') }
  const code = parsed.header?.$INSUNITS ?? 0
  const warnings = new Set(['曲线转为可编辑折线；字体、线型、线宽和 CAD 标注样式不保证原样还原。'])
  // 扫描实体标记仅用于报告被解析库跳过的类型，不重新实现 DXF 解码。
  const structural = new Set(['SECTION','ENDSEC','EOF','TABLE','ENDTAB','BLOCK','ENDBLK','VERTEX','SEQEND'])
  const lines = text.split(/\r?\n/)
  let section = ''
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim(), value = lines[i+1].trim()
    if (code === '0' && value === 'SECTION') { section = lines[i+3]?.trim() ?? '' }
    if (code === '0' && ['ENTITIES','BLOCKS'].includes(section) && !structural.has(value) && !supported.has(value)) { warnings.add(`不支持实体 ${value}，已跳过；原始文件仍需保留。`) }
  }
  return { parsed, units: { code, name: unitNames[code] ?? `未知单位 (${code})` }, warnings }
}
function layersOf(parsed) {
  const counts = new Map(Object.keys(parsed.tables?.layer?.layers ?? {}).map(name => [name,0]))
  for (const entity of parsed.entities) { const name = entity.layer ?? '0'; counts.set(name,(counts.get(name) ?? 0)+1) }
  for (const block of Object.values(parsed.blocks ?? {})) {
    for (const entity of block.entities ?? []) { const name = entity.layer ?? '0'; if (!counts.has(name)) { counts.set(name,0) } }
  }
  return [...counts].map(([name,entityCount]) => ({ name, entityCount }))
}
/**
 * 标准图幅识别：把「一套图纸」里的每张 A1/A2 图框拆出来。
 *
 * 真实工艺图常见做法是把十几张 A1 图幅并排摆在模型空间里（本仓验收图是 18 张：
 * 两排 × 六列，外加三元酸六列）。整张图铺到一个 16:9 画布上会缩成一条细线，
 * 文字与设备都不可辨认；按图幅分别导入才能得到正常比例的底图。
 *
 * 识别规则只依赖几何，不依赖图层名：
 * - 从 LINE / LWPOLYLINE / POLYLINE 收集水平与垂直边；
 * - 找出「两条同高纵边 + 上下横边」围成的矩形，宽 ≥ 400、高 ≥ 300；
 * - 排除被更大图框包含的内框（标题栏、会签栏）；
 * - 图幅标题取框内唯一的 `（……）` 文本，图号取离标题最近的 4 位数字。
 *
 * 识别不到图框时返回空数组，调用方回落到整图模式，不是错误。
 */
function sheetsOf(parsed) {
  const horizontals = []
  const verticals = []
  const texts = []
  const segment = (a, b) => {
    if (!a || !b) return
    const dx = Math.abs(b.x - a.x)
    const dy = Math.abs(b.y - a.y)
    if (dy < 0.5 && dx >= 300) horizontals.push({ at: (a.y + b.y) / 2, from: Math.min(a.x, b.x), to: Math.max(a.x, b.x) })
    else if (dx < 0.5 && dy >= 300) verticals.push({ at: (a.x + b.x) / 2, from: Math.min(a.y, b.y), to: Math.max(a.y, b.y) })
  }
  // 图框和标题栏常常整块做在 BLOCK 里（本仓验收图每张图幅都是这样），所以这里也要
  // 沿 INSERT 展开；只取边框线与标题文字，不做几何采样，也不产生导入对象。
  const visit = (entity, matrix, path) => {
    if (!entity) return
    if (entity.type === 'INSERT') {
      if (path.includes(entity.name) || path.length >= 16) return
      const block = parsed.blocks?.[entity.name]
      if (!block) return
      const next = multiply(matrix, blockMatrix(entity, block, 0, 0))
      for (const child of block.entities ?? []) visit(child, next, [...path, entity.name])
      return
    }
    if (entity.type === 'LINE') {
      segment(point(entity.vertices?.[0] ?? { x: 0, y: 0 }, matrix), point(entity.vertices?.[1] ?? { x: 0, y: 0 }, matrix))
    } else if (entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE') {
      const vertices = (entity.vertices ?? []).map((vertex) => point(vertex, matrix))
      for (let index = 0; index < vertices.length; index++) {
        segment(vertices[index], vertices[(index + 1) % vertices.length])
      }
    } else if (entity.type === 'TEXT' || entity.type === 'MTEXT') {
      const position = entity.startPoint ?? entity.position
      const text = String(entity.text ?? '').replace(/\\P/g, '\n').trim()
      if (!position || !text) return
      texts.push({
        text,
        x: point(position, matrix).x,
        y: point(position, matrix).y,
        size: (entity.textHeight ?? entity.height ?? 0) * Math.hypot(matrix[0], matrix[1])
      })
    }
  }
  for (const entity of parsed.entities ?? []) visit(entity, identity, [])
  const merge = (segments) => {
    const sorted = [...segments].sort((a, b) => a.at - b.at || a.from - b.from)
    const merged = []
    for (const value of sorted) {
      const last = merged[merged.length - 1]
      if (last && Math.abs(last.at - value.at) < 0.5 && value.from <= last.to + 1 && value.to >= last.from - 1) {
        last.from = Math.min(last.from, value.from)
        last.to = Math.max(last.to, value.to)
      } else merged.push({ ...value })
    }
    return merged
  }
  const H = merge(horizontals)
  const V = merge(verticals)
  const frames = []
  for (const left of V) {
    for (const right of V) {
      const width = right.at - left.at
      if (width < 400 || width > 3000) continue
      const height = left.to - left.from
      if (height < 300 || height > 2000) continue
      if (Math.abs(right.from - left.from) > 1 || Math.abs(right.to - left.to) > 1) continue
      const aspect = width / height
      if (aspect < 0.9 || aspect > 2.5) continue
      const bottom = H.find((line) => Math.abs(line.at - left.from) < 0.8 && line.from <= left.at + 1 && line.to >= right.at - 1)
      const top = H.find((line) => Math.abs(line.at - left.to) < 0.8 && line.from <= left.at + 1 && line.to >= right.at - 1)
      if (!bottom || !top) continue
      const frame = { minX: left.at, maxX: right.at, minY: left.from, maxY: left.to }
      if (!frames.some((item) => Math.abs(item.minX - frame.minX) < 1 && Math.abs(item.minY - frame.minY) < 1)) frames.push(frame)
    }
  }
  // 内框（标题栏、会签栏、设备框）也可能落在 0.9–2.5 的比例区间，按「被包含」剔除。
  const outer = frames.filter((frame) =>
    !frames.some((other) => other !== frame && other.minX <= frame.minX + 1 && other.maxX >= frame.maxX - 1 && other.minY <= frame.minY + 1 && other.maxY >= frame.maxY - 1)
  )
  return outer
    .sort((a, b) => Math.round(b.maxY * 100) - Math.round(a.maxY * 100) || a.minX - b.minX)
    .map((frame, index) => {
      const inside = texts.filter((text) => text.x >= frame.minX && text.x <= frame.maxX && text.y >= frame.minY && text.y <= frame.maxY)
      const title = inside.find((text) => /^（.+）$/.test(text.text))
      const number = title
        ? inside
              .filter((text) => /^\d{4}$/.test(text.text))
              .map((text) => ({ text: text.text, distance: Math.hypot(text.x - title.x, text.y - title.y) }))
              .filter((item) => item.distance < 400)
              .sort((a, b) => a.distance - b.distance)[0]?.text
        : undefined
      const label = [title?.text, number].filter(Boolean).join(' ')
      // 图幅内的线段与文字数：UI 用它默认选中「内容最多」的一张，避免用户第一眼
      // 又看到整张图缩成细线。边框本身也算 4 段，对排序没有影响。
      const insideSegments =
        H.filter((line) => line.at >= frame.minY && line.at <= frame.maxY && line.to >= frame.minX && line.from <= frame.maxX).length +
        V.filter((line) => line.at >= frame.minX && line.at <= frame.maxX && line.to >= frame.minY && line.from <= frame.maxY).length
      return {
        id: `sheet-${index + 1}`,
        name: label || `图幅 ${index + 1}`,
        title: title?.text ?? '',
        number: number ?? '',
        entityCount: insideSegments + inside.length,
        ...frame
      }
    })
}

export function inspectDxf(text) {
  const { parsed, units, warnings } = parse(text)
  return { layers: layersOf(parsed), units, warnings: [...warnings], sheets: sheetsOf(parsed) }
}
function collect(parsed, selected, warnings, limit = 500, viewport = undefined) {
  const items = []
  let visited = 0
  const intersects = (points) => {
    if (!viewport) return true
    const box = bounds(points)
    return !(box.maxX < viewport.minX || box.minX > viewport.maxX || box.maxY < viewport.minY || box.minY > viewport.maxY)
  }
  const append = (item) => {
    if (!intersects(item.points)) return
    items.push(item)
    if (items.length > limit) { throw new CadImportError('objectLimit',`导入结果超过 ${limit} 个对象，请减少所选图层后重新导入；未截断图纸。`) }
  }
  function visit(entity, matrix, inherited, path) {
    if (++visited > 1000000) { throw new CadImportError('expansionLimit','块展开超过安全上限，请拆分图纸或按图层导入。') }
    const layer = (!entity.layer || entity.layer === '0') ? inherited : entity.layer
    if (entity.type === 'INSERT') {
      if (path.includes(entity.name) || path.length >= 16) { throw new CadImportError('blockRecursion',`块 ${entity.name} 循环引用或嵌套超过 16 层。`) }
      const block = parsed.blocks?.[entity.name]
      if (!block) { warnings.add(`块 ${entity.name} 不存在，已跳过。`); return }
      const rows = entity.rowCount ?? 1, columns = entity.columnCount ?? 1
      if (!Number.isInteger(rows) || !Number.isInteger(columns) || rows < 1 || columns < 1 || rows*columns > 10000) { throw new CadImportError('expansionLimit','块阵列超过安全上限。') }
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          const next = multiply(matrix,blockMatrix(entity,block,column,row))
          for (const child of block.entities ?? []) { visit(child,next,layer,[...path,entity.name]) }
        }
      }
      return
    }
    if (selected && !selected.has(layer)) { return }
    if (!supported.has(entity.type)) { warnings.add(`不支持实体 ${entity.type}，已跳过。`); return }
    if (entity.extrusionDirection?.z < 0 || entity.extrusionDirection?.x || entity.extrusionDirection?.y) { warnings.add(`实体 ${entity.handle ?? entity.type} 使用非默认 OCS，已跳过；请先在 CAD 中展平到 XY 平面。`); return }
    const source = { entityType: entity.type, handle: entity.handle ?? null, layer, blockPath: [...path], original: structuredClone(entity), matrix: [...matrix] }
    if (entity.type === 'TEXT' || entity.type === 'MTEXT') {
      const text = String(entity.text ?? '').replace(/\\P/g,'\n').replace(/\\[A-Za-z][^;]*;/g,'').replace(/[{}]/g,'')
      if (!text.trim()) { return }
      if (text.length > 2000) { throw new CadImportError('textLimit','CAD 单个文本超过 2000 字，请在 CAD 中拆分。') }
      const position = point(entity.startPoint ?? entity.position,matrix)
      const size = (entity.textHeight ?? entity.height ?? 10)*Math.hypot(matrix[0],matrix[1])
      append({ points: [position,{ x: position.x + text.length*size*0.65, y: position.y+size }], text, size, source })
      warnings.add('文字按纯文本水平排版；旋转、对齐和 MTEXT 富文本格式保存在来源记录中。')
      return
    }
    const points = entityPoints(entity)?.map(p => point(p,matrix)) ?? []
    if (points.length < 2) { warnings.add(`实体 ${entity.handle ?? entity.type} 无有效几何，已跳过。`); return }
    for (let start = 0; start < points.length-1; start += 63) { append({ points: points.slice(start,start+64), source }) }
  }
  for (const entity of parsed.entities) { visit(entity,identity,'0',[]) }
  return items
}
/**
 * 可编辑导入与底图导入共用的解析入口。
 *
 * `maxObjects` 默认 500（与 `validateScene` 的场景上限一致）；底图模式传 `Infinity`：
 * 底图不生成 DrawingShape，不受场景对象数限制，但块展开遍历上限仍然生效。
 * `viewport` 用模型空间坐标裁剪（单张图幅），两条导入路径共用同一套过滤。
 */
export function collectDxfItems(text, options = {}) {
  const { parsed, units, warnings } = parse(text)
  const items = collect(parsed, options.layers ? new Set(options.layers) : null, warnings, options.maxObjects ?? 500, options.viewport)
  return { items, layers: layersOf(parsed), units, warnings: [...warnings] }
}
export function importDxf(text, options = {}) {
  const { items, layers, units, warnings } = collectDxfItems(text, options)
  const width = options.width ?? 1600, height = options.height ?? 1000
  if (![width,height].every(v => Number.isFinite(v) && v >= 320 && v <= 8192)) { throw new CadImportError('canvasSize','画布宽高必须为 320–8192。') }
  if (!items.length) { throw new CadImportError('empty','所选图层中没有可导入图形，请检查图层或将不支持的对象分解后重试。') }
  const extent = bounds(items.flatMap(item => item.points))
  const scale = Math.min((width-64)/Math.max(extent.maxX-extent.minX,1e-9),(height-64)/Math.max(extent.maxY-extent.minY,1e-9))
  const transform = { scale, originX: extent.minX, originY: extent.maxY, padding: 32, flipY: true }
  const sources = Object.create(null)
  const shapes = items.map((item,index) => {
    const id = `cad-${index+1}`
    sources[id] = item.source
    const points = item.points.map(p => ({ x: 32+(p.x-extent.minX)*scale, y: 32+(extent.maxY-p.y)*scale }))
    const box = bounds(points)
    const shape = { id, kind: item.text ? 'text' : 'polyline', x: box.minX, y: box.minY, width: Math.max(1,box.maxX-box.minX), height: Math.max(1,box.maxY-box.minY), scale: 1, rotation: 0, fill: item.text ? '#e2e8f0' : 'none', stroke: '#94a3b8', strokeWidth: 1, text: item.text ?? '', fontSize: Math.max(8,Math.min(256,(item.size ?? 16/scale)*scale)) }
    if (!item.text) { shape.points = points.map(p => ({ x: p.x-box.minX, y: p.y-box.minY })) }
    return shape
  })
  const document = validateScene({ version: 1, width, height, nodes: [], connections: [], shapes })
  return { document, sources, layers, units, warnings, transform }
}
