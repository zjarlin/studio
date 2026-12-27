// 标准 SVG ⇄ 图元部件（parts）。
//
// 这是「让 AI 画图元」的标准入口：任何模型都只会写标准 SVG，不需要学本项目的模板方言。
// 纯函数，不碰 DOM：XML 解析、变换烘焙、取色映射都在这里，Node 里可直接测试。
//
// 支持：<svg viewBox>、<g>、transform（translate/scale/rotate/matrix/skewX/skewY）、
//       rect/circle/ellipse/line/path/polygon/polyline/text/tspan/image、
//       fill/stroke/stroke-width/font-size/text-anchor 的继承、
//       style 属性里的同名声明、<defs> 渐变按首个色标取色、<title>/<desc>/注释忽略。
// 不支持：<use>/<symbol>/<clipPath>/<mask>/<filter>/<pattern>/<style> 的 CSS 规则、
//       动画与外链资源——遇到时给出可执行的替代写法，而不是默默画错。
//
// 颜色一律映射到图元调色板（none/body/outline/muted/accent/accentDim/warm），
// 因为落库协议只接受 token；映射规则见 mapColor。
// 反向的 parts → SVG 只用于把旧静态图元还原成可编辑源码，不进入运行时渲染链。

import { mapColor } from './svg-color.mjs'

export { SVG_SYMBOL_PALETTE, mapColor } from './svg-color.mjs'

/** 单个图元的部件上限；与前后端校验一致。 */
export const SVG_SYMBOL_MAX_PARTS = 128

const SUPPORTED = new Set([
  'svg', 'g', 'defs', 'lineargradient', 'radialgradient', 'stop', 'title', 'desc',
  'metadata', 'text', 'tspan', 'rect', 'circle', 'ellipse', 'line', 'path', 'polygon',
  'polyline', 'image'
])

/** 这些元素不是「画不出来」，而是需要用户让 AI 换一种写法；错误信息直接给改法。 */
const UNSUPPORTED = {
  use: '不支持 <use> 引用：请让 AI 把被引用的内容展开成普通图形，不要用 <symbol>/<use>',
  symbol: '不支持 <symbol> 定义：请让 AI 展开成普通 <g> 图形',
  clippath: '不支持 <clipPath> 裁剪：请让 AI 直接画裁剪后的形状',
  mask: '不支持 <mask> 蒙版：请让 AI 直接画合成后的形状',
  filter: '不支持 <filter> 滤镜：请让 AI 去掉滤镜，用色块和线条表达',
  pattern: '不支持 <pattern> 图案填充：请让 AI 展开成重复的普通图形',
  style: '不支持 <style> 样式块：请让 AI 把样式写成元素上的 fill/stroke 属性',
  script: '不接受 <script>：图元只描述几何',
  foreignobject: '不接受 <foreignObject>：图元只描述几何',
  iframe: '不接受 <iframe>：图元只描述几何',
  animate: '不支持动画：运行态变化请用图元状态与事件绑定',
  animatetransform: '不支持动画：运行态变化请用图元状态与事件绑定'
}

/** 编译失败时带行列，编辑器可以直接定位到出错处。 */
export class SvgSymbolError extends Error {
  constructor(message, source = '', offset = 0) {
    const { line, column } = positionOf(source, offset)
    super(source ? `第 ${line} 行第 ${column} 列：${message}` : message)
    this.name = 'SvgSymbolError'
    this.line = line
    this.column = column
    this.detail = message
  }
}

/**
 * 标准 SVG 源码 → 图元 parts。
 *
 * @param {string} source 完整的 <svg> 文本（Markdown 代码块围栏会被自动剥掉）
 * @param {{ width?: number, height?: number }} size 目标图元尺寸，默认 128×128
 * @returns {{ parts: object[], warnings: string[], viewBox: {x:number,y:number,width:number,height:number}, scale: number }}
 */
