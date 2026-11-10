// HTML 图元：用一段 HTML + CSS 描述图元外观，变量写作 `{{ 表达式 }}`。
// 与 SVG 模板并列的第二种「定义」写法：模板走 parts 求值，HTML 走浏览器排版后截快照，
// 两条路径共用同一个表达式求值器与同一份参数表，不引入第二套表达式语言。
//
// 纯字符串函数，不读写 DOM：编辑器预览、运行时叠加层与离屏截快照都调用这里，
// 只有真正排版（浏览器排版 / canvas）交给宿主，本模块不依赖 window。

import { evaluate, identifiers } from './expression.mjs'

/** 与 JVM、共享校验保持一致的上限；超长源码直接拒绝，避免落库后拖垮排版。 */
export const HTML_SYMBOL_MAX_SOURCE = 65536

/**
 * 运行期直接注入 HTML 的变量，写 `{{ value }}` 就能取值，不需要先声明参数。
 * 与 symbol-runtime 的 RUNTIME_SCOPE_KEYS 保持同一组名字。
 */
export const HTML_SYMBOL_RUNTIME_VARIABLES = ['value', 'quality', 'state', 'label', 'fillFraction']

/** 设计/预览时缺省值：保证未绑定的节点也能排版，不让表达式因为缺变量整块失败。 */
export const HTML_SYMBOL_RUNTIME_DEFAULTS = Object.freeze({
  value: '',
  quality: 'good',
  state: 'idle',
  label: '',
  fillFraction: 0
})

/** 编辑期样例值：让作者写自定义取值逻辑时能看到非空外观。 */
export const HTML_SYMBOL_SAMPLE_VALUES = Object.freeze({
  ...HTML_SYMBOL_RUNTIME_DEFAULTS,
  value: 42,
  label: '示例设备',
  fillFraction: 0.6
})

/** 取值脚本上限：按行解释执行，不做任意 JS，超长/超行数直接拒绝。 */
export const HTML_SYMBOL_MAX_SCRIPT = 8192
const HTML_SYMBOL_MAX_SCRIPT_LINES = 200
const SCRIPT_LINE = /^\s*(?:(?:let|const|var)\s+)?([A-Za-z_$][\w$]*)\s*=\s*(.+?)\s*;?\s*$/

export class HtmlSymbolScriptError extends Error {
  constructor(message, line) {
    super(`取值脚本第 ${line} 行：${message}`)
    this.name = 'HtmlSymbolScriptError'
    this.line = line
    this.column = 1
    this.detail = message
  }
}

/** 取值脚本里赋值的变量名（按出现顺序去重）；编辑器据此避免把它们误生成参数。 */
export function htmlSymbolScriptVariables(script) {
  const names = []
  for (const { name } of scriptStatements(script)) {
    if (!names.includes(name)) names.push(name)
  }
  return names
}

/**
 * 解释「一行一个 name = 表达式」的取值脚本。
 * 表达式复用模板白名单求值器（不能调用任意 JS），按书写顺序执行，
 * 后面的行可以引用前面的结果；返回的变量会合并进 HTML 渲染作用域。
 */
export function evaluateHtmlSymbolScript(script, scope = {}) {
  const values = {}
  for (const { name, expression, line } of scriptStatements(script)) {
    try {
      values[name] = evaluate(expression, { ...scope, ...values })
    } catch (cause) {
      throw new HtmlSymbolScriptError(cause?.message ?? String(cause), line)
    }
  }
  return values
}

/** 去掉行尾 `//` 注释，但保留字符串字面量里的 `//`（例如 data: URL）。 */
function stripScriptComment(line) {
  let quote = ''
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (quote) {
      if (char === '\\') index += 1
      else if (char === quote) quote = ''
      continue
    }
    if (char === "'" || char === '"') quote = char
    else if (char === '/' && line[index + 1] === '/') return line.slice(0, index)
  }
  return line
}

function scriptStatements(script) {
  const text = String(script ?? '')
  if (text.length > HTML_SYMBOL_MAX_SCRIPT) {
    throw new Error(`取值脚本不能超过 ${HTML_SYMBOL_MAX_SCRIPT} 个字符`)
  }
  const statements = []
  const lines = text.split('\n')
  if (lines.length > HTML_SYMBOL_MAX_SCRIPT_LINES) {
    throw new Error(`取值脚本不能超过 ${HTML_SYMBOL_MAX_SCRIPT_LINES} 行`)
  }
  lines.forEach((raw, index) => {
    const line = stripScriptComment(raw).trim()
    if (!line) return
    const match = SCRIPT_LINE.exec(line)
    if (!match) {
      throw new HtmlSymbolScriptError('每行只支持「变量名 = 表达式」', index + 1)
    }
    statements.push({ name: match[1], expression: match[2], line: index + 1 })
  })
  return statements
}

