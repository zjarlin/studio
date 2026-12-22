import type { Database, Principal } from '@zjarlin/plugin-sdk/backend'

export type ColumnDef = {
  prop: string
  type?: string
  label?: string
  search?: boolean
  searchOperator?: string
  display?: boolean
  hide?: boolean
  dicData?: readonly { label: string; value: unknown }[]
  rules?: readonly { required?: boolean; message?: string; trigger?: string }[]
  storage?: {
    type?: string
    column?: string
    create?: boolean
    update?: boolean
    generate?: boolean
    nullable?: boolean
    default?: unknown
    defaultFrom?: string
  }
  [key: string]: unknown
}

export type JoinDef = {
  table: string
  onColumn: string
  joinColumn: string
  tenantColumn?: string
  departmentColumn?: string
  departmentParam?: string
}

export type ResourceDefinition = {
  code?: string
  table?: string
  id?: string
  tenantColumn?: string
  kind?: string
  page?: {
    type?: string
    readOnly?: boolean
    tree?: { resource?: string; labelProp?: string; valueProp?: string; parentProp?: string }
    table?: { resource?: string; linkProp?: string }
    [key: string]: unknown
  }
  join?: JoinDef
  permissions?: { read?: string; create?: string; update?: string; delete?: string; [key: string]: unknown }
  menu?: Record<string, unknown>
  option?: {
    column?: ColumnDef[]
    base?: Record<string, unknown>
    split?: Record<string, unknown>
    [key: string]: unknown
  }
  [key: string]: unknown
}

const identifier = /^[a-zA-Z_][a-zA-Z0-9_]*$/

function paramsOf(query: URLSearchParams | Record<string, unknown> | undefined) {
  if (query instanceof URLSearchParams) {
    return (key: string) => query.get(key)
  }
  const record = query ?? {}
  return (key: string) => {
    const value = record[key]
    if (value === undefined || value === null || value === '') return null
    if (Array.isArray(value)) return value.join(',')
    return String(value)
  }
}

function columnsOf(definition: ResourceDefinition) {
  const columns = definition.option?.column ?? []
  return columns.map(column => ({
    ...column,
    column: column.storage?.column ?? column.prop,
  })).filter(column => identifier.test(column.column) && identifier.test(column.prop))
}

function idColumnOf(definition: ResourceDefinition) {
  const id = definition.id ?? 'id'
  const column = columnsOf(definition).find(item => item.prop === id || item.column === id)
  return column?.column ?? (identifier.test(id) ? id : 'id')
}

/**
 * 旧 runtime-crud 会对带租户列的业务表自动加租户条件。插件接口也要保留
 * 这条边界，否则管理员切换租户后会看到另一租户的数据。优先使用定义里
 * 显式声明的 tenantColumn，其次从白名单列推导 tenantId / tenant_id。
 */
export function tenantColumnOf(definition: ResourceDefinition) {
  if (typeof definition.tenantColumn === 'string' && identifier.test(definition.tenantColumn)) {
    return definition.tenantColumn
  }
  const column = columnsOf(definition).find(item =>
    item.prop === 'tenantId' || item.prop === 'tenant_id' || item.column === 'tenant_id' || item.column === 'tenantId')
  return column?.column
}

async function tableExists(db: Database, table: string) {
  if (!identifier.test(table)) { return false }
  try { await db.query(`SELECT 1 FROM ${table} LIMIT 0`); return true } catch { return false }
}

async function hasColumn(db: Database, table: string, column: string) {
  if (!identifier.test(column)) { return false }
  try { await db.query(`SELECT ${column} FROM ${table} LIMIT 0`); return true } catch { return false }
}

