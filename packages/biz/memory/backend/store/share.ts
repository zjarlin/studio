import { namedResultOf } from '@zjarlin/tgm-ext/backend'
/**
 * 匿名分享：一条来源一个令牌，只读、无登录、无秘密。
 *
 * 与旧插件 `service/share.rs` 的差异有两处，都是**路径与实现**而不是语义：
 *
 * 1. 链接前缀从 `<public_base>/s/<token>` 改成站内路径 `/memory/share/<token>`：
 *    本仓没有「插件公开基址」这一层，站点 origin 由前端拼；
 * 2. Markdown 用本文件自带的极小渲染器，**不引入依赖**。旧插件用
 *    `pulldown-cmark` 并过滤原始 HTML；这里的原则相同（用户输入一律先转义，
 *    只放行 http/https/mailto 链接），实现更保守 —— 不支持内嵌 HTML 与图片语法，
 *    图片只来自加密附件（服务端自己拼 `data:` URL）。
 *
 * ## 安全边界（四条，缺一条就等于泄露）
 *
 * - 令牌 64 位十六进制，常量时间比较没有意义（不是口令），但必须**校验形状**
 *   再查库 —— 否则 `token = '%'` 之类的输入会进到索引扫描里；
 * - 分享页只读 `memory_nodes.content`（已净化）与 `memory_attachments`（密文在，
 *   明文只在渲染时打开），**不读** `memory_sources.ciphertext`；
 * - 响应头固定 `no-store` + `CSP default-src 'none'` + `nosniff` + `no-referrer`；
 * - 过期、被撤销、来源被删、来源保密暂存 —— 一律 404（过期页给 410 会让外部
 *   区分「从未存在」与「曾存在」，旧实现也只在渲染出的页面上说「已过期」）。
 */
import type { ShareLink } from '../../shared/index.ts'
import {
  DEFAULT_SHARE_SECONDS,
  MAX_SHARE_SECONDS,
  MIN_SHARE_SECONDS,
} from '../../shared/index.ts'
import { inputError, missingRecord } from '../service/errors.ts'
import { textOf, type Core, type MemorySession } from './core.ts'
import { requireNodeSpace } from './spaces.ts'

export function randomShareToken(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function sharePathOf(token: string): string {
  return `/memory/share/${token}`
}

const TOKEN_PATTERN = /^[0-9a-f]{64}$/i

export function isShareToken(value: string): boolean {
  return TOKEN_PATTERN.test(value)
}

/**
 * 创建或替换分享链接。
 *
 * 旧协议要求写权限（`requireNodeSpace(..., write = true)`）而不是「原提交者」：
 * 一个只读成员不能把别人的笔记放出去，但有写权的人可以替团队分享 —— 这是
 * 团队空间的正常协作语义。
 */
export async function createShare(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string,
  expiresInSeconds?: number,
): Promise<ShareLink> {
  const seconds = expiresInSeconds ?? DEFAULT_SHARE_SECONDS
  if (!(seconds >= MIN_SHARE_SECONDS && seconds <= MAX_SHARE_SECONDS)) {
    throw inputError('分享有效期必须在 5 分钟到 365 天之间')
  }
  const createdAt = core.now()
  const expiresAt = createdAt + seconds * 1000
  if (!Number.isFinite(expiresAt)) throw inputError('分享有效期无效')
  await requireNodeSpace(core, session, tenantId, userId, id, true)
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT space_id, status FROM memory_sources WHERE id = ${b.add(id)} ${core.sql.lock('update')}`,
    ),
    b.bindings,
  ))
  const row = rows[0]
  if (row === undefined || textOf(row.status) === 'deleted') throw missingRecord()
  if (textOf(row.status) === 'quarantined') throw inputError('保密暂存内容不能分享')
  const spaceId = textOf(row.space_id)
  const token = randomShareToken()
  const w = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `INSERT INTO memory_shares (source_id, token, space_id, created_by, created_at, expires_at)
       VALUES (${w.add(id)}, ${w.add(token)}, ${w.add(spaceId)}, ${w.add(userId)}, ${w.add(createdAt)}, ${w.add(expiresAt)})
       ON CONFLICT (source_id) DO UPDATE SET token = excluded.token, space_id = excluded.space_id,
         created_by = excluded.created_by, created_at = excluded.created_at, expires_at = excluded.expires_at`,
    ),
    w.bindings,
  ))
  return { path: sharePathOf(token), expiresAt }
}

/** 当前有效链接；过期或从未创建时 `null`（不是 404 —— 这是管理视图）。 */
export async function getShare(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string,
): Promise<ShareLink | null> {
  await requireNodeSpace(core, session, tenantId, userId, id, true)
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT token, expires_at FROM memory_shares
        WHERE source_id = ${b.add(id)} AND expires_at > ${b.add(core.now())}`,
    ),
    b.bindings,
  ))
  const row = rows[0]
  if (row === undefined) return null
  return { path: sharePathOf(textOf(row.token)), expiresAt: Number(row.expires_at) }
}