const INTERPOLATION = /\{\{([\s\S]*?)\}\}/g

/** 图元标签白名单：够写卡片、仪表、表格与内联 SVG，不含任何可执行或可外链元素。 */
const ALLOWED_TAGS = new Set([
  'div', 'span', 'p', 'b', 'i', 'strong', 'em', 'small', 'u', 's', 'br', 'hr', 'code', 'pre',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'label', 'section', 'header', 'footer', 'figure', 'figcaption', 'img',
  'svg', 'g', 'rect', 'circle', 'ellipse', 'line', 'path', 'polygon', 'polyline', 'text', 'tspan',
  'style'
])

/** 会连同内容一起丢弃的标签：它们要么能执行脚本，要么会发网络请求。 */
const DROPPED_WITH_CONTENT = new Set([
  'script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'link', 'meta', 'base',
  'form', 'input', 'button', 'textarea', 'select', 'option', 'audio', 'video', 'source', 'track',
  'template', 'slot', 'canvas'
])

const URL_ATTRIBUTES = new Set(['href', 'src', 'xlink:href', 'action', 'formaction', 'poster'])

/** 版面默认值：图元坐标固定，排版盒与图元同尺寸，作者只管内容与样式。 */
export const HTML_SYMBOL_BASE_STYLE = `html,body{margin:0;padding:0;background:transparent}
*,*::before,*::after{box-sizing:border-box}
body,.scada-html-symbol{width:100%;height:100%;overflow:hidden;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;
--sym-body:#172b3c;--sym-outline:#b8d2e4;--sym-muted:#526b7e;--sym-accent:#38bdf8;
--sym-accent-dim:#38bdf840;--sym-warm:#fbbf24}`

export class HtmlSymbolError extends Error {
  constructor(message, source, offset) {
    const position = positionOf(source, offset)
    super(`第 ${position.line} 行第 ${position.column} 列：${message}`)
    this.name = 'HtmlSymbolError'
    this.line = position.line
    this.column = position.column
    this.detail = message
  }
}

/** HTML 图元里的自由变量，按首次出现排序；编辑器据此生成参数表。 */
export function htmlSymbolVariables(source) {
  const found = new Map()
  const text = String(source ?? '')
  for (const match of text.matchAll(INTERPOLATION)) {
    for (const name of identifiers(match[1])) {
      const entry = found.get(name) ?? { name, usages: [] }
      entry.usages.push((match.index ?? 0) + match[0].indexOf('{{') + 2)
      found.set(name, entry)
    }
  }
  return [...found.values()]
}

/**
 * 把 `{{ 表达式 }}` 替换成取值；值统一转义，设备读数不会凭空变成标签或属性。
 * 求值失败带行列，编辑器可以直接定位到出错的那一行。
 */
export function renderHtmlSymbol(source, scope = {}) {
  const text = String(source ?? '')
  if (text.length > HTML_SYMBOL_MAX_SOURCE) {
    throw new Error(`HTML 图元源码不能超过 ${HTML_SYMBOL_MAX_SOURCE} 个字符`)
  }
  return text.replace(INTERPOLATION, (match, expression, offset) => {
    try {
      return escapeHtml(textOf(evaluate(expression, scope)))
    } catch (cause) {
      throw new HtmlSymbolError(cause?.message ?? String(cause), text, offset)
    }
  })
}

/**
 * HTML 白名单清洗：丢弃可执行/可外链元素，属性只留展示用。
 * 预览额外套了 shadow root、运行态不接指针事件，这里仍做清洗——落库的源码
 * 会被缩略图、导出与别的宿主消费，安全边界不能只靠某一处渲染环境。
 */
