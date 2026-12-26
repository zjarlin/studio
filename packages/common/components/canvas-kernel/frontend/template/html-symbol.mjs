// HTML 图元：用一段 HTML + CSS 描述图元外观，变量写作 `{{ 表达式 }}`。
// 与 SVG 模板并列的第二种「定义」写法：模板走 parts 求值，HTML 走浏览器排版后截快照，
// 两条路径共用同一个表达式求值器与同一份参数表，不引入第二套表达式语言。
//
// 纯字符串函数，不读写 DOM：编辑器预览、运行时叠加层与离屏截快照都调用这里，
// 只有真正排版（浏览器排版 / canvas）交给宿主，本模块不依赖 window。

import { evaluate, identifiers } from './expression.mjs'
import { hasHtmlDirectives, htmlTemplateVariables, renderHtmlTemplate } from './html-directives.mjs'
import { wrapBareSvgFragment } from './svg-fragment.mjs'
import { sourceDrawableScript } from '../core/source-drawable-runtime.mjs'
import { validateUploadEntries } from '../core/html-upload.mjs'
import { validateExportFile } from '../core/html-export.mjs'
import { HOST_BUILD_CONFIG_KEYS, buildConfigurationSnapshot, isHostBuildConfigKey } from './build-config.mjs'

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
  // 已注入完整引擎时按引擎判定（能识别 for / dim / 标签），否则退回行式写法。
  if (scriptEngine) return htmlScriptLocalNames(script)
  const names = []
  for (const { name } of scriptStatements(script)) {
    if (!names.includes(name)) names.push(name)
  }
  return names
}

/**
 * 取值脚本引擎的注入点。
 *
 * 内核默认只用「一行一个 name = 表达式」的极简写法（零依赖、可独立测试）；
 * 宿主（scada-ui）启动时注入项目共用的 VB 风格解释器，图元取值脚本就与
 * 接口取值脚本、项目脚本资产使用同一套语义、同一套报错与同一套补全。
 * 注入的是纯函数，内核仍然不 import 任何业务包，依赖方向不变。
 */
let scriptEngine = null

/** 注入取值脚本引擎；传 null 恢复内置的行式解释。 */
export function setHtmlScriptEngine(engine) {
  scriptEngine = typeof engine?.evaluate === 'function' ? engine : null
}

/** 当前是否已注入外部引擎；编辑器据此切换提示文案（行式 / 完整语法）。 */
export function htmlScriptEngineName() {
  return scriptEngine?.name ?? 'lines'
}

/** 取出脚本里由引擎判定的局部变量名，供参数表排除「脚本自己算出来的名字」。 */
export function htmlScriptLocalNames(script) {
  const text = String(script ?? '')
  if (!text.trim()) return []
  if (scriptEngine?.locals) {
    try {
      return scriptEngine.locals(text)
    } catch {
      return []
    }
  }
  try {
    return scriptStatements(text).map((statement) => statement.name)
  } catch {
    return []
  }
}

/**
 * 解释取值脚本，返回要合并进渲染作用域的变量。
 * 优先走注入的完整解释器（支持 if / for / 数组下标）；没有注入时退回行式写法，
 * 保证 canvas-kernel 单独使用时行为不变。
 */
