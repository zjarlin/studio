// `.vue` 的 `<script>` 块切分。
//
// 为什么不引 `@vue/compiler-sfc`：门禁要在应用仓库根裸 `node` 跑，不能要求宿主先装一个
// 编译期依赖，也不能因为 SFC 编译器升级改口径。属性段可能含 `>`（泛型）与引号，所以
// 按「跳过字符串里的一切」扫到真正的 `>`，不能用 `<script[^>]*>` 这种朴素正则。
import { createRequire } from 'node:module'
import { join } from 'node:path'

/** 从 `from` 起扫到属性段结束的 `>`；跳过 `"…"` / `'…'` 内部。找不到返回 -1。 */
function scanTagEnd(text, from) {
  let quote = ''
  for (let i = from; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '>') return i
  }
  return -1
}

/**
 * @param {string} text SFC 原文
 * @returns {{ attrs: string, code: string, line: number, closeLine: number }[]}
 *   `line` = 块内第一行在原文里的行号（1 起），`closeLine` = `</script>` 所在行。
 */
export function readScriptBlocks(text) {
  const blocks = []
  const opener = /<script\b/gi
  let match
  while ((match = opener.exec(text))) {
    const tagEnd = scanTagEnd(text, match.index + match[0].length)
    if (tagEnd < 0) break
    const attrs = text.slice(match.index + match[0].length, tagEnd)
    if (/\/\s*$/.test(attrs)) {
      // `<script ... />`：自闭合，没有块体。
      opener.lastIndex = tagEnd + 1
      continue
    }
    const codeStart = tagEnd + 1
    const close = /<\/script\s*>/gi
    close.lastIndex = codeStart
    const closeMatch = close.exec(text)
    if (!closeMatch) break
    blocks.push({
      attrs,
      code: text.slice(codeStart, closeMatch.index),
      line: text.slice(0, codeStart).split('\n').length,
      closeLine: text.slice(0, closeMatch.index).split('\n').length
    })
    opener.lastIndex = closeMatch.index + closeMatch[0].length
  }
  return blocks
}

/** `<script setup lang="ts">` 声明的语言；没有 `lang` 视作 js。 */
export function scriptLang(attrs) {
  const hit = /\blang\s*=\s*["']?([\w-]+)/i.exec(attrs)
  return (hit?.[1] ?? 'js').toLowerCase()
}

/** 需要类型判定的块：只认 ts / tsx（`lang="js"` 里写不出 TS 类型声明）。 */
export function isTypeScriptBlock(attrs) {
  const lang = scriptLang(attrs)
  return lang === 'ts' || lang === 'tsx' || lang === 'mts'
}

/** `<script setup>` 与普通 `<script>` 都要看：两个块都可能承载模块级声明。 */
export function readTypeScriptBlocks(text) {
  return readScriptBlocks(text).filter((block) => isTypeScriptBlock(block.attrs))
}

/**
 * 复用宿主 `ui/node_modules` 里的 TypeScript：门禁与 `vue-tsc` 必须用同一份编译器，
 * 否则两处对语法的判定会分叉（例如 decorator / `satisfies`）。
 */
export function loadTypeScript(appRoot) {
  const fromHost = createRequire(join(appRoot, 'ui', 'package.json'))
  try {
    return fromHost('typescript')
  } catch {
    const fromStudio = createRequire(join(appRoot, 'studio', 'package.json'))
    return fromStudio('typescript')
  }
}
