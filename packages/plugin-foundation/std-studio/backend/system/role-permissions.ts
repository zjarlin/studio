import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { z } from 'zod'

/**
 * 角色-权限码授权存储。
 *
 * 菜单目录（`studio_menu_catalog`）声明了系统里**存在**哪些权限码，
 * 这里保存管理员给每个角色**勾选**了哪些码。会话建立时按 principal.role 取回，
 * 注入 `HostAuthPort.getSessionState().permissions`，供共享包的 `checkPermi` 判定。
 *
 * 只有三种内建角色（admin/operator/viewer）；admin 恒为 `*:*:*`，无需落库。
 */
const roleCode = z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/)
const permission = z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9_:.\-*\/?]+$/)
const saveInput = z.strictObject({
  role: roleCode.refine((role) => role !== 'admin', '管理员始终拥有全部权限，无需配置'),
  permissions: z.array(permission).max(2000).refine((value) => new Set(value).size === value.length, '权限码重复'),
})

export type RolePermissionsPayload = { role: string; permissions: string[] }

const invalid = (message: string) => Object.assign(new Error(message), { status: 400 })

export class RolePermissions {
  constructor(private readonly db: HostDatabase) {}

  async init() {
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_role_permission (
      role TEXT PRIMARY KEY, permissions TEXT NOT NULL, updated_at TEXT NOT NULL)`)
  }

  /** 未配置返回空数组（fail-closed）；admin 由调用方单独处理为 `['*:*:*']`。 */
  async list(role: string): Promise<string[]> {
    const [row] = await this.db.query<{ permissions: string }>(
      'SELECT permissions FROM studio_role_permission WHERE role=?', [role])
    return row ? JSON.parse(row.permissions) as string[] : []
  }

  async save(raw: unknown): Promise<RolePermissionsPayload> {
    const parsed = saveInput.safeParse(raw)
    if (!parsed.success) { throw invalid('角色权限配置格式不正确') }
    const { role, permissions } = parsed.data
    await this.db.query(`INSERT INTO studio_role_permission(role,permissions,updated_at) VALUES(?,?,?)
      ON CONFLICT(role) DO UPDATE SET permissions=excluded.permissions,updated_at=excluded.updated_at`,
    [role, JSON.stringify(permissions), String(Date.now())])
    return { role, permissions }
  }
}
