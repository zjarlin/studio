import type { DbConnection } from '@zjarlin/platform-db/backend'
import type { AuthRepository, AuthUser, MenuNode } from '../app/contracts.ts'
import type { RuntimeConfig } from '../config.ts'
import { sqlForDialect } from './sql.ts'

const ADMIN_USER_TYPE = 2
const ENABLED_STATUS = 1
const MENU_TYPE_BUTTON = 3
const SUPER_ADMIN_ROLE = 'super_admin'

interface UserRow {
  readonly id: number | string
  readonly username: string
  readonly password: string | null
  readonly nickname: string | null
  readonly email: string | null
  readonly avatar: string | null
  readonly tenant_id: number | string | null
  readonly user_type?: number | string | null
  readonly status: number | string
}

interface RoleRow {
  readonly id: number | string
  readonly code: string
}

interface MenuRow {
  readonly id: number | string
  readonly parent_id: number | string | null
  readonly name: string
  readonly path: string | null
  readonly component: string | null
  readonly component_name: string | null
  readonly icon: string | null
  readonly visible: boolean | number | string | null
  readonly keep_alive: boolean | number | string | null
  readonly always_show: boolean | number | string | null
  readonly type: number | string
  readonly status: number | string
  readonly sort: number | string
  readonly permission: string | null
}

interface MenuSet {
  readonly routes: readonly MenuNode[]
  readonly permissions: readonly string[]
}

interface DepartmentRow {
  readonly id: number | string
  readonly name: string | null
}

/** 生产认证来源读取历史用户、角色和菜单表，保持两种方言同一套参数化 SQL。 */
export class DatabaseAuthRepository implements AuthRepository {
  constructor(
    private readonly db: DbConnection,
    private readonly config: Pick<RuntimeConfig, 'DEFAULT_TENANT_ID'>,
  ) {}

  async findByUsername(username: string): Promise<AuthUser | null> {
    const result = await this.db.query<UserRow>(
      sqlForDialect(this.db, this.userSelect('username = ?')),
      [username],
    )
    const row = result.rows[0]
    return row === undefined ? null : this.hydrate(row)
  }

  async findById(userId: number): Promise<AuthUser | null> {
    const result = await this.db.query<UserRow>(
      sqlForDialect(this.db, this.userSelect('id = ?')),
      [userId],
    )
    const row = result.rows[0]
    return row === undefined ? null : this.hydrate(row)
  }

  private userSelect(condition: string): string {
    return `
      SELECT id, username, password, nickname, email, avatar, tenant_id,
             ${ADMIN_USER_TYPE} AS user_type, status
        FROM system_users
       WHERE ${condition}
       LIMIT 1
    `
  }

  private async hydrate(row: UserRow): Promise<AuthUser> {
    const userId = requiredInteger(row.id, '用户编号')
    const roles = await this.rolesOf(userId)
    const roleCodes = roles.map((role) => role.code)
    const menuSet = await this.menusOf(userId, roleCodes)
    const departments = await this.departmentsOf(userId)
    const nickname = row.nickname?.trim()
    const email = row.email?.trim()
    const avatar = row.avatar?.trim()
    return {
      userId,
      username: row.username,
      password: row.password ?? '',
      ...(nickname === undefined || nickname.length === 0 ? {} : { nickname }),
      ...(email === undefined || email.length === 0 ? {} : { email }),
      ...(avatar === undefined || avatar.length === 0 ? {} : { avatar }),
      depts: departments.map((department) => department.name ?? ''),
      deptIds: departments.map((department) => String(department.id)),
      tenantId: optionalInteger(row.tenant_id) ?? this.config.DEFAULT_TENANT_ID,
      userType: ADMIN_USER_TYPE,
      status: requiredInteger(row.status, '用户状态'),
      roles: roleCodes,
      permissions: menuSet.permissions,
      menus: menuSet.routes,
    }
  }

  private async rolesOf(userId: number): Promise<RoleRow[]> {
    const result = await this.db.query<RoleRow>(sqlForDialect(this.db, `
      SELECT role_row.id, role_row.code
        FROM system_role role_row
        JOIN system_user_role user_role ON user_role.role_id = role_row.id
       WHERE user_role.user_id = ?
       ORDER BY role_row.sort, role_row.id
    `), [userId])
    return result.rows
  }

  private async departmentsOf(userId: number): Promise<DepartmentRow[]> {
    const result = await this.db.query<DepartmentRow>(sqlForDialect(this.db, `
      SELECT dept.id, dept.name
        FROM system_dept dept
        JOIN system_user_dept user_dept ON user_dept.dept_id = dept.id
       WHERE user_dept.user_id = ?
       ORDER BY dept.sort, dept.id
    `), [userId])
    return result.rows
  }

  private async menusOf(userId: number, roles: readonly string[]): Promise<MenuSet> {
    const superAdmin = roles.includes(SUPER_ADMIN_ROLE)
    const allRoutes = await this.db.query<MenuRow>(sqlForDialect(this.db, menuSelect(null)), [])
    const assignedRows = superAdmin
      ? await this.db.query<MenuRow>(sqlForDialect(this.db, menuSelect(`menu_row.status = ?`)), [ENABLED_STATUS])
      : await this.db.query<MenuRow>(sqlForDialect(this.db, menuSelect(`
          menu_row.status = ? AND menu_row.id IN (
            SELECT mapping.menu_id
              FROM role_menu_mapping mapping
              JOIN system_user_role user_role ON user_role.role_id = mapping.role_id
             WHERE user_role.user_id = ?
          )
        `)), [ENABLED_STATUS, userId])
    const allowedIds = superAdmin
      ? new Set(allRoutes.rows.map((row) => String(row.id)))
      : new Set<string>()
    if (!superAdmin) {
      const assigned = await this.db.query<{ menu_id: number | string }>(sqlForDialect(this.db, `
        SELECT DISTINCT mapping.menu_id
          FROM role_menu_mapping mapping
          JOIN system_user_role user_role ON user_role.role_id = mapping.role_id
         WHERE user_role.user_id = ?
      `), [userId])
      for (const row of assigned.rows) {
        allowedIds.add(String(row.menu_id))
      }
    }
    return {
      routes: buildAuthorizedMenuTree(allRoutes.rows, allowedIds),
      permissions: permissionsOf(assignedRows.rows),
    }
  }
}