export function sanitizeHtmlSymbol(source) {
  const text = String(source ?? '')
  if (text.length > HTML_SYMBOL_MAX_SOURCE) {
    throw new Error(`HTML 图元源码不能超过 ${HTML_SYMBOL_MAX_SOURCE} 个字符`)
  }
  if (/@import/i.test(text) || /url\(\s*['"]?\s*(?:https?:)?\/\//i.test(text)) {
    throw new Error('HTML 图元不能引用外部样式或资源；图片请内嵌为 data: URL')
  }
  const withoutBlocks = text.replace(
    /<\s*(script|iframe|frame|frameset|object|embed|link|meta|base|form|input|button|textarea|select|option|audio|video|source|track|template|slot|canvas)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    ''
  ).replace(
    /<\s*(script|iframe|frame|frameset|object|embed|link|meta|base|form|input|button|textarea|select|option|audio|video|source|track|canvas)\b[^>]*\/?>/gi,
    ''
  )
  return withoutBlocks.replace(/<\s*\/?\s*([A-Za-z][\w:-]*)([^>]*)>/g, (tag, raw, rest) => {
    const name = raw.toLowerCase()
    if (DROPPED_WITH_CONTENT.has(name)) return ''
    if (!ALLOWED_TAGS.has(name)) return ''
    if (tag.startsWith('</')) return `</${name}>`
    const selfClosing = /\/\s*$/.test(rest)
    return `<${name}${sanitizeAttributes(rest, name)}${selfClosing ? ' />' : '>'}`
  })
}

function sanitizeAttributes(rest, tag) {
  let out = ''
  const pattern = /([:@\w.-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
  for (const match of String(rest).matchAll(pattern)) {
    // 保留原始大小写：SVG 的 viewBox / preserveAspectRatio 区分大小写，转小写会让内联 SVG 失效。
    const raw = match[1]
    const name = raw.toLowerCase()
    if (name === '/' || name.endsWith('/')) continue
    if (/^on/i.test(name) || name === 'srcdoc') continue
    const value = match[2] ?? match[3] ?? match[4] ?? ''
    if (/^\s*javascript:/i.test(value) || /^\s*vbscript:/i.test(value) || /expression\s*\(/i.test(value)) continue
    if (URL_ATTRIBUTES.has(name) && !/^\s*(?:data:image\/(?:png|jpeg|svg\+xml)|#)/i.test(value)) continue
    // SVG 的命名空间声明与大小写敏感的几何属性要原样保留，否则内联 <svg> 无法解析。
    if (tag === 'svg' && (name === 'xmlns' || name === 'viewbox' || name === 'preserveaspectratio')) {
      out += ` ${raw}="${escapeAttribute(value)}"`
      continue
    }
    out += value ? ` ${raw}="${escapeAttribute(value)}"` : ` ${raw}`
  }
  return out
}

/**
 * HTML 图元 → 可直接交给 <img> / Leafer Image 的 SVG data URL。
 * 用 <foreignObject> 让浏览器排版 HTML，再作为图片绘进 canvas：
 * 不依赖 html-in-canvas 新 API，Electron 与较旧的 Chromium 都能画。
 * 只有内嵌 data: 资源会进来（清洗阶段已保证），所以不会污染画布，也不会发起网络请求。
 */
export function htmlSymbolSvgDocument(input) {
  const width = Number(input?.width) > 0 ? Number(input.width) : 128
  const height = Number(input?.height) > 0 ? Number(input.height) : 128
  const style = `${HTML_SYMBOL_BASE_STYLE}${input?.palette ? paletteStyle(input.palette) : ''}`
  const html = String(input?.html ?? '')
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${round(width)}" height="${round(height)}" ` +
    `viewBox="0 0 ${round(width)} ${round(height)}">` +
    `<foreignObject x="0" y="0" width="${round(width)}" height="${round(height)}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" class="scada-html-symbol" style="width:${round(width)}px;height:${round(height)}px">` +
    `<style>${escapeXmlText(style)}</style>${html}</div></foreignObject></svg>`
  )
}

/** 同上，编码成 data URL；缩略图、导出与画布共用这一份产物。 */
export function htmlSymbolDataUrl(input) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(htmlSymbolSvgDocument(input))}`
}

/** 调色板 → CSS 变量，让 HTML 图元也能跟随主题与节点状态换色。 */
function paletteStyle(palette) {
  const name = {
    body: '--sym-body',
    outline: '--sym-outline',
    muted: '--sym-muted',
    accent: '--sym-accent',
    accentDim: '--sym-accent-dim',
    warm: '--sym-warm'
  }
  const declarations = Object.entries(name)
    .filter(([key]) => palette?.[key])
    .map(([key, variable]) => `${variable}:${palette[key]};`)
    .join('')
  // 变量必须落在规则里：快照文档没有 body 时由包装 div（.scada-html-symbol）承载。
  return declarations ? `body,.scada-html-symbol{${declarations}}` : ''
}

function round(value) {
  return Math.round(value * 1000) / 1000
}

function escapeXmlText(value) {
  return String(value).replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[ch])
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[ch])
}

function escapeAttribute(value) {
  return escapeHtml(value)
}

function textOf(value) {
  return value === null || value === undefined ? '' : String(value)
}

function positionOf(source, offset) {
  const before = String(source).slice(0, Math.max(0, offset))
  return { line: before.split('\n').length, column: offset - before.lastIndexOf('\n') }
}
