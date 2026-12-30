// 图元模板：用 Vue 模板语法写 128×128 图元，编译成 catalog 的 `parts`。
// 纯函数，零依赖：不碰 DOM、不 eval，表达式只走下面的白名单求值器。
// 画布渲染、SVG 导出与缩略图共用同一份 parts，不产生第二套图形协议。
//
// 支持：<g> <rect> <circle> <ellipse> <line> <path> <polygon> <polyline> <text> <image>
//       v-if / v-else-if / v-else / v-for、:attr="表达式"、静态 attr、{{ 表达式 }}
//       <template> 外壳（透明的 SFC 风格容器，可选，不改变坐标）
// 不支持：组件、插槽、事件、style 对象、函数调用、<script>、<g transform>。
// 关闭标签可省略（模板不是 XML），但同名标签必须按顺序闭合。

import { evaluate, identifiers, contextIdentifiers } from './expression.mjs'
import { symbolPalette } from '../theme/canvas-theme.mjs'

const TAGS = new Set([
  'template',
  'g',
  'rect',
  'circle',
  'ellipse',
  'line',
  'path',
  'polygon',
  'polyline',
  'text',
  'image'
])

const ATTRS = {
  // <template> 只是外壳：不吃属性，避免有人以为写了 viewBox 就会改尺寸。
  template: [],
  g: [],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry', 'fill', 'stroke', 'stroke-width'],
  circle: ['cx', 'cy', 'r', 'fill', 'stroke', 'stroke-width'],
  ellipse: ['cx', 'cy', 'rx', 'ry', 'fill', 'stroke', 'stroke-width'],
  line: ['x1', 'y1', 'x2', 'y2', 'stroke', 'stroke-width'],
  path: ['d', 'fill', 'stroke', 'stroke-width'],
  polygon: ['points', 'fill', 'stroke', 'stroke-width'],
  polyline: ['points', 'fill', 'stroke', 'stroke-width'],
  text: ['x', 'y', 'font-size', 'fill'],
  image: ['href', 'x', 'y', 'width', 'height']
}

const VOID = new Set(['rect', 'circle', 'ellipse', 'line', 'path', 'polygon', 'polyline', 'image'])

/** 模板只认这四个指令；其余 v-* 都是 Vue 组件语义，模板不执行。 */
const TEMPLATE_DIRECTIVES = new Set(['v-if', 'v-else-if', 'v-else', 'v-for'])

/** 事件不属于图元定义，属于放置后的节点实例；错误里直接给出正确的入口。 */
const EVENT_HINT = '图元模板不支持事件绑定：事件属于画布上的图元实例，选中图元后在「事件绑定」里配置'
const SCRIPT_HINT = '图元模板不执行脚本：模板只描述几何，交互请走「事件绑定」或插件'

/**
 * 把 Vue 的组件侧语法挡在模板外，并给出可执行的替代路径。
 * 静默忽略比报错更危险：用户会以为 @click 生效了。
 */
function assertTemplateSyntax(attr, source) {
  const name = attr.name
  if (TEMPLATE_DIRECTIVES.has(name)) return
  if (name.startsWith('@') || name.startsWith('v-on')) {
    throw new SymbolTemplateError(`${EVENT_HINT}（当前写法 ${name}）`, source, attr.offset)
  }
  if (name.startsWith('v-')) {
    throw new SymbolTemplateError(
      `图元模板不支持指令 ${name}：只支持 v-if / v-else-if / v-else / v-for，动态属性用 :attr="表达式"，文本用 {{ 表达式 }}`,
      source,
      attr.offset
    )
  }
}

/** 编译失败时带行列，编辑器可以直接跳转。 */
export class SymbolTemplateError extends Error {
  constructor(message, source, offset) {
    const { line, column } = positionOf(source, offset)
    super(`第 ${line} 行第 ${column} 列：${message}`)
    this.name = 'SymbolTemplateError'
    this.line = line
    this.column = column
    this.detail = message
  }
}

const cache = new Map()

/** 同一份源码只解析一次；返回对象可直接传给 renderSymbolParts。 */
export function compileSymbolTemplate(source) {
  const text = String(source ?? '')
  if (cache.has(text)) return cache.get(text)
  const compiled = { source: text, root: parseTemplate(text) }
  cache.set(text, compiled)
  if (cache.size > 200) cache.delete(cache.keys().next().value)
  return compiled
}

/** 快捷入口：编译（带缓存）并求值。 */
export function renderSymbolTemplate(source, scope = {}) {
  return renderSymbolParts(compileSymbolTemplate(source), scope)
}

