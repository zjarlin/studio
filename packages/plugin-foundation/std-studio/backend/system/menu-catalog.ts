import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { z } from 'zod'

/**
 * 菜单目录（MenuCatalog）的底座存储。
 *
 * 正式 studio 把目录同步进 `system_menu` 供「角色-菜单」授权使用；底座没有那张表，
 * 这里只把宿主编排出的一次性快照整体落库，作为运行期插件页面/按钮权限声明的落点。
 * 字段校验与 `permission-meta` 的 `validateCatalog` 保持同形（只校验外壳，逐条语义由前端编排保证）。
 */
const declaration = z.object({
  metaId: z.string().min(1),
  name: z.string().min(1),
}).passthrough()
const catalogInput = z.object({
  schemaVersion: z.literal(1),
  application: z.string().trim().min(1).max(100),
  packages: z.array(z.string()),
  menus: z.array(declaration),
})

export type MenuCatalogPayload = z.infer<typeof catalogInput>

const invalid = (message: string) => Object.assign(new Error(message), { status: 400 })

export class MenuCatalogStore {
  constructor(private readonly db: HostDatabase) {}

  async init() {
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_menu_catalog (
      application TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at TEXT NOT NULL)`)
  }

  async get(application: string): Promise<MenuCatalogPayload | null> {
    const [row] = await this.db.query<{ payload: string }>(
      'SELECT payload FROM studio_menu_catalog WHERE application=?', [application])
    return row ? JSON.parse(row.payload) as MenuCatalogPayload : null
  }

  async save(raw: unknown): Promise<MenuCatalogPayload> {
    const parsed = catalogInput.safeParse(raw)
    if (!parsed.success) { throw invalid('菜单目录格式不正确') }
    const payload = parsed.data
    await this.db.query(`INSERT INTO studio_menu_catalog(application,payload,updated_at) VALUES(?,?,?)
      ON CONFLICT(application) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at`,
    [payload.application, JSON.stringify(payload), String(Date.now())])
    return payload
  }
}
