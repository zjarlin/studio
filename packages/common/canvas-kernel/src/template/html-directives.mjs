// HTML 图元的「Vue 风格」模板编译：把 v-if / v-for / :attr / {{ }} 在编辑期编译成
// 纯 HTML 字符串，交给现有的 foreignObject 快照管线。
//
// 为什么不做「运行时跑 Vue」：
// - 桌面宿主 CSP 是 script-src 'self'，Vue 运行时编译需要 new Function，直接不可用；
//   放开就等于给整个工作台开 unsafe-eval，浏览器与桌面也不再是同一份实现。
// - 落库的是 HTML 字符串，缩略图、导出、JVM 校验与别的宿主都能直接消费。
// 因此这里是「编译期方言 → 字符串」的单向转换，不是第二套渲染器：
// 表达式一律走 template/expression.mjs 的白名单求值器，不执行任意 JS。
//
// `<script>` 在这一层是原样保留的（不做插值、不解析），交给下游决定：
// 静态快照路径（sanitizeHtmlSymbol）会把它删掉；运行态的实时路径
// （htmlLiveDocument）会把它放进沙箱 iframe 真正执行。两处看到的是同一份源码。

import { evaluate, identifiers } from './expression.mjs'

/** 只认这几个指令；其余 v-* 属于组件语义，图元模板不执行。 */
const DIRECTIVES = new Set(['v-if', 'v-else-if', 'v-else', 'v-for', 'v-show'])

/** 原样保留、不参与插值的内容：样式是 CSS，脚本是 JS——都不能按 HTML 插值处理。 */
const RAW_TAGS = new Set(['style', 'script'])
// 只丢「外链/文档外壳」类元素。表单控件、canvas 与 script 属于静态外观/脚本，
// 由下游（快照清洗或实时沙箱）决定去留，指令编译阶段不提前删。
const DROPPED_TAGS = new Set([
  'iframe', 'object', 'embed', 'noscript', 'title', 'head', 'template', 'slot'
])

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
  'source', 'track', 'wbr'
])

export class HtmlTemplateError extends Error {
  constructor(message, source, offset) {
    const { line, column } = positionOf(source, offset)
    super(`第 ${line} 行第 ${column} 列：${message}`)
    this.name = 'HtmlTemplateError'
    this.line = line
    this.column = column
    this.detail = message
  }
}

/** 模板里是否真的用了指令；纯静态 HTML 走原来的直通路径，不做额外解析。 */
export function hasHtmlDirectives(source) {
  const text = String(source ?? '')
  // 事件绑定也算「用了指令」：要走到模板编译才能给出可执行的报错，而不是当静态属性留着。
  // 任何 v-* 都算「用了指令」：未知指令要走到模板编译才能报出可执行的错误，
  // 而不是当普通属性留在输出里让人以为生效了。
  return /\sv-[\w-]+\b|\s:[\w-]+\s*=|\s@[\w-]+\s*=/.test(text)
}

/**
 * 编译并求值：返回可直接交给 sanitizeHtmlSymbol 的 HTML 字符串。
 * 作用域里的值先经 escapeHtml 转义，设备读数不会凭空变成标签或属性。
 */
export function renderHtmlTemplate(source, scope = {}, offsetBase = 0) {
  const text = String(source ?? '')
  const root = parseHtml(text)
  const parts = []
  renderChildren(root.children, { ...scope }, text, parts, offsetBase)
  return parts.join('')
}

/** 模板里引用的自由变量（含指令表达式），供参数表生成；v-for 的局部变量不计入。 */
export function htmlTemplateVariables(source) {
  const text = String(source ?? '')
  const found = new Map()
  const visit = (children, locals) => {
    for (const node of children) {
      if (node.type !== 'element') {
        if (node.type === 'text') collectTextVariables(node.value, locals, found)
        continue
      }
      const scope = new Set(locals)
      const dirs = directivesOf(node)
      if (dirs.for) {
        forNames(dirs.for.value).forEach((name) => scope.add(name))
        const list = /(?:in|of)\s+([\s\S]+)$/.exec(String(dirs.for.value))
        if (list) collectExpression(list[1], scope, found, dirs.for.offset)
      }
      if (dirs.if) collectExpression(dirs.if.value, scope, found, dirs.if.offset)
      if (dirs['else-if']) collectExpression(dirs['else-if'].value, scope, found, dirs['else-if'].offset)
      for (const attr of node.attrs) {
        if (attr.value === true) continue
        if (attr.name.startsWith(':') || attr.name.startsWith('v-bind:')) {
          collectExpression(attr.value, scope, found, attr.offset)
        }
      }
      visit(node.children, scope)
    }
  }
  visit(parseHtml(text).children, new Set())
  return [...found.keys()]
}

