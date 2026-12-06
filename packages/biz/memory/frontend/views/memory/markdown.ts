/**
 * 记录正文的极简 Markdown 渲染（页面专用，不引第三方依赖）。
 *
 * 为什么前端还要一份：后端 `store/share.ts` 的渲染器服务匿名分享页，住在
 * `backend/`，页面按分层门禁不能 import 它。两份的**语法集**刻意一致 ——
 * 标题、段落、列表、引用、围栏代码、分隔线、行内代码/链接/粗斜体；
 * 两边都先转义再套标签，原始 HTML 一律当文字。
 *
 * 安全边界（与分享页同一条）：输出一律先 HTML 转义；链接只放行
 * http/https/mailto；图片语法不支持（页面上的图片走加密附件按钮）。
 */

const SECRET_REFERENCE = /\[\[secret:[a-f0-9]{32}\]\]/gi
const WIKI_LINK = /\[\[([^[\]\n]{1,160})\]\]/g

/** 公开正文：秘密引用 →「［保密字段］」，`[[wiki]]` → 纯文本。 */
export function publicText(text: string): string {
  return text
    .replace(SECRET_REFERENCE, '［保密字段］')
    .replace(WIKI_LINK, (_match, name: string) => name.split('|')[0]?.trim() ?? '')
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function safeHref(value: string): string | null {
  const href = value.trim()
  const lower = href.toLowerCase()
  if (lower.startsWith('https://') || lower.startsWith('http://') || lower.startsWith('mailto:')) return href
  return null
}

/** 行内：先抽代码 → 转义 → 链接 → 粗体/斜体 → 还原代码。 */
function inline(text: string): string {
  const codes: string[] = []
  let working = text.replace(/`([^`\n]+)`/g, (_match, code: string) => {
    codes.push(`<code>${escapeHtml(code)}</code>`)
    return `\u0000${codes.length - 1}\u0000`
  })
  working = escapeHtml(working)
  working = working.replace(/\[([^\]\n]{1,200})\]\(([^)\s]{1,2048})\)/g, (match, label: string, href: string) => {
    const target = safeHref(href.replaceAll('&amp;', '&'))
    if (target === null) return label
    return `<a href="${escapeHtml(target)}" rel="noopener noreferrer nofollow" target="_blank">${label}</a>`
  })
  working = working.replace(/\*\*([^*\n]{1,400})\*\*/g, '<strong>$1</strong>')
  working = working.replace(/(^|[^*])\*([^*\n]{1,400})\*(?!\*)/g, '$1<em>$2</em>')
  working = working.replace(/\u0000(\d+)\u0000/g, (match, index: string) => codes[Number(index)] ?? match)
  return working
}

/** 渲染 Markdown → HTML；调用方用 `v-html` 插入，因此这里必须已经转义全部输入。 */
export function renderMarkdown(source: string): string {
  const lines = source.replaceAll('\r\n', '\n').split('\n')
  const out: string[] = []
  let paragraph: string[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  let quote: string[] | null = null
  let code: string[] | null = null

  const flushParagraph = (): void => {
    if (paragraph.length === 0) return
    out.push(`<p>${paragraph.map(inline).join('<br>')}</p>`)
    paragraph = []
  }
  const flushList = (): void => {
    if (list === null) return
    const tag = list.ordered ? 'ol' : 'ul'
    out.push(`<${tag}>${list.items.map((item) => `<li>${inline(item)}</li>`).join('')}</${tag}>`)
    list = null
  }
  const flushQuote = (): void => {
    if (quote === null) return
    out.push(`<blockquote>${quote.map(inline).join('<br>')}</blockquote>`)
    quote = null
  }
  const flushAll = (): void => {
    flushParagraph()
    flushList()
    flushQuote()
  }

  for (const raw of lines) {
    const line = raw.replace(/\s+$/u, '')
    if (code !== null) {
      if (line.trimStart().startsWith('```')) {
        out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`)
        code = null
      } else {
        code.push(raw)
      }
      continue
    }
    if (line.trimStart().startsWith('```')) {
      flushAll()
      code = []
      continue
    }
    if (line.trim() === '') {
      flushAll()
      continue
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line)
    if (heading !== null) {
      flushAll()
      const level = heading[1]?.length ?? 1
      out.push(`<h${level}>${inline(heading[2] ?? '')}</h${level}>`)
      continue
    }
    if (/^([-*_])(\s*\1){2,}$/.test(line.trim())) {
      flushAll()
      out.push('<hr>')
      continue
    }
    const unordered = /^\s*[-*+]\s+(.+)$/.exec(line)
    if (unordered !== null) {
      flushParagraph()
      flushQuote()
      if (list === null || list.ordered) {
        flushList()
        list = { ordered: false, items: [] }
      }
      list.items.push(unordered[1] ?? '')
      continue
    }
    const ordered = /^\s*\d+[.)]\s+(.+)$/.exec(line)
    if (ordered !== null) {
      flushParagraph()
      flushQuote()
      if (list === null || !list.ordered) {
        flushList()
        list = { ordered: true, items: [] }
      }
      list.items.push(ordered[1] ?? '')
      continue
    }
    const quoted = /^\s*>\s?(.*)$/.exec(line)
    if (quoted !== null) {
      flushParagraph()
      flushList()
      quote ??= []
      quote.push(quoted[1] ?? '')
      continue
    }
    flushList()
    flushQuote()
    paragraph.push(line)
  }
  if (code !== null) out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`)
  flushAll()
  return out.join('\n')
}
