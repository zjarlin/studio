// SFC 解析：把 `.vue` 的每个 `<script>` 块取出来，并且带「块起始行号」，
// 这样报错行号能落回原文件，而不是落到被切出来的片段里。
//
// 为什么不用 `@vue/compiler-sfc`：门禁要在应用仓库里裸 `node` 跑，不能要求宿主先装
// 一个编译期依赖。属性里可能出现 `>`（泛型）和引号，所以属性段按「跳过字符串」扫，
// 不能用 `<script[^>]*>` 这种朴素正则。
import { createRequire } from 'node:module'
import { join } from 'node:path'

const SUFFIX = '>'

/** 从 `<script` 之后扫到属性段结束的 `>`，能跨过 `"…"` / `'…'` 里的 `>`。 */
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
    if (ch === SUFFIX) return i
  }
  return -1
}

/**
 * @param {string} text SFC 原文
 * @returns {{ attrs: string, code: string, line: number, closeLine: number, index: number }[]}
 *   `line` 是块内第一行在原文中的行号（1 起），`closeLine` 是 `</script>` 所在行。
 */
export function readScriptBlocks(text) {
  const blocks = []
  const opener = /<script\b/gi
  let m
  while ((m = opener.exec(text))) {
    const tagEnd = scanTagEnd(text, m.index + m[0].length)
    if (tagEnd < 0) break
    const attrs = text.slice(m.index + m[0].length, tagEnd)
    // 自闭合 `<script ... />` 没有块体，跳过。
    if (/\/\s*$/.test(attrs)) {
      opener.lastIndex = tagEnd + 1
      continue
    }
    const codeStart = tagEnd + 1
    const close = /<\/script\s*>/gi
    close.lastIndex = codeStart
    const closeMatch = close.exec(text)
    if (!closeMatch) break
    const code = text.slice(codeStart, closeMatch.index)
    blocks.push({
      attrs,
      code,
      // 块体紧跟在标签那一行的 `>` 之后，所以第一行文本与标签同一行。
      line: text.slice(0, codeStart).split('\n').length,
      closeLine: text.slice(0, closeMatch.index).split('\n').length,
      index: m.index
    })
    opener.lastIndex = closeMatch.index + closeMatch[0].length
  }
  return blocks
}

/** `<script setup lang="ts">` 这类属性段里声明的语言；没有 `lang` 时视作 JS。 */
export function scriptLang(attrs) {
  const hit = /\blang\s*=\s*["']?([\w-]+)/i.exec(attrs)
  return (hit?.[1] ?? 'js').toLowerCase()
}

/** 只要需要类型检查的块：ts / tsx。`lang="js"` 的块不参与类型落点判定。 */
export function isTypeScriptBlock(attrs) {
  const lang = scriptLang(attrs)
  return lang === 'ts' || lang === 'tsx' || lang === 'mts'
}

/** 从宿主仓库解析 TypeScript：门禁与 `vue-tsc` 用同一份编译器，避免两套语法判定。 */
export function loadTypeScript(appRoot) {
  const require = createRequire(join(appRoot, 'ui', 'package.json'))
  try {
    return require('typescript')
  } catch {
    // studio 自己也可能装了一份（`pnpm install` 之后）；兜底到 studio。
    const studioRequire = createRequire(join(appRoot, 'studio', 'package.json'))
    return studioRequire('typescript')
  }
}