function valueOf(column: ColumnDef, raw: unknown) {
  if (raw === undefined) { return undefined }
  const required = column.rules?.some(rule => rule.required)
  if (required && (raw === null || raw === '')) { throw new DataError(`${column.label ?? column.prop}不能为空`) }
  if (raw === null || raw === '') { return column.storage?.nullable === false ? (column.type === 'number' ? 0 : '') : null }
  switch (column.storage?.type ?? column.type) {
    case 'long': case 'number': case 'inputNumber': {
      const value = Number(raw)
      if (!Number.isFinite(value)) { throw new DataError(`${column.label ?? column.prop}必须是数字`) }
      return value
    }
    case 'decimal': {
      const value = Number(raw)
      if (!Number.isFinite(value)) { throw new DataError(`${column.label ?? column.prop}必须是数字`) }
      return value
    }
    case 'boolean': return raw === true || raw === 'true' || raw === 1 || raw === '1' ? 1 : 0
    case 'json': {
      if (typeof raw === 'string') {
        try { return JSON.stringify(JSON.parse(raw)) } catch { throw new DataError(`${column.label ?? column.prop}必须是有效 JSON`) }
      }
      try { return JSON.stringify(raw) } catch { throw new DataError(`${column.label ?? column.prop}无法序列化为 JSON`) }
    }
    default: return String(raw)
  }
}

export class DataError extends Error {}

/** 资源权限判定：空权限码始终拒绝，即使管理员也不能绕过；未配置时写操作退回仅管理员。 */
export function canPerform(principal: Principal | undefined, definition: ResourceDefinition,
  action: 'read' | 'create' | 'update' | 'delete') {
  const code = definition.permissions?.[action]
  if (code === '') { return false }
  if (!principal) { return action === 'read' && !code }
  if (principal.role === 'admin') { return true }
  if (typeof code === 'string' && code.length > 0) {
    return principal.actions?.includes(code) === true
  }
  if (action === 'read') { return true }
  return false
}

function assertTenant(tenant: string | undefined) {
  if (!tenant) { throw new DataError('缺少租户身份') }
}

function joinOf(definition: ResourceDefinition) {
  const join = definition.join
  if (!join || typeof join !== 'object') { return undefined }
  if (!identifier.test(join.table) || !identifier.test(join.onColumn) || !identifier.test(join.joinColumn)) {
    return undefined
  }
  if (join.tenantColumn !== undefined && !identifier.test(join.tenantColumn)) { return undefined }
  if (join.departmentColumn !== undefined && !identifier.test(join.departmentColumn)) { return undefined }
  return join
}

function fromClause(definition: ResourceDefinition, table: string, query: ReturnType<typeof paramsOf>) {
  const join = joinOf(definition)
  const tenantColumn = tenantColumnOf(definition)
  if (!join || !join.departmentColumn) { return { from: `${table} t`, join: undefined } }
  const department = query(join.departmentParam ?? 'departmentId')
  if (!department) { return { from: `${table} t`, join: undefined } }
  const conditions = [`j.${join.joinColumn}=t.${join.onColumn}`]
  if (join.tenantColumn && tenantColumn) {
    conditions.push(`j.${join.tenantColumn}=t.${tenantColumn}`)
  }
  return { from: `${table} t JOIN ${join.table} j ON ${conditions.join(' AND ')}`, join }
}

async function whereClause(db: Database, definition: ResourceDefinition, table: string, query: ReturnType<typeof paramsOf>, tenant?: string) {
  const columns = columnsOf(definition)
  const where: string[] = []
  const params: (string | number | null)[] = []
  const tenantColumn = tenantColumnOf(definition)
  if (tenantColumn && tenant !== undefined) {
    where.push(`t.${tenantColumn}=?`)
    params.push(tenant)
  }
  for (const [key, value] of Object.entries(definition.option?.base ?? {})) {
    if (!identifier.test(key) || (typeof value !== 'string' && typeof value !== 'number')) { continue }
    where.push(`t.${key}=?`)
    params.push(value)
  }
  if (!Object.hasOwn(definition.option?.base ?? {}, 'deleted') && await hasColumn(db, table, 'deleted')) {
    where.push('t.deleted=0')
  }
  const join = joinOf(definition)
  if (join && join.departmentColumn) {
    const param = join.departmentParam ?? 'departmentId'
    const department = query(param)
    if (department !== null && department !== '') {
      where.push(`j.${join.departmentColumn}=?`)
      params.push(department)
    }
  }
  for (const column of columns) {
    const value = query(column.prop)
    if (value === null || value === '') { continue }
    const operator = column.searchOperator ?? ''
    if (operator === 'like') {
      where.push(`t.${column.column} LIKE ? ESCAPE '!'`)
      params.push(`%${value.replace(/[!_%]/g, match => `!${match}`)}%`)
    } else if (operator === 'gte') {
      where.push(`t.${column.column}>=?`)
      params.push(valueOf(column, value) as string | number)
    } else if (operator === 'lte') {
      where.push(`t.${column.column}<=?`)
      params.push(valueOf(column, value) as string | number)
    } else if (operator === 'in') {
      const items = value.split(',').map(item => item.trim()).filter(Boolean)
      if (!items.length) { continue }
      where.push(`t.${column.column} IN (${items.map(() => '?').join(',')})`)
      params.push(...items.map(item => valueOf(column, item) as string | number))
    } else {
      where.push(`t.${column.column}=?`)
      params.push(valueOf(column, value) as string | number)
    }
  }
  return { where, params }
}

