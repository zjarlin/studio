// Markdown → 块结构的**纯函数**解析器。
//
// 为什么自己写：本仓只有 `system-agent` 的驱动把 `markdown-it` 当 peer，且没有类型声明；
// 给一个只读文档页新增依赖会动 `bun.lock`，而 TeamCity 用 `--frozen-lockfile` 安装。
// 这里的输入面很窄（组件 README）、输出是**结构化块**而不是 HTML 字符串 ——
// 渲染侧按 block / span 逐个 v-for，天然不需要 `v-html`，也就不存在注入面。
//
// 支持的语法就是本目录 README 实际用到的那几种：
//   ATX 标题（`#`~`######`）、段落、无序 / 有序列表、表格（含对齐）、围栏代码块、
//   引用块、水平线、独立成行的图片；行内：代码、加粗、斜体、链接、图片、反斜杠转义。
// 不支持：HTML 块、嵌套列表、脚注、任务列表。README 里出现它们时会被当成普通段落 ——
// 宁可显示得朴素，也不做「看起来支持、实际渲染错」的半个解析器。

const BLOCK_START = /^(?:#{1,6}\s|```|~~~|>|\s*[-*_]\s*[-*_]\s*[-*_]|\s*[-*+]\s|\s*\d+[.)]\s|\|)/

/** 拆行：统一换行，避免 CRLF 让围栏与表格判定失效。 */
function linesOf(source) {
  return String(source ?? '').replace(/\r\n?/g, '\n').split('\n')
}

/** `| a | b |` → ['a', 'b']：忽略行内代码里的竖线与转义竖线。 */
export function splitTableRow(line) {
  const text = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  const cells = []
  let buf = ''
  let ticks = 0
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index]
    if (ch === '\\' && text[index + 1] === '|') {
      buf += '|'
      index += 1
      continue
    }
    if (ch === '`') {
      let run = 0
      while (text[index + run] === '`') run += 1
      ticks = ticks === 0 ? run : ticks === run ? 0 : ticks
      buf += text.slice(index, index + run)
      index += run - 1
      continue
    }
    if (ch === '|' && ticks === 0) {
      cells.push(buf.trim())
      buf = ''
      continue
    }
    buf += ch
  }
  cells.push(buf.trim())
  return cells
}

const TABLE_SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/

/** 对齐方式只影响渲染 class；解析阶段先给出来，渲染侧不用再猜。 */
function alignmentsOf(cells) {
  return cells.map((cell) => {
    const text = cell.trim()
    const left = text.startsWith(':')
    const right = text.endsWith(':')
    if (left && right) return 'center'
    if (right) return 'right'
    return 'left'
  })
}

function isTableStart(lines, index) {
  return lines[index].includes('|') && index + 1 < lines.length && TABLE_SEPARATOR.test(lines[index + 1])
}

function isRule(line) {
  return (
    /^\s{0,3}(?:-\s*){3,}$/.test(line) ||
    /^\s{0,3}(?:\*\s*){3,}$/.test(line) ||
    /^\s{0,3}(?:_\s*){3,}$/.test(line)
  )
}

/** 独立成行的图片：`![alt](./docs/x.png)`，可带 `"title"`。 */
const IMAGE_LINE = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)\s*$/

function collectFence(lines, start) {
  const marker = lines[start].trim().slice(0, 3)
  const lang = lines[start].trim().slice(3).trim()
  const body = []
  let index = start + 1
  while (index < lines.length && !lines[index].trim().startsWith(marker)) {
    body.push(lines[index])
    index += 1
  }
  return { block: { kind: 'code', lang, code: body.join('\n') }, next: index + 1 }
}

function collectQuote(lines, start) {
  const body = []
  let index = start
  while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
    body.push(lines[index].replace(/^\s*>\s?/, ''))
    index += 1
  }
  return { block: { kind: 'quote', blocks: parseMarkdown(body.join('\n')).blocks }, next: index }
}

function collectTable(lines, start) {
  const head = splitTableRow(lines[start])
  const align = alignmentsOf(splitTableRow(lines[start + 1]))
  const rows = []
  let index = start + 2
  while (index < lines.length && lines[index].trim() !== '' && lines[index].includes('|')) {
    rows.push(splitTableRow(lines[index]))
    index += 1
  }
  return { block: { kind: 'table', head, align, rows }, next: index }
}

function collectList(lines, start) {
  const first = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[start])
  // 调用方已按同一个正则判过起始行；这里再收窄一次，是为了让 `.mjs` 的读者与类型检查
  // 都不必相信「上游一定匹配上了」这个隐含前提（返回空列表而不是抛 TypeError）。
  if (!first) return { block: { kind: 'list', ordered: false, items: [] }, next: start }
  const ordered = /\d/.test(first[2])
  const items = []
  let index = start
  while (index < lines.length) {
    const match = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[index])
    if (!match) break
    items.push({ spans: parseInline(match[3]), text: match[3] })
    index += 1
  }
  return { block: { kind: 'list', ordered, items }, next: index }
}

function collectParagraph(lines, start) {
  const body = []
  let index = start
  while (index < lines.length) {
    const line = lines[index]
    if (!line.trim()) break
    if (index > start && BLOCK_START.test(line)) break
    body.push(line.trim())
    index += 1
  }
  return { block: { kind: 'paragraph', spans: parseInline(body.join(' ')), text: body.join(' ') }, next: index }
}