function collectTextVariables(value, locals, found) {
  const pattern = /\{\{([\s\S]*?)\}\}/g
  for (const match of String(value).matchAll(pattern)) {
    collectExpression(match[1], locals, found, 0)
  }
}

function collectExpression(expression, locals, found, offset) {
  for (const name of identifiers(String(expression))) {
    if (!locals.has(name) && !found.has(name)) found.set(name, offset)
  }
}

/* ------------------------------ 解析 ------------------------------ */

function parseHtml(source) {
  const root = { type: 'root', tag: '', attrs: [], children: [] }
  const stack = [root]
  let index = 0
  const length = source.length
  while (index < length) {
    if (source.startsWith('<!--', index)) {
      const close = source.indexOf('-->', index)
      index = close === -1 ? length : close + 3
      continue
    }
    if (source[index] !== '<') {
      const next = source.indexOf('<', index)
      const end = next === -1 ? length : next
      stack[stack.length - 1].children.push({ type: 'text', value: source.slice(index, end) })
      index = end
      continue
    }
    const close = source.startsWith('</', index)
    if (close) {
      const match = /^<\/\s*([A-Za-z][\w:-]*)\s*>/.exec(source.slice(index))
      if (!match) throw new HtmlTemplateError('关闭标签无法识别', source, index)
      const tag = match[1].toLowerCase()
      // 容错：向上找到同名标签再出栈；HTML 允许省略闭合，但错配仍要报错。
      let depth = stack.length - 1
      while (depth > 0 && stack[depth].tag !== tag) depth -= 1
      if (depth === 0) throw new HtmlTemplateError(`多余的 </${tag}>`, source, index)
      stack.length = depth
      index += match[0].length
      continue
    }
    const open = readOpenTag(source, index)
    const node = {
      type: 'element',
      tag: open.tag,
      attrs: open.attrs,
      children: [],
      offset: index
    }
    stack[stack.length - 1].children.push(node)
    index = open.end
    if (RAW_TAGS.has(open.tag) && !open.selfClosing) {
      const end = source.toLowerCase().indexOf(`</${open.tag}`, index)
      const stop = end === -1 ? length : end
      node.raw = source.slice(index, stop)
      // 必须把闭合标签一起吃掉：否则下一轮会把它当成「多余的闭合标签」直接报错。
      // <style> 一直是同样的写法，此前只在纯静态 HTML（不走模板编译）下才安全。
      const close = end === -1 ? length : (source.indexOf('>', end) + 1 || length)
      index = close
      continue
    }
    if (!open.selfClosing && !VOID_TAGS.has(open.tag)) stack.push(node)
  }
  return root
}

function readOpenTag(source, start) {
  const match = /^<\s*([A-Za-z][\w:-]*)/.exec(source.slice(start))
  if (!match) throw new HtmlTemplateError('无法识别的标签', source, start)
  const tag = match[1].toLowerCase()
  const attrs = []
  let index = start + match[0].length
  for (;;) {
    while (index < source.length && /\s/.test(source[index])) index += 1
    if (index >= source.length) throw new HtmlTemplateError(`<${tag}> 没有闭合`, source, start)
    if (source.startsWith('/>', index)) return { tag, attrs, selfClosing: true, end: index + 2 }
    if (source[index] === '>') return { tag, attrs, selfClosing: false, end: index + 1 }
    const name = /^[^\s=/>]+/.exec(source.slice(index))
    if (!name) throw new HtmlTemplateError('无法识别的属性', source, index)
    const at = index
    index += name[0].length
    while (index < source.length && /\s/.test(source[index])) index += 1
    let value = true
    if (source[index] === '=') {
      index += 1
      while (index < source.length && /\s/.test(source[index])) index += 1
      const quote = source[index]
      if (quote === '"' || quote === "'") {
        const close = source.indexOf(quote, index + 1)
        if (close === -1) throw new HtmlTemplateError('属性值没有闭合', source, at)
        value = source.slice(index + 1, close)
        index = close + 1
      } else {
        const bare = /^[^\s>]+/.exec(source.slice(index))
        if (!bare) throw new HtmlTemplateError('属性值无法识别', source, at)
        value = bare[0]
        index += bare[0].length
      }
    }
    attrsBefore(attrs, { name: name[0], value, offset: at })
  }
}