export async function listData(db: Database, definition: ResourceDefinition,
  queryInput: URLSearchParams | Record<string, unknown> | undefined, tenant?: string) {
  const table = definition.table ?? ''
  if (!identifier.test(table) || !await tableExists(db, table)) {
    throw new DataError('资源表尚未创建，请先迁入或建表')
  }
  assertTenant(tenant)
  const query = paramsOf(queryInput)
  const columns = columnsOf(definition)
  const pageNo = Math.max(1, Number(query('pageNo') ?? 1) || 1)
  const pageSize = Math.min(500, Math.max(1, Number(query('pageSize') ?? 20) || 20))
  const { from } = fromClause(definition, table, query)
  const { where, params } = await whereClause(db, definition, table, query, tenant)
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const select = columns.map(column => `t.${column.column} AS "${column.prop}"`).join(',') || '*'
  const [count] = await db.query<{ total: string | number }>(
    `SELECT COUNT(*) AS total FROM ${from} ${clause}`, params)
  const rows = await db.query<Record<string, unknown>>(
    `SELECT ${select} FROM ${from} ${clause} ORDER BY t.${idColumnOf(definition)} DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (pageNo - 1) * pageSize],
  )
  return { total: Number(count?.total ?? rows.length), list: rows, columns: columns.filter(column => column.display !== false) }
}

export async function getData(db: Database, definition: ResourceDefinition, id: string | number, tenant?: string) {
  const table = definition.table ?? ''
  if (!identifier.test(table) || !await tableExists(db, table)) {
    throw new DataError('资源表尚未创建，请先迁入或建表')
  }
  assertTenant(tenant)
  const columns = columnsOf(definition)
  const select = columns.map(column => `t.${column.column} AS "${column.prop}"`).join(',') || '*'
  const active = await hasColumn(db, table, 'deleted') ? ' AND t.deleted=0' : ''
  const tenantColumn = tenantColumnOf(definition)
  const tenantClause = tenantColumn ? ` AND t.${tenantColumn}=?` : ''
  const rows = await db.query<Record<string, unknown>>(
    `SELECT ${select} FROM ${table} t WHERE t.${idColumnOf(definition)}=?${active}${tenantClause} LIMIT 1`,
    [id, ...(tenantColumn ? [tenant as string] : [])],
  )
  return rows[0]
}

function defaultsOf(db: Database, definition: ResourceDefinition, body: Record<string, unknown>, tenant: string, principal?: Principal) {
  const values: Record<string, string | number | null> = {}
  for (const column of columnsOf(definition)) {
    if (column.storage?.create === false || column.storage?.generate) { continue }
    let raw = body[column.prop]
    if (raw === undefined) {
      if (column.storage?.defaultFrom === 'now') raw = new Date().toISOString()
      else if (column.storage?.defaultFrom === 'userId') raw = principal?.user ?? ''
      else if (column.storage?.defaultFrom === 'visitTenantId') raw = tenant
      else if (column.storage?.default !== undefined) raw = column.storage.default
    }
    const value = valueOf(column, raw)
    if (value !== undefined) { values[column.column] = value }
  }
  return values
}

export async function createData(db: Database, definition: ResourceDefinition,
  body: Record<string, unknown>, tenant?: string, principal?: Principal) {
  const table = definition.table ?? ''
  if (!identifier.test(table) || !await tableExists(db, table)) {
    throw new DataError('资源表尚未创建，请先迁入或建表')
  }
  assertTenant(tenant)
  const values = defaultsOf(db, definition, body, tenant as string, principal)
  const tenantColumn = tenantColumnOf(definition)
  if (tenantColumn && values[tenantColumn] === undefined) { values[tenantColumn] = tenant as string }
  if (definition.option?.base) {
    for (const [key, value] of Object.entries(definition.option.base)) {
      if (!identifier.test(key) || (typeof value !== 'string' && typeof value !== 'number')) { continue }
      if (values[key] === undefined) { values[key] = value }
    }
  }
  if (await hasColumn(db, table, 'create_time') && values.create_time === undefined) {
    values.create_time = new Date().toISOString()
  }
  if (await hasColumn(db, table, 'update_time') && values.update_time === undefined) {
    values.update_time = values.create_time ?? new Date().toISOString()
  }
  if (await hasColumn(db, table, 'deleted')) { values.deleted = 0 }
  const keys = Object.keys(values)
  if (!keys.length) { throw new DataError('没有可写入的字段') }
  const [row] = await db.query<Record<string, unknown>>(
    `INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')}) RETURNING ${idColumnOf(definition)} AS id`,
    keys.map(key => values[key] as string | number | null),
  )
  return row ?? true
}

