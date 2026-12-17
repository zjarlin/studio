import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { z } from 'zod'

const id = z.string().regex(/^[1-9]\d{0,18}$/).refine(value => BigInt(value) <= 9223372036854775807n)
const status = z.union([z.literal(0),z.literal(1)])
const user = z.object({id,username:z.string().min(1),status})
const role = z.object({id,code:z.string().min(1),name:z.string().nullable(),status,
  dataScope:z.number().int().nullable(),scope:z.string().nullable()})
// 内置菜单含负编号，详情页即使不进侧栏也可授权。
const menuId = z.string().regex(/^-?[1-9]\d{0,18}$/).refine(value => {
  const parsed = BigInt(value)
  return parsed >= -9223372036854775808n && parsed <= 9223372036854775807n
})
const visible = z.union([z.boolean(),status]).transform(Boolean).nullable()
const menu = z.object({id:menuId,permission:z.string().nullable(),status:status.nullable(),visible})

function scopeDepartments(text:string|null) {
  if (text === null) { return {scopeDepartments:[]} }
  try {
    // 旧版 Set<Long> 包含超出安全整数范围的数字，必须保留原文。
    const values = JSON.parse(text,(_key:string,value:unknown,context?:{source?:string}) =>
      typeof value === 'number' ? context?.source : value)
    // 旧角色允许集合含空元素，保留该事实但不将其当作待映射部门。
    const entries = id.nullable().array().parse(values)
    const departments = entries.filter(value => value !== null).sort((a,b) => a.length-b.length || (a < b ? -1 : a > b ? 1 : 0))
    return {scopeDepartments:departments,...(entries.includes(null) ? {scopeIncludesNull:true} : {})}
  } catch { throw Error('角色数据范围格式错误，请核对 data_scope_dept_ids 中的部门编号') }
}

const roleFilter = `r.tenant_id=? OR (r.tenant_id IS NULL AND EXISTS (
  SELECT 1 FROM system_user_role ur JOIN system_users u ON u.id=ur.user_id
  WHERE ur.role_id=r.id AND u.tenant_id=?))`

export async function readIdentity(source:HostDatabase,tenant:string) {
  if (!id.safeParse(tenant).success) { throw Error('请指定旧租户数字编号 LEGACY_TENANT') }
  return source.transaction(async db => {
    if (source.dialect === 'postgres') {
      await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY')
    }
    const accounts = user.array().safeParse(await db.query(`SELECT CAST(u.id AS TEXT) AS id,u.username,u.status
      FROM system_users u WHERE u.tenant_id=? ORDER BY u.id`,[tenant]))
    if (!accounts.success) { throw Error('请核对旧用户编号、用户名和状态') }
    const users = accounts.data.map(row => ({...row,departments:[] as string[],posts:[] as string[],roles:[] as string[]}))
    const usersById = new Map(users.map(row => [row.id,row]))

    const records = role.array().safeParse(await db.query(`SELECT CAST(r.id AS TEXT) AS id,r.code,r.name,r.status,
      r.data_scope AS "dataScope",CAST(r.data_scope_dept_ids AS TEXT) AS scope
      FROM system_role r WHERE ${roleFilter} ORDER BY r.id`,[tenant,tenant]))
    if (!records.success) { throw Error('请核对旧角色编号、编码、状态和数据范围') }
    const roles = records.data.map(({scope,...row}) => ({...row,...scopeDepartments(scope),menus:[] as z.infer<typeof menu>[]}))
    const rolesById = new Map(roles.map(row => [row.id,row]))

    for (const [field,kind] of [['departments','dept'],['posts','post'],['roles','role']] as const) {
      const edges = await db.query<{owner:string;target:string}>(`SELECT CAST(e.user_id AS TEXT) AS owner,
        CAST(e.${kind}_id AS TEXT) AS target FROM system_user_${kind} e JOIN system_users u ON u.id=e.user_id
        WHERE u.tenant_id=? ORDER BY e.user_id,e.${kind}_id`,[tenant])
      for (const {owner,target} of edges) {
        const account = usersById.get(owner)
        if (!account || !id.safeParse(target).success) { throw Error('用户关联编号无效，请检查部门、岗位和角色关系') }
        if (field === 'roles' && !rolesById.has(target)) { throw Error('用户关联了缺失或跨租户的角色，请检查 system_user_role') }
        account[field].push(target)
      }
    }

    const columns = await db.query<{name:string}>(source.dialect === 'postgres'
      ? `SELECT column_name AS name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='system_menu'`
      : 'PRAGMA table_info(system_menu)')
    const names = new Set(columns.map(column => column.name))
    if (!names.has('status') && !names.has('visible')) { throw Error('旧菜单缺少 status 和 visible，请检查 system_menu 表结构') }
    const menuStatus = names.has('status') ? 'm.status' : 'NULL'
    const menuVisible = names.has('visible') ? 'm.visible' : 'NULL'
    const mappings = await db.query<{owner:string}>(`SELECT CAST(r.id AS TEXT) AS owner,
      CAST(m.id AS TEXT) AS id,m.permission,${menuStatus} AS status,${menuVisible} AS visible FROM system_role r
      JOIN role_menu_mapping rm ON rm.role_id=r.id LEFT JOIN system_menu m ON m.id=rm.menu_id
      WHERE ${roleFilter} ORDER BY r.id,rm.menu_id`,[tenant,tenant])
    for (const mapping of mappings) {
      const assigned = rolesById.get(mapping.owner)
      const item = menu.safeParse(mapping)
      if (!assigned || !item.success) { throw Error('角色关联的菜单缺失或状态无效，请检查 role_menu_mapping') }
      assigned.menus.push(item.data)
    }
    return {users,roles}
  })
}
