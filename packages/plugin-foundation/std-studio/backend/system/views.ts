import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { z } from 'zod'

const viewId = z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9_:/.-]+$/)
const roleCode = z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/).refine(role => role !== 'admin', '管理员始终拥有全部视图')
const saveInput = z.strictObject({
  viewId,
  name: z.string().trim().max(120).nullish(),
  icon: z.string().trim().max(128).nullish(),
  sort: z.number().int().min(-1_000_000).max(1_000_000).nullish(),
  hidden: z.boolean().nullish(),
  permission: z.string().trim().max(255).nullish(),
})
const roleViewsInput = z.strictObject({
  role: roleCode,
  views: z.array(viewId).max(2000).refine(views => new Set(views).size === views.length, '视图编码重复'),
})

export type ViewOverride = {
  viewId: string
  name: string | null
  icon: string | null
  sort: number | null
  hidden: boolean | null
  permission: string | null
}

type Row = { view_id: string; name: string | null; icon: string | null; sort: number | null; hidden: number | null; permission: string | null }

const invalid = (message: string) => Object.assign(new Error(message), { status: 400 })

/**
 * 视图的展示覆盖（名称/图标/排序/导航栏显示/权限标识）与角色视图权限。
 *
 * 视图本身由插件通过 `std:layout` 注册；这里只持久化管理员在「视图管理」里的覆盖值与
 * 「角色管理 → 视图权限」的勾选结果。角色没有配置记录时视为未限制（保持旧行为）。
 */
export class Views {
  constructor(private readonly db: HostDatabase) {}

  async init() {
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_view (
      view_id TEXT PRIMARY KEY, name TEXT, icon TEXT, sort INTEGER, hidden INTEGER,
      permission TEXT, updated_at TEXT NOT NULL)`)
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_role_view (
      role TEXT PRIMARY KEY, views TEXT NOT NULL, updated_at TEXT NOT NULL)`)
  }

  async list(): Promise<ViewOverride[]> {
    const rows = await this.db.query<Row>(
      'SELECT view_id,name,icon,sort,hidden,permission FROM studio_view ORDER BY view_id')
    return rows.map(row => ({
      viewId: row.view_id,
      name: row.name,
      icon: row.icon,
      sort: row.sort === null ? null : Number(row.sort),
      hidden: row.hidden === null ? null : Boolean(row.hidden),
      permission: row.permission,
    }))
  }

  async save(raw: unknown): Promise<ViewOverride> {
    const parsed = saveInput.safeParse(raw)
    if (!parsed.success) { throw invalid('视图配置格式不正确') }
    const data = parsed.data
    const row: ViewOverride = {
      viewId: data.viewId,
      name: data.name ?? null,
      icon: data.icon ?? null,
      sort: data.sort ?? null,
      hidden: data.hidden ?? null,
      permission: data.permission ?? null,
    }
    await this.db.query(`INSERT INTO studio_view(view_id,name,icon,sort,hidden,permission,updated_at)
      VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(view_id) DO UPDATE SET name=excluded.name,icon=excluded.icon,sort=excluded.sort,
        hidden=excluded.hidden,permission=excluded.permission,updated_at=excluded.updated_at`,
    [row.viewId, row.name, row.icon, row.sort, row.hidden === null ? null : Number(row.hidden), row.permission, String(Date.now())])
    return row
  }

  async remove(id: string): Promise<boolean> {
    if (!viewId.safeParse(id).success) { throw invalid('视图编码不合法') }
    const rows = await this.db.query<{ view_id: string }>(
      'DELETE FROM studio_view WHERE view_id=? RETURNING view_id', [id])
    return rows.length > 0
  }

  /** 返回角色被允许的视图编码；未配置时返回 null（不限制）。 */
  async roleViews(role: string): Promise<string[] | null> {
    if (!z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/).safeParse(role).success) { throw invalid('角色标识不合法') }
    const [row] = await this.db.query<{ views: string }>('SELECT views FROM studio_role_view WHERE role=?', [role])
    return row ? JSON.parse(row.views) as string[] : null
  }

  async saveRoleViews(raw: unknown): Promise<{ role: string; views: string[] }> {
    const parsed = roleViewsInput.safeParse(raw)
    if (!parsed.success) { throw invalid('角色视图权限格式不正确') }
    const { role, views } = parsed.data
    await this.db.query(`INSERT INTO studio_role_view(role,views,updated_at) VALUES(?,?,?)
      ON CONFLICT(role) DO UPDATE SET views=excluded.views,updated_at=excluded.updated_at`,
    [role, JSON.stringify(views), String(Date.now())])
    return { role, views }
  }
}