export async function updateData(db: Database, definition: ResourceDefinition,
  body: Record<string, unknown>, tenant?: string, _principal?: Principal) {
  const table = definition.table ?? ''
  if (!identifier.test(table) || !await tableExists(db, table)) {
    throw new DataError('资源表尚未创建，请先迁入或建表')
  }
  assertTenant(tenant)
  const idProp = definition.id ?? 'id'
  const id = body[idProp]
  if (id === undefined || id === null || id === '') { throw new DataError('缺少记录编号') }
  const values: Record<string, string | number | null> = {}
  for (const column of columnsOf(definition)) {
    if (column.prop === idProp || column.storage?.update === false || column.storage?.generate) { continue }
    const value = valueOf(column, body[column.prop])
    if (value !== undefined) { values[column.column] = value }
  }
  if (await hasColumn(db, table, 'update_time')) { values.update_time = new Date().toISOString() }
  const keys = Object.keys(values)
  if (!keys.length) { throw new DataError('没有可更新的字段') }
  const active = await hasColumn(db, table, 'deleted') ? ' AND deleted=0' : ''
  const tenantColumn = tenantColumnOf(definition)
  const tenantClause = tenantColumn ? ` AND ${tenantColumn}=?` : ''
  const rows = await db.query<Record<string, unknown>>(
    `UPDATE ${table} SET ${keys.map(key => `${key}=?`).join(',')} WHERE ${idColumnOf(definition)}=?${active}${tenantClause} RETURNING ${idColumnOf(definition)} AS id`,
    [...keys.map(key => values[key] as string | number | null), id as string | number, ...(tenantColumn ? [tenant as string] : [])],
  )
  if (!rows.length) { throw new DataError('记录不存在或已删除') }
  return true
}

export async function deleteData(db: Database, definition: ResourceDefinition, id: string | number, tenant?: string) {
  const table = definition.table ?? ''
  if (!identifier.test(table) || !await tableExists(db, table)) {
    throw new DataError('资源表尚未创建，请先迁入或建表')
  }
  assertTenant(tenant)
  const soft = await hasColumn(db, table, 'deleted')
  const tenantColumn = tenantColumnOf(definition)
  const tenantClause = tenantColumn ? ` AND ${tenantColumn}=?` : ''
  const sql = soft
    ? `UPDATE ${table} SET deleted=1 WHERE ${idColumnOf(definition)}=?${tenantClause} RETURNING ${idColumnOf(definition)} AS id`
    : `DELETE FROM ${table} WHERE ${idColumnOf(definition)}=?${tenantClause} RETURNING ${idColumnOf(definition)} AS id`
  const rows = await db.query<Record<string, unknown>>(sql, [id, ...(tenantColumn ? [tenant as string] : [])])
  if (!rows.length) { throw new DataError('记录不存在或已删除') }
  return true
}