/**
 * 模板用到的自由变量，按首次出现排序；v-for 声明的局部变量不计入。
 * 编辑器用它自动生成参数表单，不需要让用户手写一份 props 声明。
 * `ctx.标识` 走运行态上下文，不进入参数表。
 */
export function symbolTemplateVariables(compiled) {
  const found = new Map()
  collectVariables(compiled.root.children, new Set(), (name, offset) => {
    const entry = found.get(name) ?? { name, usages: [] }
    entry.usages.push(offset)
    found.set(name, entry)
  })
  return [...found.values()]
}

function collectVariables(children, locals, record) {
  for (const node of children) {
    if (node.type !== 'element') continue
    const scope = new Set(locals)
    const dirs = directives(node)
    if (dirs.for) {
      const names = forNames(dirs.for.value)
      names.forEach((name) => scope.add(name))
      const list = /(?:in|of)\s+([\s\S]+)$/.exec(String(dirs.for.value))
      if (list) expandIdentifiers(list[1], locals, record, dirs.for.offset)
    }
    for (const attr of node.attrs) {
      if (typeof attr.value !== 'string') continue
      // 只有绑定和条件/循环是表达式；静态属性（fill="body"）是字面量。
      if (attr.name.startsWith(':') || attr.name === 'v-if' || attr.name === 'v-else-if') {
        expandIdentifiers(attr.value, scope, record, attr.offset)
      }
    }
    collectTextVariables(node, scope, record)
    collectVariables(node.children, scope, record)
  }
}

function collectTextVariables(node, scope, record) {
  if (node.tag !== 'text') return
  for (const child of node.children) {
    if (child.type === 'expr') expandIdentifiers(child.source, scope, record, child.offset)
  }
}

function expandIdentifiers(expression, locals, record, offset) {
  for (const name of identifiers(expression)) {
    // `ctx` 是运行态上下文容器，不生成可编辑的 config 参数。
    if (name === 'ctx') continue
    if (!locals.has(name)) record(name, offset)
  }
}

/**
 * 模板里通过 `ctx.标识` 引用的运行态变量/函数（`ctx.温度` / `ctx.标签`）。
 * 与普通模板参数分开统计：它们是宿主变量/函数清单，不是图元定义里的 config 参数。
 * 返回标识符名列表（去重、按出现顺序）。
 */
export function symbolTemplateContextRefs(compiled) {
  const names = new Set()
  const collect = (expression) => {
    for (const name of contextIdentifiers(expression)) names.add(name)
  }
  const walk = (children) => {
    for (const node of children) {
      if (node.type !== 'element') continue
      for (const attr of node.attrs) {
        if (typeof attr.value === 'string' && (attr.name.startsWith(':') || attr.name === 'v-if' || attr.name === 'v-else-if')) {
          collect(attr.value)
        }
      }
      if (node.tag === 'text') {
        for (const child of node.children) {
          if (child.type === 'expr') collect(child.source)
        }
      }
      walk(node.children)
    }
  }
  walk(compiled.root.children)
  return [...names]
}

function forNames(expression) {
  const match = /^\s*(?:\(([^)]*)\)|([A-Za-z_$][\w$]*))\s+(?:in|of)\s+/.exec(String(expression))
  if (!match) return []
  return (match[1] ?? match[2]).split(',').map((name) => name.trim()).filter(Boolean)
}

/** 求值为 catalog 的 SymbolPart[]；scope 是模板可见的 props 与读数。 */
export function renderSymbolParts(compiled, scope = {}) {
  const parts = []
  renderChildren(compiled.root.children, { scope, parts, source: compiled.source, prefix: '' })
  return parts
}

/**
 * 一段模板 = 一个图元定义。parts 用默认变量求值，供图库缩略图与静态导出；
 * 运行态的实时值由宿主在渲染前再次 renderSymbolParts 得到，不写回定义。
 */
export function symbolFromTemplate(input) {
  const code = String(input?.code ?? '').trim()
  if (!code) throw new Error('图元缺少 code')
  return {
    code,
    name: input?.name ?? code,
    category: input?.category ?? 'custom',
    width: number(input?.width, 128),
    height: number(input?.height, 128),
    parts: renderSymbolTemplate(input?.template ?? '', input?.defaults ?? {}),
    ports: input?.ports ?? [],
    signals: input?.signals ?? []
  }
}