export function svgSymbolParts(source, { width = 128, height = 128 } = {}) {
  const text = normalizeSource(String(source ?? ''))
  if (!text.trim()) throw new SvgSymbolError('SVG 内容为空：请粘贴完整的 <svg> 代码')
  const warnings = []
  const root = parseXml(text)
  const viewBox = readViewBox(root)
  const scale = Math.min(width / viewBox.width, height / viewBox.height)
  // viewBox → 图元坐标：等比缩放 + 居中。图元本身就是 128 见方，不保留原始画布留白。
  const base = [
    scale, 0, 0, scale,
    (width - viewBox.width * scale) / 2 - viewBox.x * scale,
    (height - viewBox.height * scale) / 2 - viewBox.y * scale
  ]
  const gradients = collectGradients(root)
  const parts = []
  const state = {
    source: text,
    parts,
    warnings,
    gradients,
    inherited: { fill: '#000000', stroke: 'none', strokeWidth: 1, fontSize: 16, textAnchor: 'start' }
  }
  for (const node of root.children) {
    if (node.type !== 'element') continue
    // 允许省略外层 <svg>：直接贴一组图形也能用。
    renderElement(node, base, state, node.tag !== 'svg' && node.tag !== 'g')
  }
  if (parts.length === 0) throw new SvgSymbolError('SVG 里没有可绘制的图形：请确认包含 rect/circle/path 等元素')
  if (parts.length > SVG_SYMBOL_MAX_PARTS) {
    throw new SvgSymbolError(`图形太复杂（${parts.length} 个部件，上限 ${SVG_SYMBOL_MAX_PARTS}）：请让 AI 合并同色路径`)
  }
  return { parts, warnings, viewBox, scale }
}

function escapeXml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&apos;'
    })[char]
  )
}

/**
 * 图元部件 → 标准 SVG 源码。
 *
 * 只用于把旧静态图元还原成可编辑源码；画布和运行态仍消费 parts，不解析这里生成的文本。
 * 调色板 token 原样写入，因此源码再次编译不会改变语义色。
 *
 * @param {object[]} parts 图元部件
 * @param {{ width?: number, height?: number }} size 图元尺寸，默认 128×128
 * @returns {string}
 */
