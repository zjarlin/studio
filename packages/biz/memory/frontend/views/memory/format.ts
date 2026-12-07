/**
 * 随意记页面的展示格式化（纯函数）。
 *
 * 时间戳是毫秒数（后端 `updatedAt` / `expiresAt`），页面统一按本地时区展示；
 * 只有分享页（服务端渲染）用 UTC，因为读者时区不可知 —— 两者不要混用。
 */
const pad = (value: number): string => String(value).padStart(2, '0')

/** `2026-12-05 18:30`；空值给 `-`。 */
export function formatTime(timestamp: number | null | undefined): string {
  if (timestamp === null || timestamp === undefined || !Number.isFinite(timestamp)) return '-'
  const date = new Date(timestamp)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const SECRET_REFERENCE = /\[\[secret:[a-f0-9]{32}\]\]/gi
const WIKI_LINK = /\[\[([^[\]\n]{1,160})\]\]/g

/**
 * 列表预览用的公开正文。
 *
 * 列表接口回的是**已净化正文**（秘密在库里本来就是 `[[secret:id]]` 引用），所以
 * 这里必须先把引用折成「［保密字段］」、把 `[[wiki]]` 折成纯文本，否则每张卡片
 * 都漏出 32 位秘密 ID —— 那是分享页与详情页都不展示的内码。
 * 与 `markdown.ts` 的 `publicText` 同一条规则；分开写是因为预览是纯文本、不是 Markdown。
 */
export function publicPreview(text: string): string {
  return text
    .replace(SECRET_REFERENCE, '［保密字段］')
    .replace(WIKI_LINK, (_match, name: string) => name.split('|')[0]?.trim() ?? '')
}

/**
 * 预览正文截断。
 *
 * 按**字素簇**而不是码元或码点切：`👨‍👩‍👧` 是一个码点序列（4 个码点 + ZWJ），
 * 按码元切会留下半个替代对，按码点切会把一家三口的中间截断 —— 两种都是乱码。
 * `Intl.Segmenter` 在所有目标运行时（Chromium / Bun / Node）都有；缺失时退回
 * 按码点切，至少不比旧实现差。
 */
export function previewText(text: string, limit = 600): string {
  const clusters = [...graphemes(text)]
  return clusters.length > limit ? `${clusters.slice(0, limit).join('')}…` : text
}

function* graphemes(text: string): Generator<string> {
  const Segmenter = (Intl as unknown as { Segmenter?: new (locale?: string, options?: { granularity: string }) => { segment(input: string): Iterable<{ segment: string }> } }).Segmenter
  if (Segmenter === undefined) {
    yield* text
    return
  }
  for (const part of new Segmenter(undefined, { granularity: 'grapheme' }).segment(text)) yield part.segment
}

/** 列表卡片的公开预览：先折引用，再按字符截断。 */
export function previewSourceText(text: string, limit = 600): string {
  return previewText(publicPreview(text), limit)
}

/** `ssh_host_status` 的展示名；未知值原样显示。 */
export function sshStatusLabel(status: string): string {
  switch (status) {
    case 'draft': return '待写入'
    case 'registered': return '已登记'
    case 'applied': return '已写入'
    case 'verified': return '免密通过'
    case 'error': return '异常'
    default: return status
  }
}

/** 字节数 → 人类可读（附件大小用）。 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
