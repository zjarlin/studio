/**
 * 分享链接的**展示地址**。
 *
 * 后端 `ShareLink.path` 是站内路径（`/memory/share/<token>`），不含 `API_PREFIX`；
 * 真实可访问地址是 `apiBase + path`（开发环境 `http://127.0.0.1:48080/admin-api/memory/share/…`）。
 * 裸 `/memory/share/…` 在站点根上是 404 —— 这一点旧插件不同（它有独立的公开基址）。
 *
 * 拼接规则：`apiBase` 可能是根相对路径（同源代理）或绝对地址；只去尾斜杠，
 * 不改 `path` 的形状。`path` 必须是单个 `/` 开头（`//evil` 一律拒绝）。
 */
export function shareUrl(apiBase: string, path: string): string {
  const trimmed = path.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) throw new Error('分享链接无效')
  const base = apiBase.trim().replace(/\/+$/, '')
  if (base === '') return trimmed
  return `${base}${trimmed}`
}
