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

export function detectSymbolSource(source) {
  const text = normalizeSymbolSource(source)
    .trim()
    .replace(/^(?:\s|<!--[\s\S]*?-->|<\?xml[\s\S]*?\?>)*/i, '')
  if (isSvgRoot(text) || /^<(?:path|g|rect|circle|ellipse|line|polygon|polyline)\b/i.test(text))
    return 'svg'
  if (/^<template\b/i.test(text) || /^<script\b[^>]*\bsetup(?:\s|=|>)/i.test(text)) return 'vue'
  // Vue SFC 可以先写 script/style；先去掉这些原始文本块再看第一个根元素。
  const rest = text.replace(
    /^(?:\s|<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>)*/i,
    ''
  )
  return /^<template\b/i.test(rest) ? 'vue' : 'html'
}