/** parts → SVG，供缩略图、图库预览与导出复用；与画布几何完全一致。 */
export function symbolTemplateSvg(parts, { width = 128, height = 128, state = 'idle', theme } = {}) {
  const palette = symbolPalette(state, theme)
  const tone = (value) => palette[value] ?? value ?? 'none'
  const body = parts
    .map((part) => {
      if (part.image !== undefined) {
        return `<image href="${escapeXml(part.image)}" x="${part.x ?? 0}" y="${part.y ?? 0}" width="${part.width ?? width}" height="${part.height ?? height}" preserveAspectRatio="xMidYMid meet"/>`
      }
      if (part.text !== undefined) {
        return `<text x="${part.x ?? width / 2}" y="${part.y ?? 0}" text-anchor="middle" font-family="sans-serif" font-size="${part.fontSize ?? 12}" fill="${escapeXml(tone(part.fill))}">${escapeXml(part.text)}</text>`
      }
      return `<path d="${escapeXml(part.d ?? '')}" fill="${escapeXml(tone(part.fill))}" stroke="${escapeXml(tone(part.stroke))}" stroke-width="${part.strokeWidth ?? 0}" stroke-linecap="round" stroke-linejoin="round"/>`
    })
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`
}

// ---------- 解析 ----------

function parseTemplate(source) {
  const root = { type: 'root', children: [] }
  const stack = [root]
  let i = 0
  while (i < source.length) {
    if (source.startsWith('<!--', i)) {
      const close = source.indexOf('-->', i)
      i = close === -1 ? source.length : close + 3
      continue
    }
    if (source[i] === '<') {
      if (source[i + 1] === '/') {
        const close = source.indexOf('>', i)
        if (close === -1) throw new SymbolTemplateError('标签没有闭合', source, i)
        const tag = source.slice(i + 2, close).trim().toLowerCase()
        const open = stack.pop()
        if (!open || open.tag !== tag) throw new SymbolTemplateError(`多余的 </${tag}>`, source, i)
        i = close + 1
        continue
      }
      const open = readOpenTag(source, i)
      const node = { type: 'element', tag: open.tag, attrs: open.attrs, id: `p${i}`, children: [] }
      stack[stack.length - 1].children.push(node)
      if (!open.selfClosing && !VOID.has(open.tag)) stack.push(node)
      i = open.end
      continue
    }
    const next = source.indexOf('<', i)
    const end = next === -1 ? source.length : next
    pushText(stack[stack.length - 1], source, i, end)
    i = end
  }
  if (stack.length > 1) throw new SymbolTemplateError(`标签 <${stack[stack.length - 1].tag}> 没有闭合`, source, stack[stack.length - 1].offset)
  return root
}

function readOpenTag(source, start) {
  const match = /^<\s*([A-Za-z][\w-]*)/.exec(source.slice(start))
  if (!match) throw new SymbolTemplateError('无法识别的标签', source, start)
  const tag = match[1].toLowerCase()
  if (tag === 'script' || tag === 'style') throw new SymbolTemplateError(`${SCRIPT_HINT}（<${tag}>）`, source, start)
  // 模板不画「画布」，画的是图元自己：`<svg viewBox>` 既不能当外壳也不能当尺寸声明。
  // 直接说「不支持 <svg>」会让人以为要换个 SVG 写法，实际要做的是删掉这层外壳。
  if (tag === 'svg') throw new SymbolTemplateError('图元模板不需要 <svg> 外壳：删掉 <svg xmlns viewBox>，只保留里面的图形，尺寸由图元的 width/height 决定', source, start)
  if (!TAGS.has(tag)) throw new SymbolTemplateError(`图元不支持 <${tag}>`, source, start)
  const attrs = []
  let i = start + match[0].length
  for (;;) {
    while (i < source.length && /\s/.test(source[i])) i++
    if (i >= source.length) throw new SymbolTemplateError(`<${tag}> 没有闭合`, source, start)
    if (source[i] === '>') return { tag, attrs, selfClosing: false, end: i + 1 }
    if (source.startsWith('/>', i)) return { tag, attrs, selfClosing: true, end: i + 2 }
    const attr = /^([^\s=/>]+)/.exec(source.slice(i))
    if (!attr) throw new SymbolTemplateError('无法识别的属性', source, i)
    i += attr[0].length
    while (i < source.length && /\s/.test(source[i])) i++
    let value = true
    if (source[i] === '=') {
      i++
      while (i < source.length && /\s/.test(source[i])) i++
      const quote = source[i]
      if (quote !== '"' && quote !== "'") throw new SymbolTemplateError('属性值必须加引号', source, i)
      const close = source.indexOf(quote, i + 1)
      if (close === -1) throw new SymbolTemplateError('属性值没有闭合', source, i)
      value = source.slice(i + 1, close)
      i = close + 1
    }
    attrs.push({ name: attr[0], value, offset: i })
  }
}

function pushText(parent, source, start, end) {
  const raw = source.slice(start, end)
  if (!raw.trim()) return
  let i = 0
  while (i < raw.length) {
    const open = raw.indexOf('{{', i)
    if (open === -1) {
      parent.children.push({ type: 'text', value: raw.slice(i), offset: start + i })
      return
    }
    if (open > i) parent.children.push({ type: 'text', value: raw.slice(i, open), offset: start + i })
    const close = raw.indexOf('}}', open + 2)
    if (close === -1) throw new SymbolTemplateError('插值没有闭合', source, start + open)
    parent.children.push({ type: 'expr', source: raw.slice(open + 2, close), offset: start + open + 2 })
    i = close + 2
  }
}

// ---------- 渲染 ----------

function renderChildren(children, ctx) {
  let taken = false
  for (const node of children) {
    if (node.type === 'text') {
      throw new SymbolTemplateError('文本必须写在 <text> 里', ctx.source, node.offset)
    }
    if (node.type === 'expr') {
      throw new SymbolTemplateError('插值必须写在 <text> 里', ctx.source, node.offset)
    }
    const dirs = directives(node)
    if (dirs.if) {
      taken = Boolean(evaluateAt(dirs.if.value, ctx, dirs.if.offset))
      if (taken) renderElement(node, ctx)
      continue
    }
    if (dirs['else-if']) {
      if (taken) continue
      taken = Boolean(evaluateAt(dirs['else-if'].value, ctx, dirs['else-if'].offset))
      if (taken) renderElement(node, ctx)
      continue
    }
    if (dirs.else) {
      if (!taken) renderElement(node, ctx)
      taken = false
      continue
    }
    renderElement(node, ctx)
  }
}

function renderElement(node, ctx) {
  const dirs = directives(node)
  if (dirs.for) {
    for (const [index, scope] of forScopes(dirs.for.value, ctx, dirs.for.offset).entries()) {
      const inner = { ...ctx, scope, prefix: `${ctx.prefix}t${index}_` }
      if (dirs.if && !evaluateAt(dirs.if.value, inner, dirs.if.offset)) continue
      emit(node, inner)
    }
    return
  }
  emit(node, ctx)
}

function emit(node, ctx) {
  // <g> 与 <template> 都是透明容器：只接受指令，写属性会在这里报错。
  if (node.tag === 'g' || node.tag === 'template') {
    readAttrs(node, ctx)
    renderChildren(node.children, ctx)
    return
  }
  const id = `${ctx.prefix}${node.id}`
  const attrs = readAttrs(node, ctx)
  if (node.tag === 'text') {
    const value = collectText(node, ctx)
    if (value) ctx.parts.push({ id, text: value, x: number(attrs.x, 64), y: number(attrs.y, 0), fontSize: number(attrs['font-size'], 12), fill: attrs.fill ?? 'outline' })
    return
  }
  if (node.tag === 'image') {
    ctx.parts.push({ id, image: String(attrs.href ?? ''), x: number(attrs.x, 0), y: number(attrs.y, 0), width: number(attrs.width, 128), height: number(attrs.height, 128) })
    return
  }
  ctx.parts.push({
    id,
    d: pathOf(node.tag, attrs),
    fill: attrs.fill ?? 'none',
    stroke: attrs.stroke ?? 'none',
    strokeWidth: number(attrs['stroke-width'], 0)
  })
}

function collectText(node, ctx) {
  let out = ''
  for (const child of node.children) {
    if (child.type === 'text') out += child.value
    else if (child.type === 'expr') out += textOf(evaluateAt(child.source, ctx, child.offset))
  }
  return out
}

function readAttrs(node, ctx) {
  const allowed = ATTRS[node.tag]
  const attrs = {}
  for (const attr of node.attrs) {
    assertTemplateSyntax(attr, ctx.source)
    if (attr.name.startsWith('v-')) continue
    const bound = attr.name.startsWith(':')
    const name = bound ? attr.name.slice(1) : attr.name
    if (!allowed.includes(name)) throw new SymbolTemplateError(`<${node.tag}> 不支持属性 ${name}`, ctx.source, attr.offset)
    if (!bound) {
      attrs[name] = attr.value
      continue
    }
    if (typeof attr.value !== 'string') throw new SymbolTemplateError(`:${name} 缺少表达式`, ctx.source, attr.offset)
    const value = evaluateAt(attr.value, ctx, attr.offset)
    if (value !== undefined && value !== null && value !== false) attrs[name] = value
  }
  return attrs
}

function directives(node) {
  const out = {}
  for (const attr of node.attrs) {
    if (['v-if', 'v-else-if', 'v-else', 'v-for'].includes(attr.name)) out[attr.name.slice(2)] = attr
  }
  return out
}

function forScopes(exp, ctx, offset) {
  const match = /^\s*(?:\(([^)]*)\)|([A-Za-z_$][\w$]*))\s+(?:in|of)\s+([\s\S]+)$/.exec(String(exp))
  if (!match) throw new SymbolTemplateError(`无法解析 v-for：${exp}`, ctx.source, offset)
  const names = (match[1] ?? match[2]).split(',').map((name) => name.trim()).filter(Boolean)
  const list = evaluateAt(match[3], ctx, offset)
  // 与 Vue 一致：数字表示区间 1..n，其余按可迭代/类数组展开。
  const items = typeof list === 'number' ? Array.from({ length: Math.max(0, Math.floor(list)) }, (_, index) => index + 1) : Array.from(list ?? [])
  return items.map((item, index) => {
    const local = { ...ctx.scope, [names[0]]: item }
    if (names[1]) local[names[1]] = index
    return local
  })
}

/** 表达式报错时补上源码位置；程序员可以直接跳到出错属性。 */
function evaluateAt(expression, ctx, offset) {
  try {
    return evaluate(expression, ctx.scope)
  } catch (cause) {
    if (cause instanceof SymbolTemplateError) throw cause
    throw new SymbolTemplateError(cause.message ?? String(cause), ctx.source, offset)
  }
}

// ---------- 几何 ----------

function pathOf(tag, attrs) {
  const n = (key, fallback = 0) => number(attrs[key], fallback)
  switch (tag) {
    case 'rect': {
      const x = n('x'), y = n('y'), w = n('width'), h = n('height')
      const rx = Math.min(n('rx', 0), w / 2)
      const ry = Math.min(n('ry', rx), h / 2)
      if (rx <= 0 || ry <= 0) return `M${round(x)} ${round(y)}H${round(x + w)}V${round(y + h)}H${round(x)}Z`
      return `M${round(x + rx)} ${round(y)}H${round(x + w - rx)}A${round(rx)} ${round(ry)} 0 0 1 ${round(x + w)} ${round(y + ry)}V${round(y + h - ry)}A${round(rx)} ${round(ry)} 0 0 1 ${round(x + w - rx)} ${round(y + h)}H${round(x + rx)}A${round(rx)} ${round(ry)} 0 0 1 ${round(x)} ${round(y + h - ry)}V${round(y + ry)}A${round(rx)} ${round(ry)} 0 0 1 ${round(x + rx)} ${round(y)}Z`
    }
    case 'circle':
    case 'ellipse': {
      const cx = n('cx'), cy = n('cy')
      const rx = n(tag === 'circle' ? 'r' : 'rx')
      const ry = n(tag === 'circle' ? 'r' : 'ry')
      return `M${round(cx - rx)} ${round(cy)}A${round(rx)} ${round(ry)} 0 1 0 ${round(cx + rx)} ${round(cy)}A${round(rx)} ${round(ry)} 0 1 0 ${round(cx - rx)} ${round(cy)}Z`
    }
    case 'line':
      return `M${round(n('x1'))} ${round(n('y1'))}L${round(n('x2'))} ${round(n('y2'))}`
    case 'polygon':
      return points(attrs.points) + 'Z'
    case 'polyline':
      return points(attrs.points)
    case 'path':
      return String(attrs.d ?? '')
    default:
      return ''
  }
}

function points(value) {
  const list = String(value ?? '').trim().split(/[\s,]+/).filter(Boolean).map(Number)
  if (list.length < 4 || list.length % 2 !== 0 || list.some((item) => !Number.isFinite(item))) {
    throw new Error(`points 需要偶数个坐标：${value}`)
  }
  let d = ''
  for (let i = 0; i < list.length; i += 2) d += `${i === 0 ? 'M' : 'L'}${round(list[i])} ${round(list[i + 1])}`
  return d
}

function round(value) {
  return Math.round(value * 1000) / 1000
}

function number(value, fallback) {
  if (typeof value !== 'number' && typeof value !== 'string') return fallback
  const numeric = Number(value)
  return value === '' || !Number.isFinite(numeric) ? fallback : numeric
}

function textOf(value) {
  return value === null || value === undefined ? '' : String(value)
}

function escapeXml(value) {
  return String(value).replace(/[<>&"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[ch])
}

function positionOf(source, offset) {
  const before = source.slice(0, offset)
  const line = before.split('\n').length
  const column = offset - before.lastIndexOf('\n')
  return { line, column }
}