export async function revokeShare(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string,
): Promise<void> {
  await requireNodeSpace(core, session, tenantId, userId, id, true)
  const b = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(core.sql.sql(`DELETE FROM memory_shares WHERE source_id = ${b.add(id)}`), b.bindings))
}

export interface SharedPage {
  readonly found: boolean
  readonly expired: boolean
  readonly html: string
}

/**
 * 渲染匿名页。
 *
 * 失败不抛错：这一层是**匿名入口**，抛 `MemoryFailure` 会被平台信封包成 JSON，
 * 而旧行为是 HTML 页面。所以返回三态由 Controller 决定状态码与响应体。
 */
export async function renderSharedPage(
  core: Core,
  session: MemorySession,
  token: string,
): Promise<SharedPage> {
  if (!isShareToken(token)) return { found: false, expired: false, html: notFoundPage() }
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT sh.source_id, sh.space_id, sh.expires_at, s.status
         FROM memory_shares sh JOIN memory_sources s ON s.id = sh.source_id
        WHERE sh.token = ${b.add(token)}`,
    ),
    b.bindings,
  ))
  const row = rows[0]
  if (row === undefined) return { found: false, expired: false, html: notFoundPage() }
  const expiresAt = Number(row.expires_at)
  if (expiresAt <= core.now()) return { found: false, expired: true, html: expiredPage(expiresAt) }
  const status = textOf(row.status)
  if (status === 'deleted' || status === 'quarantined') {
    return { found: false, expired: false, html: notFoundPage() }
  }
  const sourceId = textOf(row.source_id)
  const spaceId = textOf(row.space_id)
  const n = core.sql.bindings()
  const node = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT n.title, n.content, n.updated_at FROM memory_nodes n WHERE n.id = ${n.add(sourceId)}`,
    ),
    n.bindings,
  ))
  const content = textOf(node.rows[0]?.content)
  const title = textOf(node.rows[0]?.title).trim() || '未命名笔记'
  const updatedAt = Number(node.rows[0]?.updated_at ?? 0)
  const images = await sharedImages(core, session, spaceId, sourceId)
  return {
    found: true,
    expired: false,
    html: pageHtml(title, publicText(content), images, updatedAt, expiresAt),
  }
}

async function sharedImages(
  core: Core,
  session: MemorySession,
  spaceId: string,
  sourceId: string,
): Promise<Array<{ filename: string; dataUrl: string }>> {
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT id, filename, content_type, ciphertext FROM memory_attachments
        WHERE space_id = ${b.add(spaceId)} AND source_id = ${b.add(sourceId)}
        ORDER BY created_at, id`,
    ),
    b.bindings,
  ))
  const out: Array<{ filename: string; dataUrl: string }> = []
  for (const row of rows) {
    const id = textOf(row.id)
    try {
      const bytes = core.vault.open(`${spaceId}/attachment/${id}`, row.ciphertext as Uint8Array)
      out.push({
        filename: textOf(row.filename),
        dataUrl: `data:${textOf(row.content_type)};base64,${Buffer.from(bytes).toString('base64')}`,
      })
    } catch {
      // 单张图坏了不该让整页 500：跳过并继续渲染正文。
    }
  }
  return out
}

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

/** 行内：代码 → 链接 → 粗体/斜体 → 纯文本。顺序与旧实现一致：先转义再套标签。 */
function inline(text: string): string {
  // 先把 `code` 抽出来，避免代码里的 `*` / `[` 被再解析。用占位符而不是递归。
  const codes: string[] = []
  let working = text.replace(/`([^`\n]+)`/g, (_match, code: string) => {
    codes.push(`<code>${escapeHtml(code)}</code>`)
    return `\u0000${codes.length - 1}\u0000`
  })
  working = escapeHtml(working)
  working = working.replace(/\[([^\]\n]{1,200})\]\(([^)\s]{1,2048})\)/g, (match, label: string, href: string) => {
    const target = safeHref(href.replaceAll('&amp;', '&'))
    if (target === null) return label
    return `<a href="${escapeHtml(target)}" rel="noopener noreferrer nofollow">${label}</a>`
  })
  working = working.replace(/\*\*([^*\n]{1,400})\*\*/g, '<strong>$1</strong>')
  working = working.replace(/(^|[^*])\*([^*\n]{1,400})\*(?!\*)/g, '$1<em>$2</em>')
  working = working.replace(/\u0000(\d+)\u0000/g, (match, index: string) => codes[Number(index)] ?? match)
  return working
}

/**
 * 极简块级 Markdown：标题、段落、无序/有序列表、引用、围栏代码、分隔线。
 *
 * 刻意不做的：表格、嵌套列表、HTML 块、图片语法、脚注。少一种语法就少一类
 * XSS 面，而分享页的读者只需要「能读」。
 */