export function svgSourceFromParts(parts, { width = 128, height = 128 } = {}) {
  if (!Array.isArray(parts) || parts.length === 0) {
    throw new SvgSymbolError('没有可导出为 SVG 的图元部件')
  }
  const elements = parts.map((part) => {
    const id = part?.id ? ` id="${escapeXml(part.id)}"` : ''
    if (part?.image !== undefined) {
      return `<image${id} href="${escapeXml(part.image)}" x="${part.x}" y="${part.y}" width="${part.width}" height="${part.height}" preserveAspectRatio="xMidYMid meet"/>`
    }
    if (part?.text !== undefined) {
      return `<text${id} x="${part.x}" y="${part.y}" text-anchor="middle" font-size="${part.fontSize}" fill="${escapeXml(part.fill)}">${escapeXml(part.text)}</text>`
    }
    return `<path${id} d="${escapeXml(part?.d)}" fill="${escapeXml(part?.fill ?? 'none')}" stroke="${escapeXml(part?.stroke ?? 'none')}" stroke-width="${part?.strokeWidth ?? 0}" stroke-linecap="round" stroke-linejoin="round"/>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n  ${elements.join('\n  ')}\n</svg>`
}

/** 给 AI 的固定提示词：说清输出格式与限制，模型换哪个都能照着画。 */
export const SVG_SYMBOL_PROMPT = `你是一名工业 SCADA 图元设计师。请只输出一个完整的标准 SVG，不要解释、不要 Markdown 围栏。

格式要求：
1. 根元素写 <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">；其它 viewBox 也会被等比缩放到 128×128。
2. 只用这些元素：g、rect、circle、ellipse、line、path、polygon、polyline、text。
   不要用 use、symbol、clipPath、mask、filter、pattern、style、image，也不要写脚本、动画、事件属性或 style="" 内联样式。
3. 颜色直接写十六进制或 none，例如主体 #1e3a8a、描边 #0f172a、次要细节 #94a3b8、强调 #38bdf8、警示 #f59e0b；
   导入时会按语义映射到深浅两套主题的调色板，所以不要依赖具体色值。
4. 线条用 stroke + stroke-width（128 画布取 2～4），面用 fill，空心写 fill="none"。
5. 图形要简洁可辨认：主体占画布 80% 左右，细节不要碎于 1 像素；需要分组变换就用 <g transform="translate/scale/rotate">。
6. 文字用 <text x y font-size>，最多两行，内容短（设备名、位号或单位）。
7. 渐变只会取首个色标；不要用位图。

图元必须完成编译并通过 validateSymbolDefinition。未编译源码或未校验定义不能当作可用图元。`

// ---------- 源码准备 ----------

/** 模型经常把 SVG 包在 ```svg 围栏里；粘贴时自动剥离，不让用户手工删。 */
export function stripFence(source) {
  const match = /^\s*```[a-zA-Z]*\s*\n([\s\S]*?)\n?\s*```\s*$/.exec(source)
  return match ? match[1] : source
}

/** 模型还常写「这是图标：<svg…>…</svg> 说明」；只取 <svg> 本体，前后说明文字自动丢掉。 */
export function normalizeSource(source) {
  const text = stripFence(source).trim()
  const start = text.search(/<svg\b/i)
  if (start < 0) return text
  const end = text.lastIndexOf('</svg>')
  return end > start ? text.slice(start, end + '</svg>'.length) : text.slice(start)
}

function readViewBox(root) {
  const svg = root.children.find((node) => node.type === 'element' && node.tag === 'svg')
  const attrs = svg?.attrs ?? {}
  const box = attrs.viewbox
  if (typeof box === 'string') {
    const values = box.trim().split(/[\s,]+/).map(Number)
    if (values.length === 4 && values.every((value) => Number.isFinite(value)) && values[2] > 0 && values[3] > 0) {
      return { x: values[0], y: values[1], width: values[2], height: values[3] }
    }
  }
  const width = Number(attrs.width)
  const height = Number(attrs.height)
  if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
    return { x: 0, y: 0, width, height }
  }
  // 没有 viewBox 也没有宽高：按图元默认 128 见方处理，常见于模型只写内部图形。
  return { x: 0, y: 0, width: 128, height: 128 }
}

// ---------- XML 解析 ----------

function parseXml(source) {
  const root = { type: 'root', children: [] }
  const stack = [root]
  let i = 0
  while (i < source.length) {
    if (source.startsWith('<!--', i)) {
      const close = source.indexOf('-->', i)
      i = close === -1 ? source.length : close + 3
      continue
    }
    if (source.startsWith('<![CDATA[', i)) {
      const close = source.indexOf(']]>', i)
      const end = close === -1 ? source.length : close
      pushText(stack[stack.length - 1], source.slice(i + 9, end), i)
      i = close === -1 ? source.length : close + 3
      continue
    }
    if (source.startsWith('<?', i) || source.startsWith('<!', i)) {
      const close = source.indexOf('>', i)
      i = close === -1 ? source.length : close + 1
      continue
    }
    if (source[i] === '<') {
      if (source[i + 1] === '/') {
        const close = source.indexOf('>', i)
        if (close === -1) throw new SvgSymbolError('标签没有闭合', source, i)
        const tag = source.slice(i + 2, close).trim().toLowerCase()
        const open = stack.pop()
        if (!open || open.tag !== tag) throw new SvgSymbolError(`多余的 </${tag}>`, source, i)
        i = close + 1
        continue
      }
      const open = readOpenTag(source, i)
      const node = { type: 'element', tag: open.tag, attrs: open.attrs, offset: i, children: [] }
      stack[stack.length - 1].children.push(node)
      // SVG 是 XML：path 等图形既可自闭合，也可使用显式结束标签。
      if (!open.selfClosing) stack.push(node)
      i = open.end
      continue
    }
    const next = source.indexOf('<', i)
    const end = next === -1 ? source.length : next
    pushText(stack[stack.length - 1], source.slice(i, end), i)
    i = end
  }
  if (stack.length > 1) {
    throw new SvgSymbolError(`标签 <${stack[stack.length - 1].tag}> 没有闭合`, source, stack[stack.length - 1].offset)
  }
  return root
}

function pushText(parent, raw, offset) {
  if (!raw.trim()) return
  parent.children.push({ type: 'text', value: decodeEntities(raw), offset })
}

function readOpenTag(source, start) {
  const match = /^<\s*([A-Za-z][\w:-]*)/.exec(source.slice(start))
  if (!match) throw new SvgSymbolError('无法识别的标签', source, start)
  const tag = match[1].toLowerCase()
  if (UNSUPPORTED[tag]) throw new SvgSymbolError(UNSUPPORTED[tag], source, start)
  if (!SUPPORTED.has(tag)) {
    throw new SvgSymbolError(`不支持的标签 <${tag}>：只用 g/rect/circle/ellipse/line/path/polygon/polyline/text`, source, start)
  }
  let i = start + match[0].length
  /** @type {Record<string, string | boolean>} */
  const attrs = {}
  for (;;) {
    while (i < source.length && /\s/.test(source[i])) i++
    if (i >= source.length) throw new SvgSymbolError(`<${tag}> 没有闭合`, source, start)
    if (source[i] === '>') {
      mergeStyle(attrs, source, start)
      return { tag, attrs, selfClosing: false, end: i + 1 }
    }
    if (source.startsWith('/>', i)) {
      mergeStyle(attrs, source, start)
      return { tag, attrs, selfClosing: true, end: i + 2 }
    }
    const attr = /^([^\s=/>]+)/.exec(source.slice(i))
    if (!attr) throw new SvgSymbolError('无法识别的属性', source, i)
    const offset = i
    i += attr[0].length
    while (i < source.length && /\s/.test(source[i])) i++
    /** @type {string | boolean} */
    let value = true
    if (source[i] === '=') {
      i++
      while (i < source.length && /\s/.test(source[i])) i++
      const quote = source[i]
      if (quote !== '"' && quote !== "'") throw new SvgSymbolError('属性值必须加引号', source, i)
      const close = source.indexOf(quote, i + 1)
      if (close === -1) throw new SvgSymbolError('属性值没有闭合', source, i)
      value = decodeEntities(source.slice(i + 1, close))
      i = close + 1
    }
    // SVG 属性大小写敏感，但模型常写 viewbox / font-size；统一小写存，读取时两种都认。
    attrs[attr[0].toLowerCase()] = value
    if (/^on/i.test(attr[0])) throw new SvgSymbolError('不接受事件属性：事件属于画布上的图元实例', source, offset)
  }
}

/** style="fill:#fff;stroke-width:2" 覆盖同名表现属性（与浏览器一致）。 */
function mergeStyle(attrs, source, offset) {
  const style = attrs.style
  if (typeof style !== 'string') return
  delete attrs.style
  for (const declaration of style.split(';')) {
    const index = declaration.indexOf(':')
    if (index <= 0) continue
    const name = declaration.slice(0, index).trim().toLowerCase()
    const value = declaration.slice(index + 1).trim()
    if (name && value) attrs[name] = value
  }
}

function decodeEntities(value) {
  return String(value)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

// ---------- 渲染 ----------

function collectGradients(root) {
  const gradients = new Map()
  const walk = (node) => {
    for (const child of node.children) {
      if (child.type !== 'element') continue
      if (child.tag === 'lineargradient' || child.tag === 'radialgradient') {
        if (typeof child.attrs.id === 'string') gradients.set(child.attrs.id, firstStopColor(child))
      }
      walk(child)
    }
  }
  walk(root)
  return gradients
}

function firstStopColor(node) {
  for (const child of node.children) {
    if (child.type !== 'element' || child.tag !== 'stop') continue
    const color = child.attrs['stop-color']
    if (typeof color === 'string') return color
  }
  return undefined
}

function renderChildren(node, matrix, state, element) {
  for (const child of node.children) {
    if (child.type === 'text') {
      // 根级裸文本在浏览器里也画不出来；明确报错，避免图形少一块还找不到原因。
      if (element) throw new SvgSymbolError('文本必须写在 <text> 里', state.source, child.offset)
      continue
    }
    renderElement(child, matrix, state, element)
  }
}

function renderElement(node, matrix, state, element) {
  if (node.tag === 'svg' || node.tag === 'g') {
    // 容器的 fill/stroke/stroke-width/font-size 按 SVG 规则被后代继承，这层必须带下去。
    const inherited = styleOf(node, state.inherited)
    // 整组透明等于看不见，直接跳过，省得生成一堆不可见部件。
    if (number(inherited.opacity, 1) === 0) return
    renderChildren(
      node,
      multiply(matrix, readTransform(node.attrs.transform)),
      { ...state, inherited },
      element && node.tag === 'svg'
    )
    return
  }
  if (node.tag === 'defs' || node.tag === 'lineargradient' || node.tag === 'radialgradient' ||
      node.tag === 'stop' || node.tag === 'title' || node.tag === 'desc' || node.tag === 'metadata') {
    return
  }
  if (node.tag === 'tspan') {
    throw new SvgSymbolError('<tspan> 只能写在 <text> 里', state.source, node.offset)
  }
  const local = multiply(matrix, readTransform(node.attrs.transform))
  const style = styleOf(node, state.inherited)
  if (number(style.opacity, 1) === 0) return

  if (node.tag === 'text') {
    emitText(node, local, style, state)
    return
  }
  if (node.tag === 'image') {
    emitImage(node, local, state)
    return
  }
  const d = localPath(node, state)
  if (!d) return
  state.parts.push({
    id: nextId(state),
    d: transformPath(d, local),
    fill: colorToken(style.fill, state),
    stroke: colorToken(style.stroke, state),
    strokeWidth: round(Math.min(32, Math.max(0, number(style['stroke-width'], 1) * scaleOf(local))))
  })
}

/** 表现属性的继承：子元素没写就沿用父级，写了就覆盖（与浏览器一致）。 */
function styleOf(node, inherited) {
  const style = { ...inherited }
  for (const key of ['fill', 'stroke', 'stroke-width', 'font-size', 'text-anchor', 'opacity', 'fill-opacity', 'stroke-opacity']) {
    if (node.attrs[key] !== undefined) style[key] = node.attrs[key]
  }
  return style
}

function emitText(node, matrix, style, state) {
  const text = collectText(node).replace(/\s+/g, ' ').trim()
  if (!text) return
  const fontSize = Math.min(256, Math.max(1, number(style['font-size'], 16) * scaleOf(matrix)))
  const point = applyMatrix(matrix, number(node.attrs.x, 0), number(node.attrs.y, 0))
  // parts 只支持居中文本：按字符宽度估算，把 start/end 锚点折算成中心点。
  const anchor = String(node.attrs['text-anchor'] ?? style['text-anchor'] ?? 'start').toLowerCase()
  let x = point.x
  if (anchor === 'middle') x = point.x
  else {
    const estimate = estimateTextWidth(text, fontSize)
    x = anchor === 'end' ? point.x - estimate / 2 : point.x + estimate / 2
  }
  state.parts.push({
    id: nextId(state),
    text: text.slice(0, 200),
    x: round(x),
    y: round(point.y),
    fontSize: round(fontSize),
    fill: colorToken(style.fill, state)
  })
}

function emitImage(node, matrix, state) {
  const href = node.attrs.href ?? node.attrs['xlink:href']
  const source = typeof href === 'string' ? href : ''
  if (!/^data:image\/(png|jpeg);base64,/i.test(source) && !/^data:image\/svg\+xml;charset=utf-8,/i.test(source)) {
    throw new SvgSymbolError('图片只接受内嵌的 data: PNG/JPEG/SVG；外链图片会被画布拒绝', state.source, node.offset)
  }
  const box = transformRect(matrix, {
    x: number(node.attrs.x, 0),
    y: number(node.attrs.y, 0),
    width: number(node.attrs.width, 128),
    height: number(node.attrs.height, 128)
  })
  if (box.width <= 0 || box.height <= 0) return
  state.parts.push({ id: nextId(state), image: source, ...box })
}

function collectText(node) {
  let out = ''
  for (const child of node.children) {
    if (child.type === 'text') out += child.value
    else if (child.tag === 'tspan') out += collectText(child)
  }
  return out
}

function colorToken(value, state) {
  if (typeof value !== 'string') return 'outline'
  const reference = /^url\(\s*['"]?#([^)'"]+)['"]?\s*\)$/.exec(value.trim())
  if (reference) {
    const stop = state.gradients.get(reference[1])
    if (stop === undefined) {
      state.warnings.push(`渐变 #${reference[1]} 没有找到色标，已按 muted 处理`)
      return 'muted'
    }
    return mapColor(stop) ?? 'muted'
  }
  return mapColor(value) ?? 'outline'
}

function nextId(state) {
  return `s${state.parts.length}`
}

// ---------- 几何 ----------

function localPath(node, state) {
  const n = (key, fallback = 0) => number(node.attrs[key], fallback)
  switch (node.tag) {
    case 'rect': {
      const x = n('x'), y = n('y'), w = n('width'), h = n('height')
      if (w <= 0 || h <= 0) return ''
      const rx = Math.min(Math.max(n('rx', n('ry', 0)), 0), w / 2)
      const ry = Math.min(Math.max(n('ry', n('rx', 0)), 0), h / 2)
      if (rx <= 0 || ry <= 0) return `M${round(x)} ${round(y)}H${round(x + w)}V${round(y + h)}H${round(x)}Z`
      return `M${round(x + rx)} ${round(y)}H${round(x + w - rx)}A${round(rx)} ${round(ry)} 0 0 1 ${round(x + w)} ${round(y + ry)}V${round(y + h - ry)}A${round(rx)} ${round(ry)} 0 0 1 ${round(x + w - rx)} ${round(y + h)}H${round(x + rx)}A${round(rx)} ${round(ry)} 0 0 1 ${round(x)} ${round(y + h - ry)}V${round(y + ry)}A${round(rx)} ${round(ry)} 0 0 1 ${round(x + rx)} ${round(y)}Z`
    }
    case 'circle':
    case 'ellipse': {
      const cx = n('cx'), cy = n('cy')
      const rx = n(node.tag === 'circle' ? 'r' : 'rx')
      const ry = n(node.tag === 'circle' ? 'r' : 'ry')
      if (rx <= 0 || ry <= 0) return ''
      return `M${round(cx - rx)} ${round(cy)}A${round(rx)} ${round(ry)} 0 1 0 ${round(cx + rx)} ${round(cy)}A${round(rx)} ${round(ry)} 0 1 0 ${round(cx - rx)} ${round(cy)}Z`
    }
    case 'line':
      return `M${round(n('x1'))} ${round(n('y1'))}L${round(n('x2'))} ${round(n('y2'))}`
    case 'polygon':
      return pointsPath(node.attrs.points, true, state, node)
    case 'polyline':
      return pointsPath(node.attrs.points, false, state, node)
    case 'path': {
      const d = node.attrs.d
      if (typeof d !== 'string' || !d.trim()) return ''
      return d
    }
    default:
      return ''
  }
}

function pointsPath(value, close, state, node) {
  const list = String(value ?? '').trim().split(/[\s,]+/).filter(Boolean).map(Number)
  if (list.length < 4 || list.length % 2 !== 0 || list.some((item) => !Number.isFinite(item))) {
    throw new SvgSymbolError(`points 需要偶数个坐标：${value}`, state.source, node.offset)
  }
  let d = ''
  for (let i = 0; i < list.length; i += 2) d += `${i === 0 ? 'M' : 'L'}${round(list[i])} ${round(list[i + 1])}`
  return close ? d + 'Z' : d
}

// ---------- 变换 ----------

const IDENTITY = [1, 0, 0, 1, 0, 0]

/** 列向量约定：[a b c d e f] 表示 x' = ax + cy + e，y' = bx + dy + f。 */
function multiply(m, n) {
  if (n === IDENTITY) return m
  if (m === IDENTITY) return n
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5]
  ]
}