function attrsBefore(attrs, attr) {
  attrs.push(attr)
}

/* ------------------------------ 求值 ------------------------------ */

function directivesOf(node) {
  const out = {}
  for (const attr of node.attrs) {
    if (attr.name.startsWith('v-')) out[attr.name.slice(2)] = attr
  }
  return out
}

function renderChildren(children, scope, source, out, offsetBase) {
  let taken = false
  for (const node of children) {
    if (node.type === 'text') {
      out.push(interpolate(node.value, scope, source, offsetBase))
      continue
    }
    const dirs = directivesOf(node)
    if (dirs.if) {
      taken = Boolean(evaluateAt(dirs.if.value, scope, source, dirs.if.offset))
      if (taken) renderElement(node, scope, source, out, offsetBase)
      continue
    }
    if (dirs['else-if']) {
      if (taken) continue
      taken = Boolean(evaluateAt(dirs['else-if'].value, scope, source, dirs['else-if'].offset))
      if (taken) renderElement(node, scope, source, out, offsetBase)
      continue
    }
    if (dirs.else) {
      if (!taken) renderElement(node, scope, source, out, offsetBase)
      taken = false
      continue
    }
    renderElement(node, scope, source, out, offsetBase)
  }
}

function renderElement(node, scope, source, out, offsetBase) {
  const tag = node.tag
  // <template> 只是循环/条件的外壳，本身不产出标签。
  if (tag === 'template') {
    renderChildren(node.children, scope, source, out, offsetBase)
    return
  }
  if (DROPPED_TAGS.has(tag)) return
  if (tag === 'script') {
    // 属性原样保留：`src=` 表示外链脚本，下游据此提示「脚本没跑」而不是静默空白。
    const attrs = node.attrs
      .filter((attr) => !attr.name.startsWith('v-') && !attr.name.startsWith(':') && !attr.name.startsWith('@'))
      .map((attr) => (attr.value === true ? ` ${attr.name}` : ` ${attr.name}="${escapeAttribute(attr.value)}"`))
      .join('')
    out.push(`<script${attrs}>${node.raw ?? ''}</script>`)
    return
  }
  if (RAW_TAGS.has(tag)) {
    out.push(`<${tag}>${node.raw ?? ''}</${tag}>`)
    return
  }
  const dirs = directivesOf(node)
  if (dirs.for) {
    for (const inner of forScopes(dirs.for.value, scope, source, dirs.for.offset)) {
      if (dirs.if && !evaluateAt(dirs.if.value, inner, source, dirs.if.offset)) continue
      emitElement(node, inner, source, out, offsetBase)
    }
    return
  }
  emitElement(node, scope, source, out, offsetBase)
}

function emitElement(node, scope, source, out, offsetBase) {
  const dirs = directivesOf(node)
  // class / style 与 Vue 一样合并成一条；其余属性按名去重（后写的覆盖先写的）。
  const merged = new Map()
  const append = (key, value) => {
    const name = key.toLowerCase()
    if (name === 'key') return // Vue 的列表 key 只影响 diff，不落到 HTML
    if (name === 'class' || name === 'style') {
      const previous = merged.get(name)
      merged.set(name, previous ? (name === 'class' ? `${previous} ${value}` : `${previous};${value}`) : String(value))
      return
    }
    merged.set(name, String(value))
  }
  for (const attr of node.attrs) {
    const name = attr.name
    if (name.startsWith('@') || name.startsWith('v-on')) {
      throw new HtmlTemplateError(
        `图元模板不支持事件绑定（${name}）：交互请用图元实例的「事件绑定」`,
        source,
        attr.offset
      )
    }
    const bound = name.startsWith(':') || name.startsWith('v-bind:')
    // 其余 v-* 是组件语义（v-model、v-html、v-slot…），图元模板不执行；
    // 静默丢掉会让人以为写了就生效，这里直接给出可执行改法。
    if (!bound && name.startsWith('v-') && !DIRECTIVES.has(name)) {
      throw new HtmlTemplateError(
        `图元模板不支持 ${name}：只认 v-if / v-else-if / v-else / v-for / v-show / :属性`,
        source,
        attr.offset
      )
    }
    // 已识别的指令由 renderChildren / 上面的 v-show 处理，不作为 HTML 属性输出。
    if (!bound && DIRECTIVES.has(name)) continue
    const target = bound ? name.replace(/^v-bind:/, '').replace(/^:/, '') : name
    if (!bound) {
      if (attr.value !== true) append(target, attr.value)
      continue
    }
    if (typeof attr.value !== 'string') throw new HtmlTemplateError(`:${target} 缺少表达式`, source, attr.offset)
    const value = evaluateAt(attr.value, scope, source, attr.offset)
    // false / null / undefined 的绑定与 Vue 一致：不输出该属性。
    if (value === undefined || value === null || value === false) continue
    append(target, value)
  }
  // v-show 只在为假时加内联 display:none，不生成额外的包裹元素。
  if (dirs.show && !evaluateAt(dirs.show.value, scope, source, dirs.show.offset)) {
    append('style', 'display:none')
  }
  // 属性名统一小写：HTML 不区分大小写，保留原始大小写会让合并后的属性重复。
  const rendered = [...merged]
    .map(([key, value]) => ` ${attributeName(key)}="${escapeAttribute(value)}"`)
    .join('')
  if (node.children.length === 0 && VOID_TAGS.has(node.tag)) {
    out.push(`<${node.tag}${rendered} />`)
    return
  }
  out.push(`<${node.tag}${rendered}>`)
  renderChildren(node.children, scope, source, out, offsetBase)
  out.push(`</${node.tag}>`)
}