export function renderMarkdown(source: string): string {
  const lines = source.replaceAll('\r\n', '\n').split('\n')
  const out: string[] = []
  let paragraph: string[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  let quote: string[] | null = null
  let code: { lang: string; lines: string[] } | null = null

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
        out.push(`<pre><code>${escapeHtml(code.lines.join('\n'))}</code></pre>`)
        code = null
      } else {
        code.lines.push(raw)
      }
      continue
    }
    if (line.trimStart().startsWith('```')) {
      flushAll()
      code = { lang: line.trimStart().slice(3).trim(), lines: [] }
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
  if (code !== null) out.push(`<pre><code>${escapeHtml(code.lines.join('\n'))}</code></pre>`)
  flushAll()
  return out.join('\n')
}

/** UTC 时间戳（与旧实现同口径：分享页不猜读者时区）。 */
export function formatUtc(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`
}

const STYLE = `
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#fff;--text:#1f2328;--muted:#656d76;--border:#d8dee4;--link:#0969da}
@media(prefers-color-scheme:dark){:root{--bg:#0d1117;--card:#161b22;--text:#e6edf3;--muted:#8d96a0;--border:#30363d;--link:#58a6ff}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.75 ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
main{max-width:760px;margin:0 auto;padding:48px 24px 64px}
header{margin-bottom:32px;padding-bottom:20px;border-bottom:1px solid var(--border)}
.eyebrow{margin:0 0 8px;color:var(--muted);font-size:13px;letter-spacing:.04em}
h1{margin:0;font-size:30px;line-height:1.3;font-weight:650}
.meta{margin:10px 0 0;color:var(--muted);font-size:13px}
article{overflow-wrap:anywhere}
article>:first-child{margin-top:0}
article h1,article h2,article h3{line-height:1.35;margin:1.4em 0 .6em}
article h1{font-size:24px}article h2{font-size:20px}article h3{font-size:17px}
article p,article ul,article ol,article blockquote,article pre{margin:0 0 1em}
article a{color:var(--link);text-underline-offset:2px}
article code{padding:.15em .35em;border-radius:4px;background:rgba(127,127,127,.18);font:.9em ui-monospace,SFMono-Regular,Menlo,monospace}
article pre{overflow:auto;padding:14px;border:1px solid var(--border);border-radius:8px;background:var(--card)}
article pre code{padding:0;background:none}
article blockquote{margin-left:0;padding-left:14px;border-left:3px solid var(--border);color:var(--muted)}
figure{margin:24px 0;padding:12px;border:1px solid var(--border);border-radius:10px;background:var(--card)}
figure img{display:block;max-width:100%;height:auto;margin:0 auto;border-radius:6px}
figcaption{margin-top:8px;overflow:hidden;color:var(--muted);font-size:12px;text-overflow:ellipsis;white-space:nowrap;text-align:center}
footer{margin-top:40px;padding-top:16px;border-top:1px solid var(--border);color:var(--muted);font-size:12px}
@media(max-width:600px){main{padding:28px 16px 48px}h1{font-size:24px}}
`

function documentHtml(title: string, body: string): string {
  return [
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex, nofollow">',
    `<title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body>${body}</body></html>`,
  ].join('')
}

function pageHtml(
  title: string,
  content: string,
  images: ReadonlyArray<{ filename: string; dataUrl: string }>,
  updatedAt: number,
  expiresAt: number,
): string {
  const gallery = images
    .map(
      (image) =>
        `<figure><img src="${escapeHtml(image.dataUrl)}" alt="${escapeHtml(image.filename)}"><figcaption>${escapeHtml(image.filename)}</figcaption></figure>`,
    )
    .join('')
  return documentHtml(
    title,
    `<main><header><p class="eyebrow">智能体记忆 · 分享</p><h1>${escapeHtml(title)}</h1>`
      + `<p class="meta">更新于 ${formatUtc(updatedAt)}</p></header>`
      + `<article>${renderMarkdown(content)}</article>${gallery}`
      + `<footer>此链接有效期至 ${formatUtc(expiresAt)}，到期后自动失效。</footer></main>`,
  )
}

function expiredPage(expiresAt: number): string {
  return documentHtml(
    '分享链接已过期',
    `<main><header><p class="eyebrow">智能体记忆 · 分享</p><h1>分享链接已过期</h1></header>`
      + `<p>此分享链接已于 ${formatUtc(expiresAt)} 过期。请联系分享者重新生成一条有效链接。</p></main>`,
  )
}

function notFoundPage(): string {
  return documentHtml(
    '暂时无法打开',
    '<main><header><p class="eyebrow">智能体记忆 · 分享</p><h1>暂时无法打开</h1></header>'
      + '<p>分享链接不存在或已被撤销。</p></main>',
  )
}
