import type { Database, DirectoryDepartment, DirectoryUser, Principal, SessionInfo } from '@zjarlin/plugin-sdk/backend'

/** 只读身份适配层：直接读取宿主已有的 studio_* 表，不复制账号/部门实现。 */
export function sessionOf(principal: Principal): SessionInfo {
  return {
    user: principal.user,
    tenant: principal.tenant,
    ...(principal.role ? { role: principal.role } : {}),
    ...(principal.actions ? { actions: principal.actions } : {}),
  }
}

type AccountRow = { username: string; tenant: string; account_role?: string; enabled?: number | boolean }

function userOf(row: AccountRow, departmentIds?: readonly string[]): DirectoryUser {
  return {
    id: String(row.username),
    user: String(row.username),
    name: String(row.username),
    tenant: String(row.tenant),
    ...(row.account_role ? { role: row.account_role } : {}),
    ...(row.enabled === undefined ? {} : { enabled: !!row.enabled }),
    ...(departmentIds ? { departmentIds } : {}),
  }
}

async function departmentIdsOf(db: Database, tenant: string, user: string) {
  try {
    const rows = await db.query<{ department_id: string | number }>(
      `SELECT CAST(department_id AS TEXT) AS department_id FROM studio_department_member
       WHERE tenant=? AND username=? ORDER BY department_id`, [tenant, user])
    return rows.map(row => String(row.department_id))
  } catch { return [] }
}

export async function listUsers(db: Database, principal: Principal,
  query: { keyword?: string; departmentId?: string } = {}): Promise<DirectoryUser[]> {
  const tenant = principal.tenant
  if (!tenant) { return [] }
  const args: (string | number)[] = [tenant]
  const conditions = ['a.tenant=?']
  if (query.departmentId) {
    conditions.push('EXISTS (SELECT 1 FROM studio_department_member m WHERE m.tenant=a.tenant AND m.username=a.username AND CAST(m.department_id AS TEXT)=?)')
    args.push(query.departmentId)
  }
  if (query.keyword?.trim()) {
    conditions.push('LOWER(a.username) LIKE ? ESCAPE \'!\'')
    args.push(`%${query.keyword.trim().toLowerCase().replace(/[!_%]/g, match => `!${match}`)}%`)
  }
  try {
    const rows = await db.query<AccountRow>(
      `SELECT a.username,a.tenant,a.account_role,a.enabled FROM studio_account a
       WHERE ${conditions.join(' AND ')} ORDER BY a.username`, args)
    return await Promise.all(rows.map(async row =>
      userOf(row, await departmentIdsOf(db, tenant, String(row.username)))))
  } catch {
    return []
  }
}

export async function listDepartments(db: Database, principal: Principal): Promise<DirectoryDepartment[]> {
  const tenant = principal.tenant
  if (!tenant) { return [] }
  try {
    const rows = await db.query<{ id: string | number; name: string; parent_id: string | number | null; status: number | boolean; sort: number | string | null }>(
      `SELECT id,name,parent_id,status,sort FROM studio_department
       WHERE tenant=? AND status=1 ORDER BY sort,id`, [tenant])
    return rows.map(row => ({
      id: String(row.id),
      name: String(row.name),
      parentId: row.parent_id === null || row.parent_id === undefined ? null : String(row.parent_id),
      enabled: row.status === undefined ? true : !!row.status,
      sort: row.sort === null || row.sort === undefined ? 0 : Number(row.sort),
    }))
  } catch {
    return []
  }
}

export async function listDepartmentMembers(db: Database, principal: Principal, departmentId: string): Promise<DirectoryUser[]> {
  const tenant = principal.tenant
  if (!tenant || !departmentId) { return [] }
  try {
    const rows = await db.query<AccountRow>(
      `SELECT a.username,a.tenant,a.account_role,a.enabled FROM studio_account a
       JOIN studio_department_member m ON m.tenant=a.tenant AND m.username=a.username
       WHERE m.tenant=? AND CAST(m.department_id AS TEXT)=? ORDER BY a.username`,
      [tenant, departmentId])
    return Promise.all(rows.map(async row => userOf(row, [departmentId])))
  } catch {
    return []
  }
}