function menuSelect(condition: string | null): string {
  const extra = condition === null ? '' : ` WHERE ${condition}`
  return `
    SELECT menu_row.id, menu_row.parent_id, menu_row.name, menu_row.path,
           menu_row.component, menu_row.component_name, menu_row.icon,
           menu_row.visible, menu_row.keep_alive, menu_row.always_show,
           menu_row.type, menu_row.status, menu_row.sort, menu_row.permission
      FROM system_menu menu_row${extra}
     ORDER BY menu_row.sort, menu_row.id
  `
}

/** Kotlin 的鉴权树只返回路由菜单，并保留「自身与全部祖先已启用」这一条件。 */
function buildAuthorizedMenuTree(
  allRows: readonly MenuRow[],
  allowedIds: ReadonlySet<string>,
): MenuNode[] {
  const rows = allRows.filter((row) =>
    Number(row.type) !== MENU_TYPE_BUTTON
    && allowedIds.has(String(row.id))
    && hasEnabledAncestors(row, allRows)
  )
  return buildMenuTree(rows)
}

function hasEnabledAncestors(row: MenuRow, allRows: readonly MenuRow[]): boolean {
  const byId = new Map(allRows.map((item) => [String(item.id), item]))
  const visited = new Set<string>()
  let current: MenuRow | undefined = row
  while (current !== undefined) {
    if (!visited.add(String(current.id)) || Number(current.status) !== ENABLED_STATUS) {
      return false
    }
    const parentId = current.parent_id === null ? '0' : String(current.parent_id)
    current = parentId === '0' ? undefined : byId.get(parentId)
  }
  return true
}

function buildMenuTree(rows: readonly MenuRow[]): MenuNode[] {
  const nodes = new Map<string, MutableMenuNode>()
  for (const row of rows) {
    nodes.set(String(row.id), menuNodeOf(row))
  }
  const roots: MutableMenuNode[] = []
  for (const row of rows) {
    const node = nodes.get(String(row.id))
    if (node === undefined) {
      continue
    }
    const parentId = row.parent_id === null ? '0' : String(row.parent_id)
    const parent = parentId === '0' ? undefined : nodes.get(parentId)
    if (parent === undefined) {
      roots.push(node)
      continue
    }
    parent.children.push(node)
  }
  return roots
}

interface MutableMenuNode {
  readonly id: string
  readonly parentId: string
  readonly name: string
  readonly path: string
  readonly component?: string
  readonly componentName?: string
  readonly icon?: string
  readonly visible: boolean
  readonly keepAlive: boolean
  readonly alwaysShow: boolean
  readonly type: number
  readonly status: number
  readonly sort: number
  readonly children: MutableMenuNode[]
}

function menuNodeOf(row: MenuRow): MutableMenuNode {
  const parentId = row.parent_id === null ? '0' : String(row.parent_id)
  const path = normalizeRootPath(row.path)
  const component = optionalText(row.component)
  const componentName = optionalText(row.component_name)
  const icon = optionalText(row.icon)
  return {
    id: String(row.id),
    parentId,
    name: row.name,
    path,
    ...(component === undefined ? {} : { component }),
    ...(componentName === undefined ? {} : { componentName }),
    ...(icon === undefined ? {} : { icon }),
    visible: booleanOf(row.visible, true),
    keepAlive: booleanOf(row.keep_alive, true),
    alwaysShow: booleanOf(row.always_show, false),
    type: requiredInteger(row.type, '菜单类型'),
    status: requiredInteger(row.status, '菜单状态'),
    sort: requiredInteger(row.sort, '菜单排序'),
    children: [],
  }
}

function permissionsOf(rows: readonly MenuRow[]): string[] {
  const permissions = new Set<string>()
  for (const row of rows) {
    for (const value of row.permission?.split(/\r?\n/) ?? []) {
      const normalized = value.trim()
      if (normalized.length > 0) {
        permissions.add(normalized)
      }
    }
  }
  return [...permissions]
}

function normalizeRootPath(value: string | null): string {
  const path = value?.trim() ?? ''
  if (path.length === 0 || path.startsWith('/') || path.includes('://')) {
    return path
  }
  return `/${path}`
}

function optionalText(value: string | null): string | undefined {
  const normalized = value?.trim()
  return normalized === undefined || normalized.length === 0 ? undefined : normalized
}

function booleanOf(value: boolean | number | string | null, fallback: boolean): boolean {
  if (value === null) {
    return fallback
  }
  if (typeof value === 'boolean') {
    return value
  }
  return Number(value) !== 0
}

function optionalInteger(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null
  }
  const number = Number(value)
  if (!Number.isSafeInteger(number)) {
    throw new Error('数据库返回了非法整数')
  }
  return number
}

function requiredInteger(value: number | string, label: string): number {
  const parsed = optionalInteger(value)
  if (parsed === null) {
    throw new Error(`${label}缺失`)
  }
  return parsed
}