export function evaluateHtmlSymbolScript(script, scope = {}) {
  const text = String(script ?? '')
  if (!text.trim()) return {}
  if (scriptEngine) {
    return scriptEngine.evaluate(text, scope)
  }
  const values = {}
  for (const { name, expression, line } of scriptStatements(text)) {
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
  const statements = []
  const lines = text.split('\n')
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

const DOCUMENT_DOCTYPE = /<!doctype[^>]*>/gi
const DOCUMENT_HTML_TAG = /<\s*\/?\s*html\b[^>]*>/gi
const DOCUMENT_HEAD_BLOCK = /<head\b[^>]*>([\s\S]*?)<\/\s*head\s*>/i
const DOCUMENT_BODY_BLOCK = /<body\b[^>]*>([\s\S]*?)<\/\s*body\s*>/i
const DOCUMENT_STYLE_BLOCK = /<style\b[^>]*>[\s\S]*?<\/\s*style\s*>/gi

/* ------------------------- 整页源码：桌面设计视口 ------------------------- */

/** 桌面设计视口：整段网页固定按这个尺寸排版，再整体缩进图元盒子。 */
export const HTML_SYMBOL_PAGE_VIEWPORT = Object.freeze({ width: 1440, height: 900 })
/** 「那张纸」的容器类名：快照、预览与运行态共用。 */
export const HTML_SYMBOL_PAGE_CLASS = 'scada-html-page'
/** 包装标记：带它说明已经收敛过，不能再包第二层。 */
export const HTML_SYMBOL_PAGE_ATTR = 'data-scada-page'

const PAGE_WRAPPED = new RegExp(`<div[^>]*\\b${HTML_SYMBOL_PAGE_ATTR}\\s*=`, 'i')

function alreadyPageWrapped(source) {
  return PAGE_WRAPPED.test(String(source ?? ''))
}

/**
 * 这段源码要不要按桌面设计视口排版？
 *
 * 判据是「整段文档外壳 + 宽度型 `@media`」两条同时成立：
 * - 只有外壳、没有宽度型媒体查询：它就是一个普通片段（例如内联 SVG 外面包了一层
 *   `<html><body>`），按图元盒子排版才是作者想要的；
 * - 没有外壳、只有 `@media`：同样是片段，盒子就是它的视口。
 *
 * 刻意**不看** `vh/vw`：`100vh` 在片段里折算成 `100%` 已经能得到「铺满盒子」的效果，
 * 把这类片段一并按 1440×900 缩小，结果是内容缩成指甲盖。
 */
function needsPageViewport(source) {
  const text = String(source ?? '')
  if (!/<!doctype\s+html|<html\b|<body\b/i.test(text)) return false
  return widthMediaQueries(text)
}

/** 有没有「随视口宽高变化」的媒体查询；其余条件（prefers-* 等）不算。 */
function widthMediaQueries(text) {
  for (const match of String(text ?? '').matchAll(/@media\b([^{]*)\{/gi)) {
    const prelude = match[1]
    if (/\b(?:max|min)-(?:width|height)\b/i.test(prelude)) return true
    if (/\b(?:width|height)\s*(?:<=|>=|<|>|=)/i.test(prelude)) return true
    if (/(?:<=|>=|<|>)\s*(?:width|height)\b/i.test(prelude)) return true
    if (/\b(?:aspect-ratio|orientation)\b/i.test(prelude)) return true
  }
  return false
}

/**
 * 整页源码 → 设计视口尺寸；不是整页返回 null。
 * 已经包装过的产物直接读标记，保证「二次清洗」不会再判一次。
 */
export function htmlSymbolPageOf(source) {
  const text = String(source ?? '')
  const wrapped = new RegExp(
    `<div[^>]*\\b${HTML_SYMBOL_PAGE_ATTR}\\s*=\\s*["']?(\\d+)x(\\d+)`,
    'i'
  ).exec(text)
  if (wrapped) return { width: Number(wrapped[1]), height: Number(wrapped[2]) }
  return needsPageViewport(text) ? { ...HTML_SYMBOL_PAGE_VIEWPORT } : null
}

/** 设计视口 → 图元盒子的 contain 换算：等比缩放并居中。 */
export function htmlSymbolPageFit(input) {
  const boxW = Number(input?.boxW) > 0 ? Number(input.boxW) : 128
  const boxH = Number(input?.boxH) > 0 ? Number(input.boxH) : 128
  const pageW = Number(input?.pageW) > 0 ? Number(input.pageW) : HTML_SYMBOL_PAGE_VIEWPORT.width
  const pageH = Number(input?.pageH) > 0 ? Number(input.pageH) : HTML_SYMBOL_PAGE_VIEWPORT.height
  const scale = Math.min(boxW / pageW, boxH / pageH)
  // 不做四舍五入：调用方（iframe 开框、指针换算）要把几何当成精确值用，
  // 只在小数位上取整会让 128/1440 与 0.089 之间差出近 1% 的偏移。
  return {
    scale,
    x: (boxW - pageW * scale) / 2,
    y: (boxH - pageH * scale) / 2
  }
}

/**
 * 快照里的「那张纸」几何：定位 + `contain` 缩放，全部带 `!important`。
 * 作者写的 `body{height:100%}` / `main{width:100%}` 压不扁它。
 */
export function htmlSymbolPageStyle(html, width, height) {
  const page = htmlSymbolPageOf(html)
  if (!page) return ''
  const fit = htmlSymbolPageFit({
    boxW: width,
    boxH: height,
    pageW: page.width,
    pageH: page.height
  })
  return (
    `.${HTML_SYMBOL_PAGE_CLASS}{position:absolute!important;left:${round(fit.x)}px!important;top:${round(fit.y)}px!important;` +
    `width:${page.width}px!important;height:${page.height}px!important;margin:0!important;` +
    `transform-origin:0 0;transform:scale(${round(fit.scale)})}`
  )
}

/**
 * 实时文档里的「那张纸」几何：只定尺寸，**不缩放**。
 *
 * 实时 iframe 本身就按设计视口开（见 `htmlSymbolLiveViewport`），缩放交给外层元素；
 * 这里再带 `scale` 的话几何会被缩两次，画面只剩左上角一小块。
 */
export function htmlSymbolPageBaseStyle(html) {
  const page = htmlSymbolPageOf(html)
  if (!page) return ''
  return (
    `.${HTML_SYMBOL_PAGE_CLASS}{position:absolute!important;left:0!important;top:0!important;` +
    `width:${page.width}px!important;height:${page.height}px!important;margin:0!important;` +
    `overflow:hidden}`
  )
}

/**
 * 实时 iframe 的视口尺寸：整页源码用真实设计视口开框，再整体缩进图元盒子。
 *
 * 为什么必须这样做：`<foreignObject>` 里的 `@media` 可以在清洗阶段静态求值，
 * 但页面**脚本**里的 `matchMedia('(max-width:660px)')`、`innerWidth`、`ResizeObserver`
 * 都是浏览器在现场按 iframe 的真实宽度算的，静态求值管不到。128px 的 iframe 会让
 * 脚本判定「这是手机」，于是把构图切到移动端分支（实测：`viewBox` 换成 `262 -14 654 650`，
 * 画布上只看到局部放大）。把 iframe 开成 1440×900 再整体缩放，
 * 脚本与 CSS 读到的都是设计视口，设计态与运行态才是同一张画面。
 *
 * @returns 非整页片段返回 null（iframe 直接按图元盒子尺寸开）。
 */
export function htmlSymbolLiveViewport(html, width, height) {
  const page = htmlSymbolPageOf(html)
  if (!page) return null
  const fit = htmlSymbolPageFit({
    boxW: width,
    boxH: height,
    pageW: page.width,
    pageH: page.height
  })
  return { width: page.width, height: page.height, scale: fit.scale, x: fit.x, y: fit.y }
}


/**
 * 整段网页 → 图元片段。作者常直接把一个完整 HTML 文件粘进来，但图元只是画面里的
 * 一个盒子：`<head>` 里的 title / meta / link 没有意义，`<html>`、`<body>` 外壳也会
 * 让快照变成非法 XML。这里只保留 head 里的 `<style>` 与 body 内容，
 * 其余外壳丢掉；已经是片段时按原样返回，不做二次包装。
 */
// JS/CSS 是原始文本，不能把里面的标签字符串、指令与插值当成 HTML。
function protectRawBlocks(source, pattern = /<script\b[^>]*>[\s\S]*?<\/\s*script\s*>/gi) {
  const blocks = []
  const original = String(source ?? '')
  let prefix = 'SCADA_RAW_'
  while (original.includes(prefix)) prefix += '_'
  const text = original.replace(pattern, block => {
    const token = `${prefix}${blocks.length}_END`
    blocks.push(block)
    return token
  })
  const restore = value => value.replace(new RegExp(`${prefix}(\\d+)_END`, 'g'), (_, index) => blocks[Number(index)])
  return { text, restore }
}

export function htmlSymbolFragment(source, size) {
  const text = String(source ?? '')
  // 已经按设计视口包好（实时文档二次清洗会走到这里）：原样返回，不再收敛一次。
  // 第二次收敛会把包装拆掉、退回「按图元盒子排版」，这正是运行态与设计态分叉的地方。
  if (alreadyPageWrapped(text)) return text
  const raw = protectRawBlocks(text)
  return raw.restore(htmlFragment(raw.text, size))
}

function htmlFragment(source, size) {
  const text = String(source ?? '')
  const page = needsPageViewport(text) ? HTML_SYMBOL_PAGE_VIEWPORT : null
  const head = DOCUMENT_HEAD_BLOCK.exec(text)
  const styles = head ? (head[1].match(DOCUMENT_STYLE_BLOCK) ?? []).join('\n') : ''
  const body = DOCUMENT_BODY_BLOCK.exec(text)
  // 只有一串 `<path>` 的裸片段（矢量描摹的常见输出）补上 <svg viewBox>：
  // 没有根元素的图形在 XHTML 里是未知标签，保存能过、画面却是空白。
  const fragment = body
    ? wrapBareSvgFragment(scopeDocumentStyles(`${styles}\n${body[1]}`.trim(), page), size)
    : (() => {
        // 没有 <body> 的「伪文档」：丢掉 head 外壳与 doctype / <html>，head 里的样式仍保留。
        const rest = head ? text.replace(DOCUMENT_HEAD_BLOCK, '') : text
        return wrapBareSvgFragment(
          scopeDocumentStyles(
            `${styles}\n${rest.replace(DOCUMENT_DOCTYPE, '').replace(DOCUMENT_HTML_TAG, '')}`.trim(),
            page
          ),
          size
        )
      })()
  if (!page) return fragment
  // 整页模式：整份内容装进「那张纸」，页面级选择器（html/body/:root）也改写到它身上。
  return (
    `<div class="${HTML_SYMBOL_PAGE_CLASS}" ${HTML_SYMBOL_PAGE_ATTR}="${page.width}x${page.height}">` +
    `${fragment}</div>`
  )
}

/**
 * 整段网页的样式常写给 `html` / `body` / `:root`，而图元只有一个固定尺寸的盒子。
 * 把这三类选择器改写到图元根元素上，页面级背景、字体与 flex 布局才不会整块丢掉；
 * 只改选择器位置（`{` 之前），声明值与 `@media` / `@keyframes` 前导原样保留。
 */
function scopeDocumentStyles(fragment, page) {
  let out = ''
  let segmentStart = 0
  let index = 0
  const text = String(fragment ?? '')
  for (const match of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/\s*style\s*>/gi)) {
    const open = (match.index ?? 0) + match[0].indexOf('>') + 1
    out += text.slice(segmentStart, open) + scopeCss(match[1], page)
    segmentStart = open + match[1].length
    index = segmentStart
  }
  if (index === 0) return text
  return out + text.slice(segmentStart)
}

// 图元是一个固定尺寸的盒子，没有视口：vh / vw 换成百分比才有可预期的比例。
// 整页模式则折成设计视口像素——页面脚本量到的 1440×900 与样式里的 100vh 必须是同一个值。
const VIEWPORT_UNIT = /(-?\d*\.?\d+)(vh|vw|vmin|vmax)\b/gi

function viewportUnitValue(size, unit, page) {
  const number = Number(size) || 0
  const base = unit.toLowerCase()
  if (base === 'vh') return `${round((number / 100) * page.height)}px`
  if (base === 'vw') return `${round((number / 100) * page.width)}px`
  if (base === 'vmin') return `${round((number / 100) * Math.min(page.width, page.height))}px`
  return `${round((number / 100) * Math.max(page.width, page.height))}px`
}

function scopeCss(css, page) {
  // 整页模式先按设计视口把宽度型 @media 静态展开/丢弃：放进图元盒子以后，
  // 浏览器会拿「盒子的宽度」重新求值，那正好会命中移动端分支（这就是裁切的根因）。
  const flattened = page ? flattenMediaQueries(String(css ?? ''), page) : css
  const scoped = String(flattened ?? '').replace(VIEWPORT_UNIT, (_, size, unit) =>
    page ? viewportUnitValue(size, unit, page) : `${size}%`
  )
  let out = ''
  let start = 0
  let depth = 0
  for (let index = 0; index < scoped.length; index += 1) {
    const char = scoped[index]
    if (char === '{') {
      const prelude = scoped.slice(start, index)
      // @media / @keyframes 等块的前导原样保留，里面的规则会继续按同一循环处理。
      out += prelude.trimStart().startsWith('@') ? prelude : scopePrelude(prelude, page)
      out += '{'
      depth += 1
      start = index + 1
    } else if (char === '}') {
      out += scoped.slice(start, index) + '}'
      depth -= 1
      start = index + 1
    } else if (char === ';' && depth === 0) {
      // 顶层 @import 之类已在外层拒绝；其余语句原样带过。
      out += scoped.slice(start, index + 1)
      start = index + 1
    }
  }
  return out + scoped.slice(start)
}

/* --------------------- 宽度型 @media 的静态求值 --------------------- */

/**
 * 把 `@media` 按**设计视口**判一次，再决定展开还是丢弃。
 *
 * 为什么必须静态求值：`<foreignObject>` 里的 `@media` 由浏览器按**外层 `<img>` 的
 * CSS 显示宽度**求值，既不看 SVG 根宽，也不看 foreignObject 尺寸。整页塞进 128px
 * 的图元盒子时，`@media(max-width:660px)` 必然命中移动端分支，整页只剩左上角一块。
 * 与其依赖一个不可控的求值上下文，不如在清洗阶段就按 1440×900 判掉。
 *
 * 返回 true / false / null（null = 含无法静态判定的条件，例如 `prefers-*`，保留原样）。
 */
function flattenMediaQueries(css, page) {
  const text = stripCssComments(String(css ?? ''))
  return spliceMediaQueries(text, page, 0).text
}

function spliceMediaQueries(text, page, from) {
  let out = ''
  let cursor = from
  const media = /@media\b/gi
  media.lastIndex = from
  let match
  while ((match = media.exec(text))) {
    const preludeStart = match.index + match[0].length
    const open = text.indexOf('{', preludeStart)
    if (open < 0) break
    const close = matchBrace(text, open)
    if (close < 0) break
    const prelude = text.slice(preludeStart, open)
    const condition = evaluateMediaQuery(prelude, page)
    out += text.slice(cursor, match.index)
    if (condition === false) {
      // 整块丢弃（含内部规则）。
    } else if (condition === true) {
      // 展开：内部规则继续按同一套规则处理（可能还嵌着 @media）。
      out += spliceMediaQueries(text.slice(open + 1, close), page, 0).text
    } else {
      // 判不了（prefers-* / hover 等）：原样保留，连内部一起留着。
      out += text.slice(match.index, close + 1)
    }
    cursor = close + 1
    media.lastIndex = cursor
  }
  return { text: out + text.slice(cursor) }
}

function matchBrace(text, open) {
  let depth = 0
  for (let index = open; index < text.length; index += 1) {
    const char = text[index]
    if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return -1
}

function stripCssComments(css) {
  return String(css ?? '').replace(/\/\*[\s\S]*?\*\//g, '')
}

/**
 * `@media` 条件 → true / false / null。
 * 逗号是「或」，`and` 是「与」，`not` 取反，`only` 只是历史遗留前缀。
 */
function evaluateMediaQuery(prelude, page) {
  const queries = splitTopLevel(String(prelude ?? ''), ',')
  let unknown = false
  for (const query of queries) {
    const result = evaluateSingleQuery(query, page)
    if (result === true) return true
    if (result === null) unknown = true
  }
  return unknown ? null : false
}

function evaluateSingleQuery(query, page) {
  let text = String(query ?? '').trim()
  let negate = false
  if (/^not\b/i.test(text)) {
    negate = true
    text = text.replace(/^not\b/i, '').trim()
  }
  text = text.replace(/^only\b/i, '').trim()
  let result = true
  let unknown = false
  for (const part of splitTopLevel(text, 'and')) {
    const value = evaluateMediaTerm(part.trim(), page)
    if (value === false) { result = false; unknown = false; break }
    if (value === null) unknown = true
  }
  if (!result) return negate ? true : false
  if (unknown) return null
  return negate ? false : true
}

function evaluateMediaTerm(term, page) {
  const raw = String(term ?? '').trim()
  if (!raw) return null
  // 媒体类型：图元只在一张屏幕上显示，print / speech 直接判否。
  if (!raw.startsWith('(')) {
    const type = raw.toLowerCase()
    if (type === 'all' || type === 'screen') return true
    if (type === 'print' || type === 'speech') return false
    return null
  }
  const feature = raw.replace(/^\(|\)$/g, '').trim()

  // 范围写法：`width <= 660px`、`660px <= width`、`400px <= width <= 900px`
  const range = /^(-?[\d.]+)(px|em|rem)?\s*(<=|>=|<|>)\s*(width|height)\s*(?:(<=|>=|<|>)\s*(-?[\d.]+)(px|em|rem)?)?$/i.exec(feature)
  const rangeRev = /^(width|height)\s*(<=|>=|<|>)\s*(-?[\d.]+)(px|em|rem)?$/i.exec(feature)
  if (range || rangeRev) {
    const name = (range ? range[4] : rangeRev[1]).toLowerCase()
    const actual = name === 'width' ? page.width : page.height
    const compare = (op, value) => {
      if (op === '<=') return actual <= value
      if (op === '>=') return actual >= value
      if (op === '<') return actual < value
      return actual > value
    }
    const input = (value, unit) => {
      const number = Number(value)
      if (!Number.isFinite(number)) return NaN
      // em/rem 按 16px 估：这里只做分支判定，不需要字体上下文精度。
      return unit && unit.toLowerCase().startsWith('em') ? number * 16 : number
    }
    if (range) {
      const ok1 = compare(range[3], input(range[1], range[2]))
      if (!ok1) return false
      if (!range[4]) return true
      return compare(range[4], input(range[6], range[7]))
    }
    return compare(rangeRev[2], input(rangeRev[3], rangeRev[4]))
  }

  const named = /^(max-width|min-width|width|max-height|min-height|height)\s*:\s*(-?[\d.]+)(px|em|rem)?$/i.exec(feature)
  if (named) {
    const kind = named[1].toLowerCase()
    const number = Number(named[2])
    const unit = (named[3] ?? 'px').toLowerCase()
    const value = unit.startsWith('em') ? number * 16 : number
    const actual = kind.includes('height') ? page.height : page.width
    if (kind === 'width') return actual === value
    if (kind === 'height') return actual === value
    if (kind.startsWith('max-')) return actual <= value
    return actual >= value
  }

  const ratio = /^aspect-ratio\s*:\s*(-?[\d.]+)\s*(?:\/\s*(-?[\d.]+))?$/i.exec(feature)
  if (ratio) {
    const left = Number(ratio[1])
    const right = ratio[2] === undefined ? 1 : Number(ratio[2])
    if (!Number.isFinite(left) || !Number.isFinite(right) || right === 0) return null
    return Math.abs(page.width / page.height - left / right) < 1e-3
  }

  const orientation = /^orientation\s*:\s*(landscape|portrait)$/i.exec(feature)
  if (orientation) {
    const landscape = page.width >= page.height
    return orientation[1].toLowerCase() === 'landscape' ? landscape : !landscape
  }

  // 其余（prefers-*、hover、any-pointer…）无法从尺寸判定，交给浏览器。
  return null
}

/** 只在括号外的分隔符上切分：`(a) and (b)` 里的 `and` 要切开，值里的逗号不能切。 */
function splitTopLevel(text, separator) {
  const parts = []
  let depth = 0
  let start = 0
  const lower = String(text ?? '').toLowerCase()
  const word = separator.toLowerCase() === 'and'
  for (let index = 0; index < lower.length; index += 1) {
    const char = lower[index]
    if (char === '(') depth += 1
    else if (char === ')') depth -= 1
    else if (depth === 0) {
      if (word) {
        if (lower.startsWith('and', index) && !/\w/.test(lower[index - 1] ?? '') && !/\w/.test(lower[index + 3] ?? '')) {
          parts.push(text.slice(start, index))
          start = index + 3
          index += 2
        }
      } else if (char === separator) {
        parts.push(text.slice(start, index))
        start = index + 1
      }
    }
  }
  parts.push(text.slice(start))
  return parts
}

// 只改选择器部分（前导空白与末尾注释不动），`html, body` 改写后去重成一条。
// 整页模式下 `html/body/:root` 指向「那张纸」而不是外层包装，所以用页面容器类名。
function scopePrelude(prelude, page) {
  const rootClass = page ? HTML_SYMBOL_PAGE_CLASS : HTML_SYMBOL_ROOT_CLASS
  const selectors = prelude.replace(
    /(^|[,>+~(\s])(html|body|:root)(?=$|[\s,>+~.){])/gi,
    `$1.${rootClass}`
  )
  const parts = selectors.split(',')
  if (parts.length < 2) return selectors
  const seen = new Set()
  return parts
    .filter((part) => {
      const key = part.trim()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .join(',')
}

/** 图元的排版容器：快照里的 foreignObject 与预览 iframe 用同一个类名。 */
export const HTML_SYMBOL_ROOT_CLASS = 'scada-html-symbol'

/**
 * 图元标签白名单：纯展示元素 + 原生表单控件的静态外观 + 内联 SVG。
 *
 * 控件（button / input / select / progress / meter / details）在快照里只呈现
 * 「属性给定的那一帧」：值、勾选、进度都是 HTML 属性算出来的，不依赖脚本。
 * 点击、输入、提交这类行为不在图片里发生——那是图元实例的事件绑定与组件图元的事。
 *
 * `<canvas>` 也放行，但它的像素只能由脚本绘制，快照里必然是空框；
 * 编辑器会提示改用内联 `<svg>`，而不是在保存时抛「不支持」。
 */
const ALLOWED_TAGS = new Set([
  'div', 'span', 'p', 'b', 'i', 'strong', 'em', 'small', 'u', 's', 'br', 'hr', 'code', 'pre',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'label', 'section', 'header', 'footer', 'main', 'article', 'nav', 'aside', 'figure', 'figcaption',
  'blockquote', 'address', 'time', 'mark', 'abbr', 'sub', 'sup', 'kbd', 'samp', 'var', 'a',
  'img', 'picture',
  // 表单控件的静态外观：值来自 value / checked / selected / open 等属性。
  'button', 'input', 'textarea', 'select', 'option', 'optgroup', 'fieldset', 'legend', 'output',
  'progress', 'meter', 'details', 'summary', 'canvas',
  'svg', 'g', 'rect', 'circle', 'ellipse', 'line', 'path', 'polygon', 'polyline', 'text', 'tspan',
  'style'
])

// SVG 定义、复用、渐变与滤镜也是图形内容；XML 快照必须保留规范大小写。
const SVG_TAG_NAMES = new Map([
  'defs', 'desc', 'symbol', 'use', 'image', 'clipPath', 'mask', 'pattern',
  'linearGradient', 'radialGradient', 'stop', 'filter', 'feBlend', 'feColorMatrix',
  'feComponentTransfer', 'feComposite', 'feConvolveMatrix', 'feDiffuseLighting',
  'feDisplacementMap', 'feDistantLight', 'feDropShadow', 'feFlood', 'feFuncA',
  'feFuncB', 'feFuncG', 'feFuncR', 'feGaussianBlur', 'feImage', 'feMerge',
  'feMergeNode', 'feMorphology', 'feOffset', 'fePointLight', 'feSpecularLighting',
  'feSpotLight', 'feTile', 'feTurbulence'
].map((name) => [name.toLowerCase(), name]))

/**
 * 会连同内容一起丢弃的标签：能执行脚本、能发网络请求，或依赖媒体管线才能显示。
 * 表单控件不在此列——它们只在快照里显示静态外观，不提交、不聚焦。
 */
const DROPPED_TAG_NAMES = [
  'script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'link', 'meta', 'base',
  // 文档级外壳：整段网页粘贴进来时 <title>/<head> 的文字不是图元内容。
  'title', 'head', 'noscript', 'template', 'slot',
  'audio', 'video', 'source', 'track', 'dialog'
]
const DROPPED_WITH_CONTENT = new Set(DROPPED_TAG_NAMES)
const DROPPED_ALTERNATION = DROPPED_TAG_NAMES.join('|')
/** 成对块：连同内部文本一起删，避免脚本正文被当成可见内容。 */
const DROP_PAIRED = new RegExp(
  `<\\s*(${DROPPED_ALTERNATION})\\b[^>]*>[\\s\\S]*?<\\s*\\/\\s*\\1\\s*>`,
  'gi'
)
/** 孤立标签：没有闭合的脚本/外链元素同样删掉。 */
const DROP_SINGLE = new RegExp(`<\\s*(?:${DROPPED_ALTERNATION})\\b[^>]*\\/?>`, 'gi')

/**
 * HTML 空元素：没有子节点，XML 快照里必须自闭合，否则整份文档解析失败、图元整块空白。
 * 这份名单同时供清洗（统一输出 `<input />`）与 XML 修补使用。
 */
const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'keygen', 'link',
  'meta', 'param', 'source', 'track', 'wbr'
])

/**
 * 布尔属性：HTML 允许只写名字（`<input checked>`），XML 必须写成 `checked=""`。
 * 不补值的话整份 XHTML 快照解析失败，浏览器把图片当坏图——这正是「填了属性就白屏」的根因。
 */
const BOOLEAN_ATTRIBUTES = new Set([
  'checked', 'disabled', 'selected', 'multiple', 'readonly', 'required', 'open', 'controls',
  'autoplay', 'loop', 'muted', 'hidden', 'novalidate', 'formnovalidate', 'reversed',
  'allowfullscreen', 'default', 'inert', 'itemscope', 'playsinline', 'autofocus'
])

const URL_ATTRIBUTES = new Set(['href', 'src', 'xlink:href', 'action', 'formaction', 'poster'])
/** 多值 URL 属性：逐项校验成本高且图元不需要，直接丢弃。 */
const DROPPED_ATTRIBUTES = new Set(['srcset', 'imagesrcset', 'data', 'codebase', 'manifest'])

/** 版面默认值：图元坐标固定，排版盒与图元同尺寸，作者只管内容与样式。 */
export const HTML_SYMBOL_BASE_STYLE = `html,body{margin:0;padding:0;width:100%;height:100%;background:transparent}
*,*::before,*::after{box-sizing:border-box}
body,.scada-html-symbol{width:100%;height:100%;overflow:hidden;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;
--sym-body:#172b3c;--sym-outline:#b8d2e4;--sym-muted:#526b7e;--sym-accent:#38bdf8;
--sym-accent-dim:#38bdf840;--sym-warm:#fbbf24}
.scada-html-symbol{position:relative}
.scada-html-page{position:absolute;left:0;top:0;transform-origin:0 0;overflow:hidden;
background:transparent;font-family:inherit;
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
  const { text } = protectRawBlocks(htmlSymbolFragment(source), /<(script|style)\b[^>]*>[\s\S]*?<\/\s*\1\s*>/gi)
  // 用了 Vue 风格指令时按模板解析收集：v-for 的局部变量不能进参数表，
  // 否则「列表项变量」会被误当成用户要填的参数。
  if (hasHtmlDirectives(text)) {
    return htmlTemplateVariables(text).map((name) => {
      const at = text.indexOf(name)
      return { name, usages: at === -1 ? [] : [at] }
    })
  }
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
export function renderHtmlSymbol(source, scope = {}, size) {
  const { text, restore } = protectRawBlocks(htmlSymbolFragment(source, size), /<(script|style)\b[^>]*>[\s\S]*?<\/\s*\1\s*>/gi)
  // 用了 v-if / v-for / :attr 时走模板编译：结果同样是 HTML 字符串，
  // 之后仍然过白名单清洗，不引入第二套渲染器，也不需要运行时 eval。
  if (hasHtmlDirectives(text)) return restore(renderHtmlTemplate(text, scope))
  return restore(text.replace(INTERPOLATION, (match, expression, offset) => {
    try {
      return escapeHtml(textOf(evaluate(expression, scope)))
    } catch (cause) {
      throw new HtmlSymbolError(cause?.message ?? String(cause), text, offset)
    }
  }))
}

/**
 * HTML 白名单清洗：丢弃可执行/可外链元素，属性只留展示用。
 * 预览额外套了 shadow root、运行态不接指针事件，这里仍做清洗——落库的源码
 * 会被缩略图、导出与别的宿主消费，安全边界不能只靠某一处渲染环境。
 *
 * 表单控件保留「静态外观」：`<input value="42">`、`<progress value=".6">`、
 * `<details open>` 都会正常排版成一帧图片；只是点了没反应（图片本来就没有交互）。
 */
export function sanitizeHtmlSymbol(source, size) {
  const text = splitScriptBlocks(htmlSymbolFragment(source, size)).rest
  if (/@import/i.test(text) || /url\(\s*['"]?\s*(?:https?:)?\/\//i.test(text)) {
    throw new Error('HTML 图元不能引用外部样式或资源；图片请内嵌为 data: URL')
  }
  // 成对的先删（脚本正文不能变成可见文字），再删落单的开/闭标签。
  const withoutBlocks = text.replace(DROP_PAIRED, '').replace(DROP_SINGLE, '')
  return withoutBlocks.replace(/<\s*\/?\s*([A-Za-z][\w:-]*)([^>]*)>/g, (tag, raw, rest) => {
    const name = raw.toLowerCase()
    if (DROPPED_WITH_CONTENT.has(name)) return ''
    if (!ALLOWED_TAGS.has(name) && !SVG_TAG_NAMES.has(name)) return ''
    const outputName = SVG_TAG_NAMES.get(name) ?? name
    if (tag.startsWith('</')) return `</${outputName}>`
    // 空元素与作者自闭合的标签（内联 SVG 的 <rect/>、<path/>）都必须带 `/`：
    // XHTML 快照里 `<rect>` 找不到闭合会整份解析失败，图元直接变坏图。
    const selfClosing = VOID_TAGS.has(name) || /\/\s*$/.test(rest)
    return `<${outputName}${sanitizeAttributes(rest, name)}${selfClosing ? ' />' : '>'}`
  })
}

/** 依赖宿主注入 Vue 全局的整包脚本指纹：旧自包含构建 `var Vue = …`，或源码包工厂 `__factories =`。 */
const SELF_CONTAINED_VUE = /\bvar\s+Vue\s*=|\bglobalThis\.Vue\s*=|\b__factories\s*=/

/**
 * 让依赖注入运行时、但仍是 classic 的整包脚本改为 module，以便排在注入的 module 运行时之后执行。
 *
 * 为什么必须改：注入的 ECharts 运行时是 module（dev 下 Vite 的 `?worker&url` 固定产出
 * ESM），module 一律延迟到解析完再按文档顺序跑；classic 却在解析到它时立刻执行。
 * 源码包产出的作者脚本是 classic（依赖 head 里 classic 注入的 Vue 全局），于是它抢在
 * 运行时之前跑，报「宿主运行时不可用：echarts」——生产构建实测就是这个错。
 *
 * 判据是「文档里还没有 module 脚本」。单文件 Vue 编译器的产物**本来就是** module，
 * 这种文档已经满足顺序要求，一个字节都不能动；旧版自包含产物的 classic `var Vue` 段
 * 同理不能改（`var Vue` 移进模块作用域后 `globalThis.Vue` 会消失）。
 *
 * 带其它 `type` 的块（`importmap` / `application/json` 数据块等）一律不碰。
 * 只在**生成文档**时改写，落库资产一个字节不动。
 */
export function deferAuthorScripts(html) {
  const text = String(html ?? '')
  // 已有 module 脚本 = Vue 编译器产物（或作者自己写了 ESM），顺序已经正确。
  if (/<script\b[^>]*\btype\s*=\s*["']?module["']?/i.test(text)) return text
  return text.replace(
    /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi,
    (match, attrs, body) =>
      /\btype\s*=/i.test(attrs) || !SELF_CONTAINED_VUE.test(body)
        ? match
        : `<script type="module"${attrs}>${body}</script>`
  )
}

/**
 * 实时文档的正文：**原样保留**作者写的一切。
 *
 * 与 `sanitizeHtmlSymbol` 的分工从这里开始——快照路径要的是「一张没有行为的图片」，
 * 所以它删脚本、删事件处理器、删外链；实时路径要的是「作者写的页面真的跑起来」，
 * 所以它一个字节都不删：`<script src>`、`onclick=`、`<iframe>`、`@import`、
 * `url(https://…)`、`<object>` 全部留着。
 *
 * 唯一仍然做的是 `htmlSymbolFragment` 的**文档收敛**（把整段网页的 head 样式搬进
 * 片段、`html/body` 选择器改写到根类、`vh/vw` 折成百分比）—— 那不是清洗，是
 * 「粘一段完整网页进来也要在图元盒子里正确排版」的必要换算；不做的话整段网页
 * 在 128×128 的盒子里是空白。
 *
 * 返回的 `scripts` / `externalScripts` 只是计数（宿主用来决定要不要注入运行时脚本），
 * 不影响正文内容。
 *
 * @returns {{ html: string, scripts: number, externalScripts: number }}
 */
export function sanitizeHtmlSymbolLive(source) {
  const fragment = htmlSymbolFragment(String(source ?? ''))
  const scripts = [...fragment.matchAll(/<script\b([^>]*)>/gi)]
  const external = scripts.filter((match) => /\bsrc\s*=/i.test(match[1])).length
  return {
    // 原样：脚本、事件处理器、外链、iframe 都不动。
    html: fragment,
    scripts: scripts.length - external,
    externalScripts: external
  }
}

/**
 * 「这份源码能不能存」的判据 —— 两条路径取其一，不再用快照单方面否决。
 *
 * - **没有脚本**：静态快照是它唯一的显示方式，所以快照必须清洗出可见内容。
 *   这时仍然拒绝外部样式/资源：`<foreignObject>` 当图片画时不加载远程字节，
 *   静默丢掉只会得到一张缺图的图元。
 * - **有脚本**：画布与预览都走 iframe 实时文档（不清洗、资源照加载），
 *   静态快照只是缩略图与导出的兜底；快照清洗不出来不算错误。
 *
 * 早先两条路径共用「快照必须成功」这一条判据，实际后果是
 * 「HTML + 脚本 + 远程图片」根本存不进图元库 —— 而它正是最常见的一类图元。
 *
 * @returns {{ html: string, live: boolean, error: Error | null }}
 *   `html` 是静态快照片段（可能为空串），`live` 表示源码里有脚本。
 */
export function htmlSymbolSavable(source, size) {
  const live = /<script\b/i.test(String(source ?? ''))
  try {
    return { html: sanitizeHtmlSymbol(source, size), live, error: null }
  } catch (error) {
    if (live) return { html: '', live, error: null }
    return { html: '', live, error: error instanceof Error ? error : new Error(String(error)) }
  }
}

/** 快照片段里有没有「看得见的东西」：文本、图形或控件都算。 */
export function htmlSymbolVisible(fragment) {
  const text = String(fragment ?? '')
  return (
    text.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() !== '' ||
    /<(?:img|svg|rect|circle|ellipse|line|path|polygon|polyline|text)\b/i.test(text) ||
    /<(?:input|select|textarea|progress|meter|canvas|details)\b/i.test(text)
  )
}

function sanitizeAttributes(rest, tag) {
  let out = ''
  const pattern = /([:@\w.-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
  for (const match of String(rest).matchAll(pattern)) {
    // 保留原始大小写：SVG 的 viewBox / preserveAspectRatio 区分大小写，转小写会让内联 SVG 失效。
    const raw = match[1]
    const name = raw.toLowerCase()
    if (name === '/' || name.endsWith('/')) continue
    // 事件处理器、内联文档与多值 URL 全部丢弃：前两者是执行面，后者图元用不到。
    if (/^on/i.test(name) || name === 'srcdoc' || DROPPED_ATTRIBUTES.has(name)) continue
    const value = match[2] ?? match[3] ?? match[4] ?? ''
    if (/^\s*javascript:/i.test(value) || /^\s*vbscript:/i.test(value) || /expression\s*\(/i.test(value)) continue
    if (URL_ATTRIBUTES.has(name) && !/^\s*(?:data:image\/(?:png|jpeg|svg\+xml)|#)/i.test(value)) continue
    // 布尔属性在 XHTML 快照里必须有值，否则整份文档解析失败（图片变坏图）。
    if (!value && BOOLEAN_ATTRIBUTES.has(name)) {
      out += ` ${raw}="${raw}"`
      continue
    }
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
 * 图元的「静态排版」诊断：清洗通过不等于画出来对。
 * 编辑器用它给出可执行的提示，而不是等用户在画布上看到空白再猜。
 * 只报告确知其必然为空的写法，不猜测。
 */
export function htmlSymbolWarnings(source) {
  const text = htmlSymbolFragment(source)
  const warnings = []
  // 有脚本时 canvas 能画（运行态走沙箱 iframe），只有「没脚本」才是必然空白。
  // 这条区分很重要：一个能跑的 canvas 被提示成空框，作者会以为功能坏了。
  if (/<\s*canvas\b/i.test(text) && !/<script\b/i.test(text)) {
    warnings.push(
      '<canvas> 是空画布：没有 <script> 时像素无从产生，快照里必然空白。' +
        '要么补一段脚本（运行态会真正执行），要么改用内联 <svg>。'
    )
  }
  if (/<\s*(?:form|label)\b[^>]*\bfor\s*=/i.test(text)) {
    warnings.push('<label for> / <form> 的关联与提交在图片里不发生，只保留文字与静态外观。')
  }
  if (/<\s*(?:input|button|select|textarea|details)\b/i.test(text)) {
    warnings.push(
      '表单控件只显示属性给定的那一帧（value / checked / selected / open），点击与输入不会发生；' +
        '需要交互请用图元实例的「事件绑定」或组件图元。'
    )
  }
  if (/<\s*slot\b/i.test(text)) {
    warnings.push('<slot> 是组件插槽语义，图元里没有宿主可填，不会产出可见内容。')
  }
  return warnings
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
  const pageStyle = htmlSymbolPageStyle(input?.html, width, height)
  const style = `${HTML_SYMBOL_BASE_STYLE}${pageStyle}${input?.palette ? paletteStyle(input.palette) : ''}`
  const html = xmlSafeFragment(String(input?.html ?? ''))
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${round(width)}" height="${round(height)}" ` +
    `viewBox="0 0 ${round(width)} ${round(height)}">` +
    `<foreignObject x="0" y="0" width="${round(width)}" height="${round(height)}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" class="${HTML_SYMBOL_ROOT_CLASS}" style="width:${round(width)}px;height:${round(height)}px">` +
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

/**
 * 快照文档必须是合法 XML，而 HTML 片段允许 `&nbsp;`、裸 `&`、CSS 里的 `>`。
 * `<style>` 内容按文本转义（CSS 语义不变），其余部分只补裸 `&`，
 * 已存在的实体保持原样，避免 `&amp;` 被重复转义。
 */
function xmlSafeFragment(fragment) {
  const text = String(fragment ?? '')
  const parts = []
  let cursor = 0
  for (const match of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/\s*style\s*>/gi)) {
    const start = match.index ?? 0
    parts.push(bareAmpersand(text.slice(cursor, start)))
    parts.push(`<style>${escapeXmlText(match[1])}</style>`)
    cursor = start + match[0].length
  }
  parts.push(bareAmpersand(text.slice(cursor)))
  return xmlStructuralFixes(parts.join(''))
}

/**
 * HTML 命名实体 → 数字字符引用。
 *
 * 快照是 `image/svg+xml`：XML 只认 `&lt; &gt; &amp; &quot; &apos;` 五个内建实体，
 * `&nbsp;`、`&middot;`、`&mdash;` 会让整份文档解析失败，浏览器给出
 * `naturalWidth=0` —— 画布上就是「设计态一片空白」，而源码看起来完全正常。
 * 这里按 HTML5 常见实体表换成 `&#160;` 这类数字引用（XML 合法，字形不变）。
 *
 * 未知实体不能原样留着（同样会打断解析），转成字面量 `&amp;name;`，
 * 作者看到的是「&name;」这五个字符，而不是整块消失。
 */
const HTML_NAMED_ENTITIES = Object.freeze({
  nbsp: 160, iexcl: 161, cent: 162, pound: 163, curren: 164, yen: 165, brvbar: 166,
  sect: 167, uml: 168, copy: 169, ordf: 170, laquo: 171, not: 172, shy: 173, reg: 174,
  macr: 175, deg: 176, plusmn: 177, sup2: 178, sup3: 179, acute: 180, micro: 181,
  para: 182, middot: 183, cedil: 184, sup1: 185, ordm: 186, raquo: 187, frac14: 188,
  frac12: 189, frac34: 190, iquest: 191, times: 215, divide: 247,
  Agrave: 192, Aacute: 193, Acirc: 194, Atilde: 195, Auml: 196, Aring: 197, AElig: 198,
  Ccedil: 199, Egrave: 200, Eacute: 201, Ecirc: 202, Euml: 203, Igrave: 204, Iacute: 205,
  Icirc: 206, Iuml: 207, ETH: 208, Ntilde: 209, Ograve: 210, Oacute: 211, Ocirc: 212,
  Otilde: 213, Ouml: 214, Oslash: 216, Ugrave: 217, Uacute: 218, Ucirc: 219, Uuml: 220,
  Yacute: 221, THORN: 222, szlig: 223, agrave: 224, aacute: 225, acirc: 226, atilde: 227,
  auml: 228, aring: 229, aelig: 230, ccedil: 231, egrave: 232, eacute: 233, ecirc: 234,
  euml: 235, igrave: 236, iacute: 237, icirc: 238, iuml: 239, eth: 240, ntilde: 241,
  ograve: 242, oacute: 243, ocirc: 244, otilde: 245, ouml: 246, oslash: 248, ugrave: 249,
  uacute: 250, ucirc: 251, uuml: 252, yacute: 253, thorn: 254, yuml: 255,
  ensp: 8194, emsp: 8195, thinsp: 8201, zwnj: 8204, zwj: 8205, lrm: 8206, rlm: 8207,
  ndash: 8211, mdash: 8212, lsquo: 8216, rsquo: 8217, sbquo: 8218, ldquo: 8220,
  rdquo: 8221, bdquo: 8222, dagger: 8224, Dagger: 8225, bull: 8226, hellip: 8230,
  permil: 8240, prime: 8242, Prime: 8243, lsaquo: 8249, rsaquo: 8250, oline: 8254,
  frasl: 8260, euro: 8364, trade: 8482, larr: 8592, uarr: 8593, rarr: 8594, darr: 8595,
  harr: 8596, crarr: 8629, lArr: 8656, uArr: 8657, rArr: 8658, dArr: 8659, hArr: 8660,
  forall: 8704, part: 8706, exist: 8707, empty: 8709, nabla: 8711, isin: 8712,
  notin: 8713, ni: 8715, prod: 8719, sum: 8721, minus: 8722, lowast: 8727, radic: 8730,
  prop: 8733, infin: 8734, ang: 8736, and: 8743, or: 8744, cap: 8745, cup: 8746,
  int: 8747, there4: 8756, sim: 8764, cong: 8773, asymp: 8776, ne: 8800, equiv: 8801,
  le: 8804, ge: 8805, sub: 8834, sup: 8835, nsub: 8836, sube: 8838, supe: 8839,
  oplus: 8853, otimes: 8855, perp: 8869, sdot: 8901, lceil: 8968, rceil: 8969,
  lfloor: 8970, rfloor: 8971, lang: 9001, rang: 9002, loz: 9674, spades: 9824,
  clubs: 9827, hearts: 9829, diams: 9830, check: 10003, cross: 10007, star: 9734,
  starf: 9733, phone: 9742, female: 9792, male: 9794, plus: 43, comma: 44, period: 46,
  colon: 58, semi: 59, excl: 33, quest: 63, num: 35, dollar: 36, percnt: 37, ast: 42,
  sol: 47, bsol: 92, lpar: 40, rpar: 41, lsqb: 91, rsqb: 93, lbrack: 91, rbrack: 93,
  lcub: 123, rcub: 125, lbrace: 123, rbrace: 125, vert: 124, verbar: 124,
  grave: 96, lowbar: 95, Hat: 94, tilde: 732, circ: 710, hyphen: 8208, dash: 8208
})

/** XML 内建实体：这些必须原样保留（换成数字引用也行，但没必要动）。 */
const XML_ENTITIES = new Set(['lt', 'gt', 'amp', 'quot', 'apos'])

function bareAmpersand(value) {
  return String(value ?? '').replace(
    /&(?:(#[0-9]+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);)?/g,
    (whole, entity) => {
      // 裸 `&`（后面没有实体名）：转义，否则 XML 解析中断。
      if (!entity) return '&amp;'
      // 数字引用与 XML 内建实体：原样保留，`&amp;` 不能被二次转义。
      if (entity[0] === '#' || XML_ENTITIES.has(entity)) return whole
      const code = HTML_NAMED_ENTITIES[entity]
      // HTML 大小写敏感实体名有重名的写法（`&Auml;` vs `&auml;`），表里都登记了。
      if (code !== undefined) return `&#${code};`
      // 未知实体：按字面量输出，既不断解析也不静默吞掉。
      return `&amp;${entity};`
    }
  )
}

/**
 * 快照是 XML：内联 `<svg>` 不加命名空间会继承外层的 XHTML，浏览器把它当未知元素，
 * 整块图形画不出来（这正是整段网页粘贴后画布空白的根因）。
 * 这里补 xmlns 并把 HTML 空元素自闭合，其余内容保持原样。
 */
function xmlStructuralFixes(fragment) {
  return String(fragment ?? '')
    .replace(/<\s*svg\b([^>]*)>/gi, (tag, rest) =>
      /\bxmlns\s*=/.test(rest)
        ? tag
        : `<svg xmlns="http://www.w3.org/2000/svg"${rest}>`
    )
    .replace(/<\s*([A-Za-z][\w:-]*)([^>]*?)\s*\/?>/g, (tag, raw, rest) => {
      if (tag.startsWith('</')) return tag
      const name = raw.toLowerCase()
      if (!VOID_TAGS.has(name) || /\/\s*$/.test(rest)) return tag
      return `<${raw}${rest} />`
    })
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

/* --------------------------- 可执行文档（实时图元） --------------------------- */

/**
 * 「静态快照」与「实时文档」是两条互不替代的路径：
 *
 * - `sanitizeHtmlSymbol` → `htmlSymbolDataUrl` → `LeaferImage`：删掉一切可执行内容，
 *   排版一帧后当图片画。选择/拖拽/缩放/旋转/导出/缩略图都走这条，图上永远没有脚本。
 * - `htmlLiveDocument` → `<iframe srcdoc>`：把作者写的东西**原样**交给浏览器，
 *   `<script>`、`<canvas>`、事件处理器、外链样式、远程图片、`fetch` 全部照跑照加载。
 *   这条路径用于「编辑预览」与「运行态显示」，不进快照、不进导出。
 *
 * 为什么必须用 iframe 而不是把 `<script>` 塞进画布：SVG 作为 `<img>` 载入时脚本被
 * 浏览器禁用，`drawImage` 只做光栅化；`innerHTML` 注入的 `<script>` 也不执行。
 * 要真正跑脚本，只有「独立浏览上下文」这一条路。
 *
 * ## 这里没有安全边界
 *
 * 图元源码就是平台作者自己写的前端代码，与 Vue SFC playground 是同一个定位：
 * 一份源码粘进来就该跑起来，能跑什么由作者决定。所以：
 *
 * 1. iframe **不设 `sandbox`**：与宿主同源，作者代码可以读 `window.parent`、
 *    调宿主已登录的接口、写真正的 localStorage —— 这正是"任意代码"的全部含义；
 * 2. 文档 **不下发限制性 CSP**：`HTML_LIVE_CSP` 只写 `*`，任何来源的脚本、样式、
 *    图片、字体、`connect-src`、worker、子 frame 都放行；
 * 3. 实时路径 **不清洗正文**：`onclick=`、`<iframe>`、`<object>`、外链 `<script src>`、
 *    `@import`、`url(https://…)` 全部保留，作者写什么就是什么。
 *
 * 仍然保留的两处不是安全边界，而是「能不能正确显示」：
 * - `htmlSymbolFragment` 把整段网页收敛成图元盒子（head 里的样式搬到片段里、
 *   `html/body` 选择器改写到根类、`vh/vw` 折成百分比）——否则粘一段网页进来是空白；
 * - 产物体积上限（`SOURCE_COMPILE_LIMITS`）——超过 3 MiB 的资产存不进图元库。
 *
 * 想收紧时不要改这里：调用方自己决定要不要把作者代码放进别的宿主环境。
 */

/**
 * 实时图元的 CSP。
 *
 * 全放开：`*` 覆盖脚本、样式、图片、字体、媒体、`connect-src`、worker 与子 frame，
 * 并显式带上 `'unsafe-inline'` / `'unsafe-eval'`（作者可能用 `new Function`、
 * 内联 `onclick=` 或动态 `import()`）。留一个 meta 而不是干脆不写，是为了让
 * 「这份文档的意图」写在产物里：谁看到 `default-src *` 都不会误以为有边界。
 */
export const HTML_LIVE_CSP = [
  "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'",
  "script-src * data: blob: 'unsafe-inline' 'unsafe-eval'",
  "style-src * data: blob: 'unsafe-inline'",
  "img-src * data: blob:",
  "font-src * data: blob:",
  "media-src * data: blob:",
  "connect-src * data: blob:",
  "worker-src * data: blob:",
  "frame-src * data: blob:",
  "child-src * data: blob:",
  "object-src * data: blob:"
].join('; ')

/**
 * 实时图元文档的默认样式。与快照共用同一组 `--sym-*` 变量，
 * 所以同一份源码在「编辑预览」和「运行态」下颜色一致。
 */
export const HTML_LIVE_BASE_STYLE = `${HTML_SYMBOL_BASE_STYLE}
html,body,.${HTML_SYMBOL_ROOT_CLASS}{width:100%;height:100%;margin:0;padding:0;overflow:hidden;background:transparent}`

/** 宿主推给实时图元的消息类型：读数更新与主题换色共用一条通道。 */
export const HTML_LIVE_MESSAGE = 'scada:html-symbol'
/** 图元回给宿主的消息类型：`ready`（脚本已就绪）与 `event`（脚本主动上报）。 */
export const HTML_LIVE_REPLY = 'scada:html-symbol:reply'

/**
 * 取出源码里的脚本块与其余内容（**只给静态快照路径用**）。
 *
 * 实时路径不再切脚本：它把作者源码整段交给浏览器，脚本本来就是正文的一部分。
 * 这里保留是因为快照必须把脚本从「可见内容」里摘掉——否则脚本正文会被排版成文字。
 */
function splitScriptBlocks(fragment) {
  const text = String(fragment ?? '')
  const scripts = []
  const rest = text.replace(/<script\b([^>]*)>([\s\S]*?)<\/\s*script\s*>/gi, (_, attrs, body) => {
    // 外链脚本（src=...）在 CSP 下必被拦，直接丢掉并计数，避免作者以为它在跑。
    if (/\bsrc\s*=/i.test(attrs)) {
      scripts.push({ external: true, code: '' })
      return ''
    }
    scripts.push({ external: false, code: body })
    return ''
  })
  return { rest, scripts }
}


/**
 * 源码 → 可直接塞进 `<iframe srcdoc>` 的完整文档。
 *
 * 与 `sanitizeHtmlSymbol` 的区别是**不清洗**：作者写的 `<script>`、`onclick=`、
 * 外链样式、远程图片、`<iframe>` 全部原样进文档（见 `sanitizeHtmlSymbolLive`）。
 * 这里只做四件事，都是在「让页面能跑」而不是「限制页面能做什么」：
 *
 * 1. 收敛成图元盒子（`htmlSymbolFragment`）并补上底座样式与调色板变量；
 * 2. 前置**桥接脚本**（`scada.onMessage` / `emit` / `ready`，宿主推读数用）；
 * 3. 追加**宿主运行时**脚本（Vue / ECharts，由 `data-symbol-runtime` 标记决定）；
 *    `{ url, module: false }` 走 classic 脚本（Vue 全局构建，早于正文且不触发模块加载），
 *    其余走 `type="module"`（ECharts 等 ESM 资产）；
 * 4. 在正文末尾补一个 `scada:source-body-ready` 事件：`source-drawable-runtime`
 *    靠它记录「作者脚本插入 DOM 之前」的节点集合，用它判断 Teleport 是否搬了节点。
 *
 * @param {{ html?: unknown, width?: unknown, height?: unknown, palette?: unknown,
 *           buildConfig?: unknown, storageSnapshot?: unknown,
 *           runtimeScripts?: Array<string | { url?: unknown, module?: unknown }> }} input
 * @returns {{ document: string, scripts: number, externalScripts: number,
 *             externalScript: boolean, truncated: boolean }}
 */
export function htmlLiveDocument(input) {
  const width = Number(input?.width) > 0 ? Number(input.width) : 128
  const height = Number(input?.height) > 0 ? Number(input.height) : 128
  const fragment = htmlSymbolFragment(String(input?.html ?? ''), { width, height })
  const live = sanitizeHtmlSymbolLive(fragment)
  const runtimeScripts = (Array.isArray(input?.runtimeScripts) ? input.runtimeScripts : [])
    .map((entry) => typeof entry === 'string'
      ? { url: entry, module: true }
      : { url: String(entry?.url ?? ''), module: entry?.module !== false })
    .filter((entry) => entry.url)
  const hasModuleRuntime = runtimeScripts.some((entry) => entry.module)
  // 实时文档的「那张纸」只定几何、**不缩放**：iframe 本身按设计视口开，
  // 缩放由外层元素做（`htmlSymbolLiveViewport`）。这里再带 scale 会缩两次。
  const pageStyle = htmlSymbolPageBaseStyle(fragment)
  const style = `${HTML_LIVE_BASE_STYLE}${pageStyle}${input?.palette ? paletteStyle(input.palette) : ''}`
  // 桥接脚本必须在作者脚本之前：作者要能直接用 `scada.onMessage`。
  const buildConfig = buildConfigurationSnapshot(input?.html, input?.buildConfig)
  const storageSnapshot = htmlSymbolStorageSnapshot(input?.storageSnapshot)
  const bridge = `<script>${htmlLiveBridgeScript(buildConfig, storageSnapshot)}</script>`
  // 宿主运行时必须是 `type="module"`：这些 URL 由宿主自己的构建产出，而 Vite 在 dev 下把
  // `?worker&url` 交给浏览器的固定是带 `import` 的 ESM（`worker_file&type=module`，
  // `worker.format` 拦不住）。用 classic `<script>` 加载它，控制台只会留一句
  // `Cannot use import statement outside a module`，图元里的 `echarts` 永远「未注入」——
  // 而生产构建恰好是自包含产物，于是成了「dev 红、build 绿」的假象。
  const runtimeTags = runtimeScripts
    .map((entry) => `<script${entry.module ? ' type="module"' : ''} src="${escapeAttribute(entry.url)}"></script>`)
    .join('')
  // importmap 必须早于任何 module 脚本：运行时是 ESM（ECharts）时要先把正文里的
  // importmap 提到 head，否则浏览器按「module 已开始加载」忽略它，Vue 的 `vue` 说明符解析失败。
  let content = live.html
  let importMapTags = ''
  if (hasModuleRuntime) {
    content = content.replace(/<script\b[^>]*\btype\s*=\s*["']?importmap["']?[^>]*>[\s\S]*?<\/script\s*>/gi, (tag) => {
      importMapTags += tag
      return ''
    })
  }
  // 有运行时脚本时，正文里的作者脚本也要跟着变成 module。
  //
  // 这是**顺序**要求，不是风格偏好：classic 脚本在解析到它时立刻执行，而 module 脚本
  // 一律推迟到文档解析完再按文档顺序执行。只把运行时改成 module、作者脚本留 classic，
  // 作者脚本就会抢在运行时之前跑，`globalThis.echarts` 还不存在 —— 生产构建实测报的
  // 「宿主运行时不可用：echarts」正是这一条。
  //
  // 只改**文档文本**，落库的资产一个字节不动：`content.html.source` 里仍是 `<script>`，
  // 完整性校验（`npm-integrity.mjs` 按字面 `<script>` 抠工厂）不受影响，
  // 也不会因为这次改动让新老资产的保存形态分叉。
  const body = hasModuleRuntime ? deferAuthorScripts(content) : content
  const document =
    `<!doctype html><html><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${HTML_LIVE_CSP}">` +
    `<style>${style}</style>${bridge}${importMapTags}${runtimeTags}</head>` +
    `<body class="${HTML_SYMBOL_ROOT_CLASS}">${body}<script>document.dispatchEvent(new Event('scada:source-body-ready'));</script></body></html>`
  return {
    document,
    scripts: live.scripts,
    externalScripts: live.externalScripts,
    externalScript: live.externalScripts > 0,
    truncated: false
  }
}

/**
 * 宿主侧的桥接代码：注入到实时文档开头，给作者脚本一个稳定的收发接口。
 *
 * 作者脚本可以用这些（都由宿主提供；桥接只是便利接口，作者写原生 `fetch`、
 * `localStorage`、`window.parent` 一样能跑 —— iframe 与宿主同源、不设 sandbox）：
 * - `onMessage(fn)`：订阅宿主推送（读数、主题）；
 * - `emit(type, detail)`：向宿主上报事件（宿主决定是否当作图元事件）；
 * - `emitRequest(kind, params)`：向宿主发起**数据请求**（表单提交等业务动作，
 *   宿主按 `NodeDataRequest` 解释；设计态被丢弃）；
 * - `scada.permitted(codes)`：问宿主「这些权限码命中没有」，返回 `Promise<boolean>`
 *   （判定在宿主现算，沙箱里没有角色表，因此也无法伪造放行；设计态恒为 `false`）；
 * - `scada.latest`：最近一次推送的载荷，脚本首帧就能读到当前读数；
 * - `scada.ready()`：显式告诉宿主可以开始推送（宿主也会在 `load` 时兜底触发）。
 */
function safeScriptJson(value) {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029')
}

/**
 * 校验进入沙箱的同步只读存储快照。
 *
 * 父桥已经按租户、文档和图元裁剪过命名空间，这里再做一次边界检查，防止调用方
 * 误把整个宿主 Storage 传进来。条目按 key 稳定排序，结果可确定性序列化。
 */
export function htmlSymbolStorageSnapshot(input) {
  const empty = { local: {}, session: {} }
  if (input == null) return empty
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('HTML 图元存储快照必须是对象')
  const result = { local: {}, session: {} }
  let entries = 0
  let bytes = 0
  for (const area of ['local', 'session']) {
    const values = input[area]
    if (values == null) continue
    if (typeof values !== 'object' || Array.isArray(values)) throw new Error(`HTML 图元 ${area} 存储快照必须是对象`)
    for (const key of Object.keys(values).sort()) {
      if (!key || key.length > 512 || key.includes('\u0000')) throw new Error('HTML 图元存储快照键无效')
      const value = values[key]
      if (typeof value !== 'string') throw new Error('HTML 图元存储快照值必须是字符串')
      const size = new TextEncoder().encode(value).byteLength
      if (size > 1024 * 1024) throw new Error('HTML 图元存储快照单值不得超过 1 MiB')
      entries += 1
      bytes += size
      if (entries > 512 || bytes > 4 * 1024 * 1024) throw new Error('HTML 图元存储快照超过 512 项或 4 MiB')
      result[area][key] = value
    }
  }
  return result
}

export function htmlLiveBridgeScript(buildConfig = {}, storageSnapshot = { local: {}, session: {} }) {
  if (buildConfig == null || typeof buildConfig !== 'object' || Array.isArray(buildConfig)) { throw new Error('构建配置必须是对象') }
  const exposedStorageSnapshot = htmlSymbolStorageSnapshot(storageSnapshot)
  const exposedBuildConfig = {}
  for (const key of HOST_BUILD_CONFIG_KEYS) {
    const value = buildConfig[key]
    if (value === undefined) { continue }
    if (!isHostBuildConfigKey(key) || (typeof value !== 'string' && typeof value !== 'boolean')) { throw new Error('构建配置包含非法键或值') }
    exposedBuildConfig[key] = value
  }
  return (
    `(function(){` +
    `var listeners=[];` +
    `var paletteVars={body:'--sym-body',outline:'--sym-outline',muted:'--sym-muted',accent:'--sym-accent',accentDim:'--sym-accent-dim',warm:'--sym-warm'};` +
    `function applyPalette(palette){if(!palette||typeof palette!=='object')return;var targets=[];if(document.body)targets.push(document.body);` +
    `if(typeof document.querySelectorAll==='function'){var nodes=document.querySelectorAll('.${HTML_SYMBOL_ROOT_CLASS}');for(var index=0;index<nodes.length;index++)if(nodes[index]!==document.body)targets.push(nodes[index])}` +
    `for(var i=0;i<targets.length;i++){var style=targets[i]&&targets[i].style;if(!style||typeof style.setProperty!=='function')continue;` +
    `for(var key in paletteVars){var value=palette[key];if(typeof value==='string'&&value)style.setProperty(paletteVars[key],value);else if(typeof style.removeProperty==='function')style.removeProperty(paletteVars[key])}}}` +
    `var scada=window.scada=window.scada||{};` +
    `Object.defineProperty(scada,'buildConfig',{value:Object.freeze(${safeScriptJson(exposedBuildConfig)}),writable:false,configurable:false,enumerable:true});` +
    // 初始快照在作者脚本求值前同步挂到 localStorage/sessionStorage；Storage 对象本身
    // 始终是沙箱私有 facade，父窗口原生对象、Cookie 与鉴权令牌都不跨边界。
    `var storageData={local:Object.assign(Object.create(null),${safeScriptJson(exposedStorageSnapshot.local)}),session:Object.assign(Object.create(null),${safeScriptJson(exposedStorageSnapshot.session)})};` +
    `var storagePending=new Map(),storageQueue=Promise.resolve(),storageErrorListeners=[],storageRevision={local:0,session:0},storageLastError=null;` +
    `var validateUploadEntries=${validateUploadEntries.toString()};` +
    `var validateExportFile=${validateExportFile.toString()},exportBytes=0,exportCount=0;` +
    `var pending=new Map(),navPending=new Map(),authPending=new Map(),permissionPending=new Map(),downloads=new WeakMap(),routeConfirmHandler=null,sequence=0,prefix=Math.random().toString(36).slice(2);` +
    `function jsonSnapshot(value){var seen=new Set(),nodes=0;function copy(item,depth){` +
    `if(++nodes>10000||depth>16)throw new Error('接口变量结构过大');` +
    `if(item===null||typeof item==='string'||typeof item==='boolean'||typeof item==='number'&&Number.isFinite(item))return item;` +
    `if(!item||typeof item!=='object'||!Array.isArray(item)&&![Object.prototype,null].includes(Object.getPrototypeOf(item)))throw new Error('接口变量必须是JSON');` +
    `if(seen.has(item))throw new Error('接口变量不能循环引用');seen.add(item);` +
    `if(Array.isArray(item)&&item.length>10000)throw new Error('接口变量结构过大');` +
    `var result=Array.isArray(item)?Array.from(item,function(entry){return entry===undefined?null:copy(entry,depth+1)}):Object.fromEntries(Object.entries(item).filter(function(entry){if(['__proto__','prototype','constructor'].includes(entry[0]))throw new Error('接口变量包含保留字段');return entry[1]!==undefined}).map(function(entry){return [entry[0],copy(entry[1],depth+1)]}));` +
    `seen.delete(item);return result}return copy(value,0)}` +
    `function cancel(id){try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'api-cancel',requestId:id},'*')}catch(e){}}` +
    `function cancelNav(id){try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'source-route-cancel',requestId:id},'*')}catch(e){}}` +
    `function cancelAuth(id){try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'host-auth-cancel',requestId:id},'*')}catch(e){}}` +
    `function cancelStorage(id){try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'storage-cancel',requestId:id},'*')}catch(e){}}` +
    `function storageArea(value){if(value!=='local'&&value!=='session')throw new Error('HTML 图元存储区域无效');return value}` +
    `function storageKey(value){value=String(value);if(!value||value.length>512||value.indexOf('\\u0000')>=0)throw new Error('HTML 图元存储键必须为 1 至 512 字符且不能包含 NUL');return value}` +
    `function storageValue(value){value=String(value);if(new TextEncoder().encode(value).byteLength>1048576)throw new Error('HTML 图元存储值不得超过 1 MiB');return value}` +
    `function reportStorageError(error){storageLastError=error instanceof Error?error:new Error(String(error));for(var i=0;i<storageErrorListeners.length;i++){try{storageErrorListeners[i](storageLastError)}catch(e){}}}` +
    `function attachStorageError(task){task.catch(reportStorageError);return task}` +
    `function storageRequest(method,input){return new Promise(function(resolve,reject){` +
    `if(storagePending.size>=16){reject(new Error('图元存储请求过多'));return}` +
    `var id=prefix+'_storage_'+(++sequence),timer=setTimeout(function(){storagePending.delete(id);cancelStorage(id);reject(new Error('图元存储请求超时'))},5000);` +
    `storagePending.set(id,{resolve:resolve,reject:reject,timer:timer});` +
    `var message={channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'storage-request',requestId:id,method:method,area:input.area};` +
    `if(Object.prototype.hasOwnProperty.call(input,'key'))message.key=input.key;` +
    `if(Object.prototype.hasOwnProperty.call(input,'value'))message.value=input.value;` +
    `try{parent.postMessage(message,'*')}catch(error){clearTimeout(timer);storagePending.delete(id);reject(error)}` +
    `})}` +
    `function queueStorage(method,input){var task=storageQueue.then(function(){return storageRequest(method,input)});storageQueue=task.catch(function(){});return task}` +
    `function setStorage(area,key,value){area=storageArea(area);key=storageKey(key);value=storageValue(value);var values=storageData[area],had=Object.prototype.hasOwnProperty.call(values,key),previous=values[key],revision=++storageRevision[area];values[key]=value;return attachStorageError(queueStorage('set',{area:area,key:key,value:value}).catch(function(error){if(storageRevision[area]===revision){if(had)values[key]=previous;else delete values[key]}throw error}))}` +
    `function removeStorage(area,key){area=storageArea(area);key=storageKey(key);var values=storageData[area],had=Object.prototype.hasOwnProperty.call(values,key),previous=values[key],revision=++storageRevision[area];delete values[key];return attachStorageError(queueStorage('remove',{area:area,key:key}).catch(function(error){if(storageRevision[area]===revision&&had)values[key]=previous;throw error}))}` +
    `function clearStorage(area){area=storageArea(area);var values=storageData[area],previous=Object.assign({},values),revision=++storageRevision[area];for(var key in values)delete values[key];return attachStorageError(queueStorage('clear',{area:area}).catch(function(error){if(storageRevision[area]===revision)storageData[area]=previous;throw error}))}` +
    `function storageFacade(area){var facade={};Object.defineProperties(facade,{length:{get:function(){return Object.keys(storageData[area]).length}},getItem:{value:function(key){key=String(key);return Object.prototype.hasOwnProperty.call(storageData[area],key)?storageData[area][key]:null}},setItem:{value:function(key,value){setStorage(area,key,value)}},removeItem:{value:function(key){removeStorage(area,key)}},clear:{value:function(){clearStorage(area)}},key:{value:function(index){var keys=Object.keys(storageData[area]).sort();return Number.isInteger(index)&&index>=0&&index<keys.length?keys[index]:null}}});return facade}` +
    `function installStorage(name,area){var facade=storageFacade(area);try{Object.defineProperty(window,name,{configurable:true,enumerable:false,get:function(){return facade}})}catch(error){try{window[name]=facade}catch(e){}}}` +
    `installStorage('localStorage','local');installStorage('sessionStorage','session');` +
    `Object.defineProperty(scada,'storage',{writable:false,configurable:false,enumerable:true,value:Object.freeze({` +
    `snapshot:function(){return {local:Object.assign({},storageData.local),session:Object.assign({},storageData.session)}},` +
    `set:function(area,key,value){return setStorage(area,key,value)},remove:function(area,key){return removeStorage(area,key)},clear:function(area){return clearStorage(area)},` +
    `onError:function(fn){if(typeof fn!=='function')throw new Error('存储错误处理器必须是函数');storageErrorListeners.push(fn);return function(){var index=storageErrorListeners.indexOf(fn);if(index>=0)storageErrorListeners.splice(index,1)}},` +
    `lastError:function(){return storageLastError}})});` +
    `scada.navigate=function(method,to){return new Promise(function(resolve,reject){` +
    `if(method!=='push'&&method!=='replace'){reject(new Error('图元导航方法不受支持'));return}` +
    `if(navPending.size>=4){reject(new Error('图元并发导航请求过多'));return}` +
    `var target;try{` +
    `if(typeof to==='string'){target=to.startsWith('?')||to.startsWith('#')?String((scada.latest&&scada.latest.sourceRoute&&scada.latest.sourceRoute.path)||'')+to:to}` +
    `else{target=jsonSnapshot(to);if(!target||typeof target!=='object'||Array.isArray(target))throw new Error('图元导航目标必须是有界对象');` +
    `if(target.name===undefined&&target.path===undefined){var current=scada.latest&&scada.latest.sourceRoute;if(!current||typeof current.path!=='string'||!current.path)throw new Error('图元当前没有可继承的宿主路由');target.path=current.path}` +
    `}if(JSON.stringify(target).length>65536)throw new Error('图元导航目标过大')}catch(error){reject(error);return}` +
    `var id=prefix+'_nav_'+(++sequence),timer=setTimeout(function(){navPending.delete(id);cancelNav(id);reject(new Error('图元导航超时'))},15000);` +
    `navPending.set(id,{resolve:resolve,reject:reject,timer:timer});` +
    `try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'source-navigate',requestId:id,method:method,to:target},'*')}catch(error){clearTimeout(timer);navPending.delete(id);reject(error)}` +
    `})};` +
    `scada.onRouteConfirm=function(fn){if(typeof fn!=='function')throw new Error('路由确认处理器必须是函数');routeConfirmHandler=fn;return function(){if(routeConfirmHandler===fn)routeConfirmHandler=null}};` +
    // 鉴权只开放两个动作；父窗口会再次校验角色和来源，且不会返回令牌或存储对象。
    `scada.hostAuth=function(method,input){return new Promise(function(resolve,reject){` +
    `if(method!=='snapshot'&&method!=='setVisitTenantId'){reject(new Error('宿主鉴权方法不受支持'));return}` +
    `if(authPending.size>=2){reject(new Error('图元并发鉴权请求过多'));return}` +
    `var tenantId=input&&typeof input==='object'?input.tenantId:undefined;` +
    `var id=prefix+'_auth_'+(++sequence),timer=setTimeout(function(){authPending.delete(id);cancelAuth(id);reject(new Error('宿主鉴权请求超时'))},6000);` +
    `authPending.set(id,{resolve:resolve,reject:reject,timer:timer});` +
    `try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'host-auth-request',requestId:id,method:method,tenantId:tenantId},'*')}catch(error){clearTimeout(timer);authPending.delete(id);reject(error)}` +
    `})};` +
    // 权限只问「这些码命中没有」，判定与结论都在宿主：沙箱拿不到角色表，也就无法伪造放行。
    `scada.permitted=function(codes){return new Promise(function(resolve,reject){` +
    `if(!Array.isArray(codes)||!codes.length||codes.length>32){reject(new Error('权限码必须是 1 至 32 项的字符串数组'));return}` +
    `var list=[],seen=Object.create(null);` +
    `for(var i=0;i<codes.length;i++){var code=codes[i];if(typeof code!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(code)){reject(new Error('权限码必须由字母、数字与 ._:- 组成，长度 1 至 128'));return}if(seen[code])continue;seen[code]=1;list.push(code)}` +
    `if(permissionPending.size>=8){reject(new Error('图元并发权限请求过多'));return}` +
    `var id=prefix+'_perm_'+(++sequence),timer=setTimeout(function(){permissionPending.delete(id);reject(new Error('图元权限请求超时'))},5000);` +
    `permissionPending.set(id,{resolve:resolve,reject:reject,timer:timer});` +
    `try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'permission-request',requestId:id,codes:list},'*')}catch(error){clearTimeout(timer);permissionPending.delete(id);reject(error)}` +
    `})};` +
    `scada.invokeApi=function(code,variables){return new Promise(function(resolve,reject){` +
    `if(typeof code!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(code)){reject(new Error('接口资产标识无效'));return}` +
    `if(pending.size>=64){reject(new Error('图元并发请求过多'));return}` +
    `var values=variables===undefined?{}:variables;` +
    `try{if(!values||typeof values!=='object'||Array.isArray(values))throw new Error('接口变量必须是有界 JSON 对象');values=jsonSnapshot(values);if(JSON.stringify(values).length>65536)throw new Error('接口变量必须是有界 JSON 对象')}catch(e){reject(e);return}` +
    `var id=prefix+'_'+(++sequence),timer=setTimeout(function(){pending.delete(id);cancel(id);reject(new Error('图元接口请求超时'))},16000);` +
    `pending.set(id,{resolve:resolve,reject:reject,timer:timer});` +
    `try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'api-request',requestId:id,code:code,variables:values},'*')}catch(e){clearTimeout(timer);pending.delete(id);reject(e)}` +
    `})};` +
    `scada.uploadApi=function(code,form,variables){return new Promise(function(resolve,reject){` +
    `if(typeof code!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(code)){reject(new Error('接口资产标识无效'));return}` +
    `if(pending.size>=64){reject(new Error('图元并发请求过多'));return}` +
    `var values,entries;try{if(!(form instanceof FormData))throw new Error('上传必须使用FormData');values=jsonSnapshot(variables===undefined?{}:variables);if(!values||typeof values!=='object'||Array.isArray(values)||JSON.stringify(values).length>65536)throw new Error('接口变量必须是有界JSON对象');` +
    `entries=validateUploadEntries(Array.from(form.entries(),function(entry){return typeof entry[1]==='string'?{name:entry[0],value:entry[1]}:{name:entry[0],blob:entry[1],fileName:entry[1].name,lastModified:entry[1].lastModified}}))}catch(error){reject(error);return}` +
    `var id=prefix+'_'+(++sequence),timer=setTimeout(function(){pending.delete(id);cancel(id);reject(new Error('上传请求超时'))},16000);` +
    `pending.set(id,{resolve:resolve,reject:reject,timer:timer});` +
    `try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'api-upload',requestId:id,code:code,variables:values,entries:entries},'*')}catch(e){clearTimeout(timer);pending.delete(id);reject(e)}` +
    `})};` +
    `scada.saveFile=function(blob,fileName,mimeType){return new Promise(function(resolve,reject){` +
    `var ticket=blob instanceof Blob?downloads.get(blob):null;if(!ticket){reject(new Error('只能保存当前图元已授权下载的原Blob'));return}` +
    `if(pending.size>=64){reject(new Error('图元并发请求过多'));return}` +
    `var id=prefix+'_'+(++sequence),timer=setTimeout(function(){pending.delete(id);cancel(id);reject(new Error('文件保存超时'))},16000);` +
    `pending.set(id,{resolve:resolve,reject:reject,timer:timer});` +
    `try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'file-save',requestId:id,downloadTicket:ticket,fileName:fileName,mimeType:mimeType},'*')}catch(e){clearTimeout(timer);pending.delete(id);reject(e)}` +
    `})};` +
    `scada.exportFile=function(blob,fileName,mimeType){return new Promise(function(resolve,reject){` +
    `try{validateExportFile(blob,fileName,mimeType);if(pending.size>=64||exportCount>=4||exportBytes+blob.size>32*1024*1024)throw new Error('导出并发超过4份或32 MiB')}catch(error){reject(error);return}` +
    `var released=false;exportBytes+=blob.size;exportCount++;function release(){if(released)return;released=true;exportBytes-=blob.size;exportCount--}` +
    `var id=prefix+'_'+(++sequence),timer=setTimeout(function(){pending.delete(id);release();cancel(id);reject(new Error('文件导出超时'))},16000);` +
    `pending.set(id,{resolve:function(value){release();resolve(value)},reject:function(error){release();reject(error)},timer:timer});` +
    `try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'file-export',requestId:id,blob:blob,fileName:fileName,mimeType:mimeType},'*')}catch(error){clearTimeout(timer);pending.delete(id);release();reject(error)}` +
    `})};` +
    `window.addEventListener('pagehide',function(){pending.forEach(function(item,id){clearTimeout(item.timer);cancel(id);item.reject(new Error('图元已卸载'))});pending.clear();` +
    `storagePending.forEach(function(item,id){clearTimeout(item.timer);cancelStorage(id);item.reject(new Error('图元已卸载'))});storagePending.clear();` +
    `navPending.forEach(function(item,id){clearTimeout(item.timer);cancelNav(id);item.reject(new Error('图元已卸载'))});navPending.clear();` +
    `authPending.forEach(function(item,id){clearTimeout(item.timer);cancelAuth(id);item.reject(new Error('图元已卸载'))});authPending.clear()});` +
    `scada.latest=null;` +
    `scada.onMessage=function(fn){if(typeof fn==='function')listeners.push(fn)};` +
    `scada.emit=function(type,detail){` +
    `try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'event',type:String(type),detail:detail==null?null:detail},'*')}catch(e){}` +
    `};` +
    `scada.emitComponent=function(event,args){` +
    `if(typeof event!=='string'||!event.length||event.length>128||!Array.isArray(args))throw new Error('组件事件格式无效');` +
    `var detail=jsonSnapshot({source:'component',event:event,args:args});if(JSON.stringify(detail).length>65536)throw new Error('组件事件数据过大');` +
    `scada.emit('CHANGE',detail);` +
    `};` +
    // 数据请求与事件是两条通道：事件走 `CANVAS_EVENT_TYPES` 的动作绑定，请求交给宿主业务层
    // （表单提交要落库，不是一次画布动作）。作者只写这一句，宿主侧自行决定能不能处理。
    `scada.emitRequest=function(kind,params){` +
    `if(typeof kind!=='string'||!kind.length||kind.length>40)throw new Error('数据请求类型无效');` +
    `var data=jsonSnapshot(params==null?{}:params);if(JSON.stringify(data).length>65536)throw new Error('数据请求参数过大');` +
    `try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'request',requestKind:kind,params:data},'*')}catch(e){}` +
    `};` +
    `scada.ready=function(){` +
    `try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'ready'},'*')}catch(e){}` +
    `};` +
    // 内容随参数伸缩的图元（如顶部菜单按菜单项数算宽度）自报尺寸：宿主写回节点宽高，
    // 画布上的 iframe 盒子与命中区才能跟着一起变。数值只收正整数像素外的有限值。
    `scada.setSize=function(width,height){` +
    `width=Number(width);height=Number(height);` +
    `if(!(width>0)||!(height>0)||!Number.isFinite(width)||!Number.isFinite(height))return;` +
    `try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'resize',width:width,height:height},'*')}catch(e){}` +
    `};` +
    // 指针兜底：iframe 是独立浏览上下文，Leafer 在画布上收不到这里面的点击。
    //
    // 挂在**冒泡**阶段的 window 上，而不是捕获阶段：这样作者在元素上
    // `stopPropagation()` 就彻底关掉了画布事件（事件到不了 window），
    // `preventDefault()` 也会被 respect。捕获阶段做这件事时 `defaultPrevented`
    // 恒为 false（此时目标处理器还没跑），作者的按钮点一下会重复触发画布绑定。
    `function report(type,x,y){` +
    `var rect=document.documentElement.getBoundingClientRect();` +
    `try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'pointer',type:type,` +
    `local:{x:x-rect.left,y:y-rect.top}},'*')}catch(err){}` +
    `}` +
    `var ptrMap={pointerdown:'POINTER_DOWN',pointerup:'POINTER_UP',dblclick:'DOUBLE_CLICK',click:'CLICK'};` +
    `function onPtr(e){` +
    `if(e.defaultPrevented||!e.isTrusted)return;` +
    `var type=ptrMap[e.type];if(type)report(type,e.clientX,e.clientY);` +
    `}` +
    `for(var k in ptrMap)window.addEventListener(k,onPtr,{passive:true});` +
    // enter/leave 不冒泡，挂在 documentElement 上：只在进出整块区域时触发一次，
    // 不随子元素之间移动反复报警（那正是 pointerover/out 的问题）。
    `function onEdge(e){` +
    `if(e.defaultPrevented||!e.isTrusted)return;` +
    `report(e.type==='mouseenter'?'ENTER':'LEAVE',e.clientX,e.clientY);` +
    `}` +
    `document.documentElement.addEventListener('mouseenter',onEdge,{passive:true});` +
    `document.documentElement.addEventListener('mouseleave',onEdge,{passive:true});` +
    `window.addEventListener('message',function(event){` +
    `var data=event.data;` +
    `if(event.source!==parent||!data||data.channel!==${JSON.stringify(HTML_LIVE_MESSAGE)})return;` +
    `if(data.kind==='source-route-confirm-request'){` +
    `var confirmId=data.requestId;if(typeof confirmId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(confirmId))return;` +
    `function replyConfirm(confirmed,error){try{parent.postMessage({channel:${JSON.stringify(HTML_LIVE_REPLY)},kind:'source-route-confirm-result',requestId:confirmId,confirmed:confirmed===true,error:error?String(error).slice(0,4096):undefined},'*')}catch(e){}}` +
    `var route;try{route=jsonSnapshot(data.sourceRoute);if(!route||typeof route!=='object'||Array.isArray(route))throw new Error('宿主路由确认快照无效');if(JSON.stringify(route).length>65536)throw new Error('宿主路由确认快照过大')}catch(error){replyConfirm(false,error.message);return}` +
    `var handler=routeConfirmHandler;if(!handler){replyConfirm(true);return}` +
    `Promise.resolve().then(function(){return handler(route)}).then(function(confirmed){if(typeof confirmed!=='boolean')throw new Error('路由确认处理器必须返回布尔值');replyConfirm(confirmed)}).catch(function(error){replyConfirm(false,error&&error.message?error.message:'路由确认失败')});return}` +
    `if(data.kind==='source-route-result'){var nav=navPending.get(data.requestId);if(!nav)return;navPending.delete(data.requestId);clearTimeout(nav.timer);if(data.accepted)nav.resolve(data.route);else nav.reject(new Error(String(data.error||'宿主拒绝导航')));return}` +
    `if(data.kind==='host-auth-result'){var auth=authPending.get(data.requestId);if(!auth)return;authPending.delete(data.requestId);clearTimeout(auth.timer);if(data.ok)auth.resolve(data.value);else auth.reject(new Error(String(data.error||'宿主鉴权请求失败')));return}` +
    `if(data.kind==='storage-result'){var store=storagePending.get(data.requestId);if(!store)return;storagePending.delete(data.requestId);clearTimeout(store.timer);if(data.ok)store.resolve(data.value);else store.reject(new Error(String(data.error||'宿主存储请求失败')));return}` +
    `if(data.kind==='permission-result'){var perm=permissionPending.get(data.requestId);if(!perm)return;permissionPending.delete(data.requestId);clearTimeout(perm.timer);if(data.error)perm.reject(new Error(String(data.error)));else perm.resolve(data.allowed===true);return}` +
    `if(data.kind==='api-result'){var item=pending.get(data.requestId);if(!item)return;pending.delete(data.requestId);clearTimeout(item.timer);if(data.ok){if(data.value instanceof Blob&&typeof data.downloadTicket==='string')downloads.set(data.value,data.downloadTicket);item.resolve(data.value)}else item.reject(new Error(String(data.error||'接口调用失败')));return}` +
    `if(data.kind==='source-config'||data.kind==='source-ack')return;` +
    `scada.latest=data.payload==null?null:data.payload;` +
    `if(scada.latest)applyPalette(scada.latest.palette);` +
    `for(var i=0;i<listeners.length;i++){try{listeners[i](scada.latest)}catch(e){}}` +
    `});` +
    `})();` + sourceDrawableScript(HTML_LIVE_MESSAGE, HTML_LIVE_REPLY)
  )
}
