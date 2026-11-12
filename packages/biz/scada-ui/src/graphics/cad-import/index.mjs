import DxfParser from 'dxf-parser'
import { validateScene } from '../scene.mjs'
import { identity, point, multiply, blockMatrix, entityPoints, bounds } from './geometry.mjs'

export const MAX_CAD_FILE_BYTES = 10 * 1024 * 1024
export class CadImportError extends Error {
  constructor(code, message) { super(message); this.name = 'CadImportError'; this.code = code }
}
const supported = new Set(['LINE','LWPOLYLINE','POLYLINE','CIRCLE','ARC','TEXT','MTEXT','INSERT'])
const unitNames = ['未指定','英寸','英尺','英里','毫米','厘米','米','千米','微英寸','密耳','码','埃','纳米','微米','分米','十米','百米','吉米','天文单位','光年','秒差距','美制测量英尺','美制测量英寸','美制测量码','美制测量英里']
export function validateCadFile(file) {
  if (/\.dwg$/i.test(file.name)) { throw new CadImportError('dwgUnsupported','不支持直接读取 DWG，请在 CAD 软件中另存为 ASCII DXF 后导入。') }
  if (!/\.dxf$/i.test(file.name)) { throw new CadImportError('invalidExtension','请选择 .dxf 文件。') }
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > MAX_CAD_FILE_BYTES) { throw new CadImportError('fileSize','DXF 文件必须大于 0 且不超过 10 MiB。') }
}
function parse(text) {
  if (typeof text !== 'string' || !text.trim()) { throw new CadImportError('empty','DXF 内容为空。') }
  if (/^AC10\d\d|^AutoCAD Binary DXF/.test(text)) { throw new CadImportError('binaryUnsupported','请将 DWG 或二进制 DXF 转换为 ASCII DXF。') }
  if (new TextEncoder().encode(text).length > MAX_CAD_FILE_BYTES) { throw new CadImportError('fileSize','DXF 超过 10 MiB。') }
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
export function inspectDxf(text) {
  const { parsed, units, warnings } = parse(text)
  return { layers: layersOf(parsed), units, warnings: [...warnings] }
}
function collect(parsed, selected, warnings) {
  const items = []
  let visited = 0
  const append = (item) => {
    items.push(item)
    if (items.length > 500) { throw new CadImportError('objectLimit','导入结果超过 500 个对象，请减少所选图层后重新导入；未截断图纸。') }
  }
  function visit(entity, matrix, inherited, path) {
    if (++visited > 100000) { throw new CadImportError('expansionLimit','块展开超过安全上限，请拆分图纸或按图层导入。') }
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
export function importDxf(text, options = {}) {
  const { parsed, units, warnings } = parse(text)
  const width = options.width ?? 1600, height = options.height ?? 1000
  if (![width,height].every(v => Number.isFinite(v) && v >= 320 && v <= 8192)) { throw new CadImportError('canvasSize','画布宽高必须为 320–8192。') }
  const items = collect(parsed,options.layers ? new Set(options.layers) : null,warnings)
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
  return { document, sources, layers: layersOf(parsed), units, warnings: [...warnings], transform }
}