function applyMatrix(m, x, y) {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] }
}

function scaleOf(m) {
  return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1
}

export function readTransform(value) {
  const text = String(value ?? '').trim()
  if (!text) return IDENTITY
  let matrix = IDENTITY
  const pattern = /([a-zA-Z]+)\s*\(([^)]*)\)/g
  let match
  while ((match = pattern.exec(text))) {
    const name = match[1].toLowerCase()
    const args = match[2].split(/[\s,]+/).filter(Boolean).map(Number)
    if (args.some((item) => !Number.isFinite(item))) continue
    matrix = multiply(matrix, transformOf(name, args))
  }
  return matrix
}

function transformOf(name, args) {
  switch (name) {
    case 'translate':
      return [1, 0, 0, 1, args[0] ?? 0, args[1] ?? 0]
    case 'scale': {
      const sx = args[0] ?? 1
      return [sx, 0, 0, args[1] ?? sx, 0, 0]
    }
    case 'rotate': {
      const angle = (args[0] ?? 0) * Math.PI / 180
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      const rotation = [cos, sin, -sin, cos, 0, 0]
      if (args.length < 3) return rotation
      const cx = args[1]
      const cy = args[2]
      return multiply(multiply([1, 0, 0, 1, cx, cy], rotation), [1, 0, 0, 1, -cx, -cy])
    }
    case 'matrix':
      return args.length === 6 ? args : IDENTITY
    case 'skewx':
      return [1, 0, Math.tan((args[0] ?? 0) * Math.PI / 180), 1, 0, 0]
    case 'skewy':
      return [1, Math.tan((args[0] ?? 0) * Math.PI / 180), 0, 1, 0, 0]
    default:
      return IDENTITY
  }
}