// 内联 SVG 的大小写敏感属性：转小写会让 viewBox / preserveAspectRatio 失效。
const CASE_SENSITIVE_ATTRIBUTES = new Set(['viewbox', 'preserveaspectratio', 'gradientunits', 'patternunits'])
function attributeName(key) {
  const lower = key.toLowerCase()
  if (!CASE_SENSITIVE_ATTRIBUTES.has(lower)) return lower
  return lower === 'viewbox' ? 'viewBox' : lower === 'preserveaspectratio' ? 'preserveAspectRatio' : key
}

function forNames(expression) {
  const match = /^\s*(?:\(([^)]*)\)|([A-Za-z_$][\w$]*))\s+(?:in|of)\s+/.exec(String(expression))
  if (!match) return []
  return (match[1] ?? match[2]).split(',').map((name) => name.trim()).filter(Boolean)
}

function forScopes(expression, scope, source, offset) {
  const match = /^\s*(?:\(([^)]*)\)|([A-Za-z_$][\w$]*))\s+(?:in|of)\s+([\s\S]+)$/.exec(String(expression))
  if (!match) throw new HtmlTemplateError(`无法解析 v-for：${expression}`, source, offset)
  const names = (match[1] ?? match[2]).split(',').map((name) => name.trim()).filter(Boolean)
  const list = evaluateAt(match[3], scope, source, offset)
  // 与 Vue 一致：数字表示区间 1..n，其余按可迭代/类数组展开。
  const items =
    typeof list === 'number'
      ? Array.from({ length: Math.max(0, Math.floor(list)) }, (_, index) => index + 1)
      : Array.from(list ?? [])
  return items.map((item, index) => {
    const local = { ...scope, [names[0]]: item }
    if (names[1]) local[names[1]] = index
    return local
  })
}

function evaluateAt(expression, scope, source, offset) {
  try {
    return evaluate(String(expression), scope)
  } catch (cause) {
    if (cause instanceof HtmlTemplateError) throw cause
    throw new HtmlTemplateError(cause?.message ?? String(cause), source, offset)
  }
}

/** 文本插值：先求值再转义；未使用 {{ }} 的文本原样返回。 */
function interpolate(value, scope, source, offsetBase) {
  const text = String(value)
  if (!text.includes('{{')) return text
  return text.replace(/\{\{([\s\S]*?)\}\}/g, (_, expression, offset) => {
    const evaluated = evaluateAt(expression, scope, source, offsetBase + Number(offset ?? 0))
    return escapeHtml(textOf(evaluated))
  })
}

function textOf(value) {
  return value === null || value === undefined ? '' : String(value)
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char])
}

function escapeAttribute(value) {
  return escapeHtml(value)
}

function positionOf(source, offset) {
  const before = String(source ?? '').slice(0, Math.max(0, Number(offset) || 0))
  return { line: before.split('\n').length, column: before.length - before.lastIndexOf('\n') }
}