/** 标题锚点：`## API` → `api`（重名时加序号）。 */
function slugOf(text, seen) {
  const base = text
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[^\p{Letter}\p{Number}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  const slug = base || 'section'
  const count = seen.get(slug) ?? 0
  seen.set(slug, count + 1)
  return count === 0 ? slug : `${slug}-${count}`
}

/**
 * 解析整篇 Markdown。
 *
 * 返回 `{ blocks, toc }`：`toc` 只收一级到三级标题，供右栏目录使用；
 * 每个标题块也带同一个 `id`，两侧共用一份锚点，不会「目录点了没反应」。
 */
export function parseMarkdown(source) {
  const lines = linesOf(source)
  const blocks = []
  const toc = []
  const seen = new Map()
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    if (!line.trim()) {
      index += 1
      continue
    }
    if (/^\s*(```|~~~)/.test(line)) {
      const { block, next } = collectFence(lines, index)
      blocks.push(block)
      index = next
      continue
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (heading) {
      const level = heading[1].length
      const text = heading[2]
      const spans = parseInline(text)
      const id = slugOf(text, seen)
      blocks.push({ kind: 'heading', level, id, spans, text })
      if (level <= 3) toc.push({ id, level, text: plainText(spans) })
      index += 1
      continue
    }
    if (isRule(line)) {
      blocks.push({ kind: 'rule' })
      index += 1
      continue
    }
    if (/^\s*>/.test(line)) {
      const { block, next } = collectQuote(lines, index)
      blocks.push(block)
      index = next
      continue
    }
    if (isTableStart(lines, index)) {
      const { block, next } = collectTable(lines, index)
      blocks.push(block)
      index = next
      continue
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const { block, next } = collectList(lines, index)
      blocks.push(block)
      index = next
      continue
    }
    const image = IMAGE_LINE.exec(line)
    if (image) {
      blocks.push({ kind: 'image', src: image[2], alt: image[1], title: image[3] ?? '' })
      index += 1
      continue
    }
    const { block, next } = collectParagraph(lines, index)
    blocks.push(block)
    index = next
  }
  return { blocks, toc }
}

/** 行内解析：代码 → 图片 → 链接 → 加粗 → 斜体 → 文本。 */
export function parseInline(text) {
  const source = String(text ?? '')
  const spans = []
  let buffer = ''
  const flush = () => {
    if (buffer) spans.push({ kind: 'text', text: buffer })
    buffer = ''
  }
  let index = 0
  while (index < source.length) {
    const ch = source[index]
    if (ch === '\\' && index + 1 < source.length) {
      buffer += source[index + 1]
      index += 2
      continue
    }
    if (ch === '`') {
      let run = 0
      while (source[index + run] === '`') run += 1
      const marker = '`'.repeat(run)
      const close = source.indexOf(marker, index + run)
      if (close !== -1) {
        flush()
        spans.push({ kind: 'code', text: source.slice(index + run, close) })
        index = close + run
        continue
      }
    }
    if (ch === '!' && source[index + 1] === '[') {
      const parsed = readLink(source, index + 1)
      if (parsed) {
        flush()
        spans.push({ kind: 'image', alt: parsed.text, src: parsed.href })
        index = parsed.end
        continue
      }
    }
    if (ch === '[') {
      const parsed = readLink(source, index)
      if (parsed) {
        flush()
        spans.push({ kind: 'link', href: parsed.href, spans: parseInline(parsed.text) })
        index = parsed.end
        continue
      }
    }
    if (source.startsWith('**', index)) {
      const close = source.indexOf('**', index + 2)
      if (close !== -1) {
        flush()
        spans.push({ kind: 'strong', spans: parseInline(source.slice(index + 2, close)) })
        index = close + 2
        continue
      }
    }
    if (ch === '*') {
      const close = source.indexOf('*', index + 1)
      if (close !== -1 && close > index + 1) {
        flush()
        spans.push({ kind: 'em', spans: parseInline(source.slice(index + 1, close)) })
        index = close + 1
        continue
      }
    }
    buffer += ch
    index += 1
  }
  flush()
  return spans
}

/** `[text](href "title")`：从 `[` 开始读，返回文本、地址与结束位置。 */
function readLink(source, start) {
  if (source[start] !== '[') return null
  let depth = 0
  let index = start
  for (; index < source.length; index += 1) {
    if (source[index] === '\\') {
      index += 1
      continue
    }
    if (source[index] === '[') depth += 1
    else if (source[index] === ']') {
      depth -= 1
      if (depth === 0) break
    }
  }
  if (depth !== 0) return null
  const text = source.slice(start + 1, index)
  if (source[index + 1] !== '(') return null
  const close = source.indexOf(')', index + 2)
  if (close === -1) return null
  const target = source.slice(index + 2, close).trim()
  const href = /^(\S+)/.exec(target)?.[1] ?? ''
  if (!href) return null
  return { text, href, end: close + 1 }
}

/** 纯文本：卡片描述与目录项只显示文字，不带标记。 */
export function plainText(spans) {
  let out = ''
  for (const span of spans ?? []) {
    if (span.kind === 'text' || span.kind === 'code') out += span.text
    else if (span.kind === 'image') out += span.alt
    else out += plainText(span.spans)
  }
  return out
}