function transformRect(m, rect) {
  const corners = [
    applyMatrix(m, rect.x, rect.y),
    applyMatrix(m, rect.x + rect.width, rect.y),
    applyMatrix(m, rect.x, rect.y + rect.height),
    applyMatrix(m, rect.x + rect.width, rect.y + rect.height)
  ]
  const xs = corners.map((corner) => corner.x)
  const ys = corners.map((corner) => corner.y)
  return {
    x: round(Math.min(...xs)),
    y: round(Math.min(...ys)),
    width: round(Math.max(...xs) - Math.min(...xs)),
    height: round(Math.max(...ys) - Math.min(...ys))
  }
}

/**
 * 把 affine 变换烘焙进 path 数据：parts 只存 d，画布不再做变换。
 * 相对命令先转绝对，H/V 转 L，S/T 补出显式控制点，再统一变换坐标。
 */
export function transformPath(d, matrix) {
  if (matrix === IDENTITY) return d
  const tokens = String(d).match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? []
  const out = []
  let i = 0
  let command = ''
  let cx = 0
  let cy = 0
  let startX = 0
  let startY = 0
  let lastControl = null
  let lastQuadControl = null
  const next = () => Number(tokens[i++])
  const move = (x, y, relative) => {
    cx = relative ? cx + x : x
    cy = relative ? cy + y : y
    const point = applyMatrix(matrix, cx, cy)
    out.push(`M${round(point.x)} ${round(point.y)}`)
  }
  const line = (x, y, relative) => {
    cx = relative ? cx + x : x
    cy = relative ? cy + y : y
    const point = applyMatrix(matrix, cx, cy)
    out.push(`L${round(point.x)} ${round(point.y)}`)
  }
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) command = tokens[i++]
    if (!command) break
    const relative = command === command.toLowerCase()
    switch (command.toUpperCase()) {
      case 'M': {
        move(next(), next(), relative)
        startX = cx
        startY = cy
        command = relative ? 'l' : 'L'
        lastControl = null
        lastQuadControl = null
        break
      }
      case 'L':
        line(next(), next(), relative)
        lastControl = null
        lastQuadControl = null
        break
      case 'H':
        line(next(), relative ? 0 : cy, relative)
        lastControl = null
        lastQuadControl = null
        break
      case 'V':
        line(relative ? 0 : cx, next(), relative)
        lastControl = null
        lastQuadControl = null
        break
      case 'C': {
        const control1 = { x: next(), y: next() }
        const control2 = { x: next(), y: next() }
        const end = { x: next(), y: next() }
        const abs1 = absolutePoint(control1, cx, cy, relative)
        const abs2 = absolutePoint(control2, cx, cy, relative)
        cx = relative ? cx + end.x : end.x
        cy = relative ? cy + end.y : end.y
        const p1 = applyMatrix(matrix, abs1.x, abs1.y)
        const p2 = applyMatrix(matrix, abs2.x, abs2.y)
        const p3 = applyMatrix(matrix, cx, cy)
        out.push(`C${round(p1.x)} ${round(p1.y)} ${round(p2.x)} ${round(p2.y)} ${round(p3.x)} ${round(p3.y)}`)
        lastControl = abs2
        lastQuadControl = null
        break
      }
      case 'S': {
        const control2 = { x: next(), y: next() }
        const end = { x: next(), y: next() }
        const reflected = lastControl ? { x: 2 * cx - lastControl.x, y: 2 * cy - lastControl.y } : { x: cx, y: cy }
        const abs2 = absolutePoint(control2, cx, cy, relative)
        cx = relative ? cx + end.x : end.x
        cy = relative ? cy + end.y : end.y
        const p1 = applyMatrix(matrix, reflected.x, reflected.y)
        const p2 = applyMatrix(matrix, abs2.x, abs2.y)
        const p3 = applyMatrix(matrix, cx, cy)
        out.push(`C${round(p1.x)} ${round(p1.y)} ${round(p2.x)} ${round(p2.y)} ${round(p3.x)} ${round(p3.y)}`)
        lastControl = abs2
        lastQuadControl = null
        break
      }
      case 'Q': {
        const control = { x: next(), y: next() }
        const end = { x: next(), y: next() }
        const abs = absolutePoint(control, cx, cy, relative)
        cx = relative ? cx + end.x : end.x
        cy = relative ? cy + end.y : end.y
        const p1 = applyMatrix(matrix, abs.x, abs.y)
        const p2 = applyMatrix(matrix, cx, cy)
        out.push(`Q${round(p1.x)} ${round(p1.y)} ${round(p2.x)} ${round(p2.y)}`)
        lastQuadControl = abs
        lastControl = null
        break
      }
      case 'T': {
        const end = { x: next(), y: next() }
        const reflected = lastQuadControl ? { x: 2 * cx - lastQuadControl.x, y: 2 * cy - lastQuadControl.y } : { x: cx, y: cy }
        cx = relative ? cx + end.x : end.x
        cy = relative ? cy + end.y : end.y
        const p1 = applyMatrix(matrix, reflected.x, reflected.y)
        const p2 = applyMatrix(matrix, cx, cy)
        out.push(`Q${round(p1.x)} ${round(p1.y)} ${round(p2.x)} ${round(p2.y)}`)
        lastQuadControl = reflected
        lastControl = null
        break
      }
      case 'A': {
        const rx = next()
        const ry = next()
        const rotation = next()
        const large = next()
        const sweep = next()
        const end = { x: next(), y: next() }
        const abs = absolutePoint(end, cx, cy, relative)
        const endPoint = applyMatrix(matrix, abs.x, abs.y)
        const determinant = matrix[0] * matrix[3] - matrix[1] * matrix[2]
        const sx = Math.hypot(matrix[0], matrix[1]) || 1
        const sy = Math.hypot(matrix[2], matrix[3]) || 1
        const angle = rotation + Math.atan2(matrix[1], matrix[0]) * 180 / Math.PI
        // 反射（det<0）会翻转扫描方向，否则弧会走另一侧。
        const sweepFlag = determinant < 0 ? Number(sweep) ^ 1 : Number(sweep)
        out.push(`A${round(rx * sx)} ${round(ry * sy)} ${round(angle)} ${Number(large) ? 1 : 0} ${sweepFlag ? 1 : 0} ${round(endPoint.x)} ${round(endPoint.y)}`)
        cx = abs.x
        cy = abs.y
        lastControl = null
        lastQuadControl = null
        break
      }
      case 'Z':
        out.push('Z')
        cx = startX
        cy = startY
        command = ''
        lastControl = null
        lastQuadControl = null
        break
      default:
        throw new SvgSymbolError(`不支持的 path 命令 ${command}`)
    }
  }
  return out.join('')
}

function absolutePoint(point, cx, cy, relative) {
  return relative ? { x: cx + point.x, y: cy + point.y } : point
}

// ---------- 工具 ----------

function estimateTextWidth(text, fontSize) {
  let units = 0
  for (const char of text) units += /[\u2e80-\u9fff\uff00-\uff60]/.test(char) ? 1 : 0.56
  return units * fontSize
}

function number(value, fallback) {
  if (typeof value !== 'number' && typeof value !== 'string') return fallback
  const numeric = Number(value)
  return value === '' || !Number.isFinite(numeric) ? fallback : numeric
}

function round(value) {
  return Math.round(value * 1000) / 1000
}

function positionOf(source, offset) {
  const before = source.slice(0, offset)
  const line = before.split('\n').length
  const column = offset - before.lastIndexOf('\n')
  return { line, column }
}
