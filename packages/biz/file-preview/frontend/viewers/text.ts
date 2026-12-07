// 文本与代码：纯文本保底，小于 2 MiB 时做语法高亮。
import { languageOf, loadHighlight } from './highlight.ts'
import type { Viewer } from './contract.ts'

/** 超过这个大小只显示纯文本：高亮对每个 token 建 DOM 节点，10 MB 文本会把页面卡死。 */
const HIGHLIGHT_LIMIT = 2 * 1024 * 1024

function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // 非 UTF-8（常见于 GBK/ANSI）时用宽松解码，保证不丢内容（与旧插件同一取舍）。
    return new TextDecoder('utf-8').decode(bytes)
  }
}

const viewer: Viewer = async (container, file, helpers) => {
  const source = decode(file.bytes)
  const lines = source === '' ? 0 : source.split('\n').length
  helpers.report(`${lines} 行 · ${source.length} 字符`)

  const pre = document.createElement('pre')
  pre.className = 'preview-text'
  pre.style.cssText =
    'margin:0;padding:16px;overflow:auto;font-size:13px;line-height:1.6;height:100%;box-sizing:border-box'
  const code = document.createElement('code')
  code.textContent = source
  pre.append(code)
  container.replaceChildren(pre)

  if (file.bytes.byteLength > HIGHLIGHT_LIMIT || source.length === 0) return undefined
  const language = languageOf(file.name, file.extension)
  if (language === null) return undefined
  try {
    const hljs = await loadHighlight()
    if (!hljs.getLanguage(language)) return undefined
    // 渲染器可能已被换掉（用户点了另一个文件），此时 `code` 已不在文档里。
    if (!code.isConnected) return undefined
    code.innerHTML = hljs.highlight(source, { language, ignoreIllegals: true }).value
    code.className = 'hljs'
  } catch (error) {
    console.warn('[file-preview] 语法高亮失败，保留纯文本', error)
  }
  return undefined
}

export default viewer
