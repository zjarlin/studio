// `.vue` 的 `<script>` 块切分。
//
// 为什么不引 `@vue/compiler-sfc`：门禁要在应用仓库根裸 `node` 跑，不能要求宿主先装一个
// 编译期依赖，也不能因为 SFC 编译器升级改口径。属性段可能含 `>`（泛型）与引号，所以
// 按「跳过字符串里的一切」扫到真正的 `>`，不能用 `<script[^>]*>` 这种朴素正则。
import { requireFrom } from '../lib/packages.mjs'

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
 * 复用宿主的 TypeScript 编译器：门禁与 `vue-tsc` 必须用同一份编译器，否则两处对语法
 * 的判定会分叉（例如 decorator / `satisfies`）。
 *
 * 解析上下文交给 `requireFrom`，因为本仓有**两种检出形态**：
 *   - 宿主仓库（studio 是 submodule）：`ui/package.json` 是 peer 真源；
 *   - studio 单独检出（`zjarlin/studio` 仓库）：根本没有 `ui/`，`package.json` 才是真源。
 * 写死 `ui/package.json` 的后果不是报错而是 `MODULE_NOT_FOUND: typescript` ——
 * 看起来像依赖没装，实际是路径形态不对（裸 `node` 跑门禁时尤其明显）。
 *
 * 注意这里要的是 **TS 6 的 JS 编译器 API**：`@typescript/native`（TS 7）只提供 `tsc`
 * 二进制，`require('typescript')` 只返回 `{ version }`。见根 `AGENTS.md` 的双 TS 说明。
 */
export function loadTypeScript(appRoot) {
  try {
    return requireFrom(appRoot)('typescript')
  } catch (error) {
    throw new Error(
      `无法从 ${appRoot} 解析 TypeScript 编译器 API（需要 TS 6 的 typescript 包，不能是只提供 tsc 的 @typescript/native）：` +
        `${error instanceof Error ? error.message : String(error)}`
    )
  }
}
