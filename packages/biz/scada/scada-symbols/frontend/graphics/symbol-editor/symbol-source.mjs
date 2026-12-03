// 只认根级源码形状；HTML 内嵌 SVG / template 不应切换编译器。
export function normalizeSymbolSource(source) {
  const text = String(source ?? '').replace(/^\uFEFF/, '')
  const fenced = /^```(?:html|svg|xml|vue)?\s*\n([\s\S]*?)\n?```\s*$/i.exec(text.trim())
  return fenced ? fenced[1] : text
}

// 只查看 svg 根的边界，完整 XML 语法仍交给 SVG 编译器报错。
function isSvgRoot(source) {
  if (!/^<svg\b/i.test(source)) return false
  const text = source.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, '')
  const tags = /<\/?svg\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi
  let depth = 0
  for (const match of text.matchAll(tags)) {
    const tag = match[0]
    if (/^<\//.test(tag)) depth--
    else if (!/\/\s*>$/.test(tag)) depth++
    if (depth === 0) return !text.slice(match.index + tag.length).trim()
  }
  // 输入尚未闭合时仍保留 SVG 模式，让编译器给出行列提示。
  return true
}

/**
 * 图元模板的标签白名单：与 canvas-kernel `symbol-template.mjs` 的 TAGS 同源。
 * 不在表里的标签（div / span / b …）说明这是 HTML 或 Vue，不是模板方言。
 */
const TEMPLATE_TAGS = /^(?:template|g|rect|circle|ellipse|line|path|polygon|polyline|text|image)$/i

/**
 * 这段源码是不是「图元模板方言」（Vue 模板里只画基础图形的那一层）。
 *
 * 判据不是「标签都在白名单里」——`<path d="M0 0"/>` 同时也是合法 SVG 片段，
 * 两种解释都能成立。模板方言真正的标志是**只有模板认、SVG 不认**的写法：
 * `v-if` / `v-for`、`{{ }}` 插值、`:attr="表达式"`，以及调色板 token（`fill="body"`）。
 * 标准 SVG 写的是十六进制色值，不会撞上这些。
 */
function isTemplateDialect(text) {
  if (/<script\b|<style\b/i.test(text)) return false
  // SFC 的块级 `src="…"`（`<template src="./view.html">`）只在 Vue 里成立：
  // 图元模板的外壳不吃任何属性。少了这条，一个孤零零的 `<template src=…>`
  // 会因「唯一标签在白名单里、整段被 template 包住」被判成模板，于是
  // 「单文件图元没有第二个文件」这条应当由 Vue 编译器给出的报错被悄悄吞掉。
  if (/<(?:template|script|style)\b[^>]*\ssrc\s*=/i.test(text)) return false
  const tags = [...text.matchAll(/<\/?\s*([A-Za-z][\w-]*)/g)].map((match) => match[1])
  if (!tags.length || !tags.every((tag) => TEMPLATE_TAGS.test(tag))) return false
  // 整段包在 <template> 里且只用了基础图形：这是模板图元的 SFC 风格外壳，
  // Vue 那边同样写法只会渲染出未知元素（<rect> 在 HTML 里没有语义），所以归模板。
  if (/^<template\b/i.test(text) && /<\/template\s*>\s*$/i.test(text)) return true
  // 单纯一项「标签全在图形白名单里」不足以判模板：`<template><div/></template>`
  // 的 div 不在白名单，已经先被排除了，这里只剩模板专有写法的判据。
  return (
    /\sv-(?:if|else-if|else|for)[\s=>]/.test(text) ||
    /\{\{/.test(text) ||
    /\s:[\w-]+\s*=/.test(text) ||
    /\s(?:fill|stroke)\s*=\s*["'](?:none|body|outline|muted|accent|accentDim|warm)["']/.test(text)
  )
}

export function detectSymbolSource(source) {
  const text = normalizeSymbolSource(source)
    .trim()
    .replace(/^(?:\s|<!--[\s\S]*?-->|<\?xml[\s\S]*?\?>)*/i, '')
  if (isSvgRoot(text)) return 'svg'
  // 顺序要紧：模板方言只认「模板专有写法」（调色板 token / v-if / {{ }}），
  // 而 `<rect fill="body"/>` 也算「以图形标签开头」的 SVG 片段。先问模板，
  // 否则同一段源码会被判成 SVG 并走标准 SVG 解析器（例如 `:width` 直接被丢掉）。
  if (isTemplateDialect(text)) return 'template'
  if (/^<(?:path|g|rect|circle|ellipse|line|polygon|polyline)\b/i.test(text)) return 'svg'
  if (/^<template\b/i.test(text) || /^<script\b[^>]*\bsetup(?:\s|=|>)/i.test(text)) return 'vue'
  // Vue SFC 可以先写 script/style；先去掉这些原始文本块再看第一个根元素。
  const rest = text.replace(
    /^(?:\s|<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>)*/i,
    ''
  )
  return /^<template\b/i.test(rest) ? 'vue' : 'html'
}
