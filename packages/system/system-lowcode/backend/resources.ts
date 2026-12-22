import type { Database } from '@zjarlin/plugin-sdk/backend'
import type { ResourceDefinition } from './data.ts'
import { builtinResources } from './builtin.ts'
import { actionDefinitionErrors } from '../shared/actions.ts'

const codePattern = /^[a-z][a-z0-9_]{1,63}$/
const tablePattern = /^[a-z][a-z0-9_]{2,63}$/
const propPattern = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/
const identifier = /^[a-zA-Z_][a-zA-Z0-9_]*$/
const forbidden = /^(sqlite_|studio_|std_|system_|runtime_|lowcode_)/i

export class ResourceError extends Error {}

export type ResourceSummary = {
  code: string
  name: string
  definition: ResourceDefinition
  source: 'lowcode' | 'runtime' | 'builtin'
}

type ColumnInput = { prop: string; label: string; type: string; required?: boolean; search?: boolean }
type CreateInput = { code: string; name: string; table: string; columns: ColumnInput[] }

const columnTypes: Record<string, string> = {
  input: 'TEXT', textarea: 'TEXT', string: 'TEXT',
  number: 'INTEGER', long: 'INTEGER', boolean: 'INTEGER',
  datetime: 'TEXT', json: 'TEXT', decimal: 'REAL',
}

const storageTypeOf = (type?: string) => {
  if (type === 'number' || type === 'long' || type === 'inputNumber') return 'long'
  if (type === 'decimal') return 'decimal'
  if (type === 'boolean' || type === 'switch') return 'boolean'
  if (type === 'json') return 'json'
  if (type === 'datetime' || type === 'date' || type === 'time') return 'datetime'
  return 'string'
}

function snake(prop: string) {
  return prop.replace(/[A-Z]/g, match => `_${match.toLowerCase()}`).replace(/^_/, '')
}

function camel(name: string) {
  return name.replace(/_([a-z])/g, (_match, letter: string) => letter.toUpperCase())
}

function validateSimpleInput(input: unknown): CreateInput {
  if (!input || typeof input !== 'object') { throw new ResourceError('请提交资源标识、名称、数据表与字段') }
  const body = input as Record<string, unknown>
  const code = typeof body.code === 'string' ? body.code.trim() : ''
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const table = typeof body.table === 'string' ? body.table.trim() : ''
  const columns = Array.isArray(body.columns) ? body.columns as ColumnInput[] : []
  if (!codePattern.test(code)) { throw new ResourceError('资源标识需以小写字母开头，只能包含小写字母、数字和下划线') }
  if (!name || name.length > 64) { throw new ResourceError('资源名称必填且不超过 64 字') }
  if (!tablePattern.test(table) || forbidden.test(table)) { throw new ResourceError('数据表名需为小写字母开头的标识，且不能使用平台保留前缀') }
  if (!columns.length || columns.length > 50) { throw new ResourceError('字段数量需在 1 到 50 之间') }
  const seen = new Set<string>()
  for (const column of columns) {
    if (!column || !propPattern.test(column.prop)) { throw new ResourceError(`字段标识 ${column?.prop ?? ''} 不合法`) }
    if (seen.has(column.prop)) { throw new ResourceError(`字段标识 ${column.prop} 重复`) }
    seen.add(column.prop)
    if (!column.label || column.label.length > 64) { throw new ResourceError(`字段 ${column.prop} 的名称必填且不超过 64 字`) }
    if (!columnTypes[column.type]) { throw new ResourceError(`字段 ${column.prop} 的类型不受支持`) }
  }
  return { code, name, table, columns }
}

export function buildDefinition(input: CreateInput): ResourceDefinition {
  return {
    id: 'id', code: input.code, table: input.table,
    menu: { name: input.name, visible: true },
    option: {
      base: { deleted: 0 },
      column: [
        { prop: 'id', type: 'input', label: '编号', addDisplay: false, display: false, storage: { type: 'long', column: 'id', create: false, update: false, generate: true } },
        ...input.columns.map(column => ({
          prop: column.prop,
          label: column.label,
          type: column.type,
          search: column.search === true,
          ...(column.search === true && (column.type === 'input' || column.type === 'string') ? { searchOperator: 'like' } : {}),
          ...(column.required === true ? { rules: [{ required: true, message: `${column.label}不能为空`, trigger: 'blur' }] } : {}),
          storage: {
            type: storageTypeOf(column.type),
            column: snake(column.prop),
            ...(column.type === 'decimal' ? { precision: 18, scale: 4 } : {}),
            nullable: column.required !== true,
            create: true,
            update: true,
          },
        })),
      ],
    },
  }
}

/** 校验并规范化一份完整元数据定义；未知字段原样保留，满足“打开看一眼再保存不产生 diff”。 */
export function validateDefinition(code: string, input: unknown): ResourceDefinition {
  if (!codePattern.test(code)) { throw new ResourceError('资源标识不合法') }
  if (!input || typeof input !== 'object' || Array.isArray(input)) { throw new ResourceError('definition 必须是对象') }
  const definition = structuredClone(input) as ResourceDefinition
  if (definition.code !== undefined && definition.code !== code) {
    throw new ResourceError('definition.code 与资源标识不一致')
  }
  definition.code = code
  if (definition.tenantColumn === '' || definition.tenantColumn === null) { delete definition.tenantColumn }
  const table = definition.table
  if (table !== undefined && table !== '') {
    if (typeof table !== 'string' || !tablePattern.test(table)) {
      throw new ResourceError('资源定义的数据表名不合法')
    }
  }
  const page = definition.page
  const hasPage = page !== undefined && page !== null && typeof page === 'object'
  if (!table && !hasPage) { throw new ResourceError('资源定义必须包含数据表或页面配置') }
  const columns = definition.option?.column
  if (columns !== undefined) {
    if (!Array.isArray(columns)) { throw new ResourceError('option.column 必须是数组') }
    if (table && columns.length === 0) { throw new ResourceError('数据资源必须包含字段列') }
    if (columns.length > 100) { throw new ResourceError('字段数量不能超过 100') }
    const props = new Set<string>()
    const dbColumns = new Set<string>()
    for (const column of columns) {
      if (!column || typeof column !== 'object') { throw new ResourceError('字段定义必须是对象') }
      if (!propPattern.test(column.prop)) { throw new ResourceError(`字段标识 ${column?.prop ?? ''} 不合法`) }
      if (props.has(column.prop)) { throw new ResourceError(`字段标识 ${column.prop} 重复`) }
      props.add(column.prop)
      const dbColumn = column.storage?.column ?? column.prop
      if (!identifier.test(dbColumn)) { throw new ResourceError(`物理列名 ${dbColumn} 不合法`) }
      if (dbColumns.has(dbColumn)) { throw new ResourceError(`物理列 ${dbColumn} 重复`) }
      dbColumns.add(dbColumn)
    }
  }
  if (definition.permissions !== undefined) {
    if (!definition.permissions || typeof definition.permissions !== 'object' || Array.isArray(definition.permissions)) {
      throw new ResourceError('permissions 必须是对象')
    }
  }
  if (definition.actions !== undefined) {
    const problem = actionDefinitionErrors(definition.actions)[0]
    if (problem) throw new ResourceError(problem)
  }
  if (definition.menu !== undefined && (typeof definition.menu !== 'object' || definition.menu === null || Array.isArray(definition.menu))) {
    throw new ResourceError('menu 必须是对象')
  }
  if (hasPage) {
    const pageType = page.type
    if (pageType !== undefined && pageType !== 'crud' && pageType !== 'tree-table') {
      throw new ResourceError('页面类型只支持 crud 或 tree-table')
    }
    if (pageType === 'tree-table') {
      const treeResource = page.tree?.resource
      const tableResource = page.table?.resource
      if (typeof treeResource !== 'string' || !codePattern.test(treeResource)) {
        throw new ResourceError('tree-table 页面必须指定 tree.resource')
      }
      if (tableResource !== undefined && (typeof tableResource !== 'string' || !codePattern.test(tableResource))) {
        throw new ResourceError('tree-table 页面的 table.resource 不合法')
      }
    }
  }
  return definition
}

async function isSqlite(db: Database) {
  try { await db.query('SELECT 1 FROM sqlite_master LIMIT 0'); return true } catch { return false }
}

async function tableExists(db: Database, table: string) {
  if (!identifier.test(table)) { return false }
  try { await db.query(`SELECT 1 FROM ${table} LIMIT 0`); return true } catch { return false }
}

async function createTable(db: Database, table: string, definition: ResourceDefinition) {
  const sqlite = await isSqlite(db)
  const idColumn = sqlite ? 'INTEGER PRIMARY KEY AUTOINCREMENT' : 'BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY'
  const columns = definition.option?.column ?? []
  const fields = columns
    .filter(column => column.prop !== (definition.id ?? 'id'))
    .map(column => {
      const name = column.storage?.column ?? snake(column.prop)
      const type = column.storage?.type === 'long' ? (sqlite ? 'INTEGER' : 'BIGINT')
        : column.storage?.type === 'boolean' ? 'INTEGER'
          : column.storage?.type === 'decimal' ? (sqlite ? 'REAL' : 'NUMERIC')
            : column.storage?.type === 'json' ? (sqlite ? 'TEXT' : 'JSONB')
              : column.storage?.type === 'datetime' ? 'TEXT' : 'TEXT'
      return `${name} ${type}`
    })
  await db.query(`CREATE TABLE ${table}(
    id ${idColumn}, ${fields.length ? fields.join(',') + ',' : ''}
    deleted INTEGER NOT NULL DEFAULT 0, create_time TEXT, update_time TEXT)`)
}

/** 写入完整元数据（可由数据库内省、编辑器保存或复制内置/宿主元数据得到）。 */
export async function createMetadataResource(db: Database, input: unknown) {
  if (!input || typeof input !== 'object') { throw new ResourceError('请提交资源标识和完整定义') }
  const body = input as Record<string, unknown>
  const rawDefinition = body.definition
  const code = typeof body.code === 'string' ? body.code.trim()
    : (rawDefinition && typeof rawDefinition === 'object' ? String((rawDefinition as Record<string, unknown>).code ?? '') : '')
  const definition = validateDefinition(code, rawDefinition)
  const [existing] = await db.query<{ code: string }>('SELECT code FROM std_lowcode_resource WHERE code=?', [code])
  if (existing) { throw new ResourceError('资源标识已存在') }
  const table = definition.table
  if (table && body.createTable === true) {
    if (forbidden.test(table)) { throw new ResourceError('数据表名不能使用平台保留前缀') }
    if (await tableExists(db, table)) { throw new ResourceError('目标数据表已存在') }
    await createTable(db, table, definition)
  } else if (table && !await tableExists(db, table)) {
    throw new ResourceError('数据表不存在，请先建表或勾选同时建表')
  }
  await db.query('INSERT INTO std_lowcode_resource(code,definition) VALUES(?,?)', [code, JSON.stringify(definition)])
  return { code, ...(table ? { table } : {}), definition }
}

export async function createResource(db: Database, input: unknown) {
  if (input && typeof input === 'object' && 'definition' in (input as Record<string, unknown>)) {
    return createMetadataResource(db, input)
  }
  const data = validateSimpleInput(input)
  const [existing] = await db.query<{ code: string }>('SELECT code FROM std_lowcode_resource WHERE code=?', [data.code])
  if (existing) { throw new ResourceError('资源标识已存在') }
  if (await tableExists(db, data.table)) { throw new ResourceError('目标数据表已存在，请换一个表名或直接在资源定义里引用') }
  const definition = buildDefinition(data)
  await createTable(db, data.table, definition)
  try {
    await db.query('INSERT INTO std_lowcode_resource(code,definition) VALUES(?,?)', [data.code, JSON.stringify(definition)])
  } catch (error) {
    await db.query(`DROP TABLE IF EXISTS ${data.table}`).catch(() => undefined)
    throw error
  }
  return { code: data.code, table: data.table, definition }
}

export async function updateResource(db: Database, code: string, input: unknown) {
  if (!codePattern.test(code)) { throw new ResourceError('资源标识不合法') }
  const definition = validateDefinition(code, (input as Record<string, unknown> | null)?.definition)
  const rows = await db.query<{ code: string }>(
    'UPDATE std_lowcode_resource SET definition=? WHERE code=? RETURNING code',
    [JSON.stringify(definition), code])
  if (!rows.length) { throw new ResourceError('资源不存在（内置/宿主元数据请先复制为低代码元数据）') }
  return { code, definition }
}

export async function deleteResource(db: Database, code: string) {
  if (!codePattern.test(code)) { throw new ResourceError('资源标识不合法') }
  const rows = await db.query<{ code: string }>('DELETE FROM std_lowcode_resource WHERE code=? RETURNING code', [code])
  if (!rows.length) { throw new ResourceError('资源不存在') }
  return { code, tableKept: true }
}

export async function listResources(db: Database): Promise<ResourceSummary[]> {
  const result: ResourceSummary[] = []
  try {
    const rows = await db.query<{ code: string; definition: string }>(
      'SELECT code,definition FROM std_lowcode_resource ORDER BY code')
    result.push(...rows.map(row => {
      const definition = JSON.parse(row.definition) as ResourceDefinition
      return {
        code: row.code,
        name: definition.menu?.name as string ?? definition.option?.title as string ?? definition.code ?? row.code,
        definition,
        source: 'lowcode' as const,
      }
    }))
  } catch { /* host may not have lowcode tables yet */ }
  const known = new Set(result.map(item => item.code))
  for (const item of builtinResources) {
    if (!known.has(item.code)) {
      result.push({ ...item, definition: structuredClone(item.definition) })
      known.add(item.code)
    }
  }
  try {
    const rows = await db.query<{ code: string; definition: string }>(
      "SELECT code,definition FROM runtime_resource WHERE code LIKE 'system_%' ORDER BY code")
    result.push(...rows.filter(row => !known.has(row.code)).map(row => {
      const definition = JSON.parse(row.definition) as ResourceDefinition
      return {
        code: row.code,
        name: definition.menu?.name as string ?? definition.option?.title as string ?? row.code,
        definition,
        source: 'runtime' as const,
      }
    }))
  } catch { /* runtime metadata is optional for standalone plugin development */ }
  return result
}

/** 当前编码是否同时登记在宿主运行期目录；低代码迁移过来的宿主资源仍保留这条来源。 */
export async function hasRuntimeRecord(db: Database, code: string): Promise<boolean> {
  if (!codePattern.test(code)) return false
  try {
    const rows = await db.query<{ code: string }>('SELECT code FROM runtime_resource WHERE code=?', [code])
    return rows.length > 0
  } catch {
    return false
  }
}

/** 资源来源决定 CRUD 走插件自有表还是宿主 RuntimeCrud。 */
export async function sourceOf(db: Database, code: string): Promise<ResourceSummary['source'] | undefined> {
  if (!codePattern.test(code)) return undefined
  try {
    const rows = await db.query<{ code: string }>('SELECT code FROM std_lowcode_resource WHERE code=?', [code])
    if (rows.length) return 'lowcode'
  } catch { /* optional table */ }
  if (builtinResources.some(item => item.code === code)) return 'builtin'
  try {
    const rows = await db.query<{ code: string }>('SELECT code FROM runtime_resource WHERE code=?', [code])
    if (rows.length) return 'runtime'
  } catch { /* optional table */ }
  return undefined
}

export async function definitionOf(db: Database, code: string): Promise<ResourceDefinition | undefined> {
  if (!codePattern.test(code)) { return undefined }
  try {
    const [row] = await db.query<{ definition: string }>('SELECT definition FROM std_lowcode_resource WHERE code=?', [code])
    if (row) { return JSON.parse(row.definition) as ResourceDefinition }
  } catch { /* optional table */ }
  const builtin = builtinResources.find(item => item.code === code)
  if (builtin) { return structuredClone(builtin.definition) }
  try {
    const [runtime] = await db.query<{ definition: string }>(
      'SELECT definition FROM runtime_resource WHERE code=?', [code])
    return runtime ? JSON.parse(runtime.definition) as ResourceDefinition : undefined
  } catch {
    return undefined
  }
}

type IntrospectColumn = {
  name: string
  type: string
  nullable: boolean
  defaultValue: string | null
  primary: boolean
}

export type RegistrationDraft = {
  code: string
  definition: ResourceDefinition
  schema: { table: string; columns: IntrospectColumn[] }
  excluded: { column: string; reason: string }[]
  problems: { severity: 'error' | 'warning' | 'info'; code: string; message: string; column?: string }[]
}

function fieldTypeOf(rawType: string) {
  const type = rawType.toLowerCase()
  if (type.includes('int')) return 'long'
  if (type.includes('bool')) return 'boolean'
  if (type.includes('dec') || type.includes('num') || type.includes('real') || type.includes('double') || type.includes('float')) return 'decimal'
  if (type.includes('json')) return 'json'
  if (type.includes('date') || type.includes('time')) return 'datetime'
  return 'string'
}

const auditExcluded: Record<string, string> = {
  tenant_id: '租户列由服务端按登录主体自动过滤和写入',
  tenant: '租户列由服务端按登录主体自动过滤和写入',
  deleted: '软删除标记由服务端维护',
  creator: '审计字段由服务端写入当前用户',
  updater: '审计字段由服务端写入当前用户',
  create_time: '创建时间由服务端写入',
  update_time: '更新时间由服务端写入',
}

/** 数据库表结构内省 → 元数据登记草案。不写库，不替用户决定菜单/查询等产品字段。 */
export async function introspectTable(db: Database, rawTable: string, rawCode?: string): Promise<RegistrationDraft> {
  const table = rawTable.trim()
  if (!tablePattern.test(table)) { throw new ResourceError('数据表名不合法') }
  const code = (rawCode?.trim() || table).toLowerCase()
  if (!codePattern.test(code)) { throw new ResourceError('资源标识不合法') }
  let columns: IntrospectColumn[] = []
  const sqlite = await isSqlite(db)
  try {
    if (sqlite) {
      const rows = await db.query<{ name: string; type: string; notnull: number; dflt_value: string | null; pk: number }>(
        `PRAGMA table_info(${table})`)
      columns = rows.map(row => ({
        name: row.name,
        type: row.type || 'TEXT',
        nullable: !row.notnull,
        defaultValue: row.dflt_value,
        primary: !!row.pk,
      }))
    } else {
      const rows = await db.query<{ column_name: string; data_type: string; is_nullable: string; column_default: string | null; is_generated?: string }>(
        `SELECT column_name,data_type,is_nullable,column_default,is_generated
         FROM information_schema.columns WHERE table_schema='public' AND table_name=? ORDER BY ordinal_position`, [table])
      const keys = await db.query<{ column_name: string }>(
        `SELECT kcu.column_name FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu
           ON tc.constraint_name=kcu.constraint_name AND tc.table_schema=kcu.table_schema
         WHERE tc.table_schema='public' AND tc.table_name=? AND tc.constraint_type='PRIMARY KEY'`, [table])
      const primary = new Set(keys.map(row => row.column_name))
      columns = rows.filter(row => row.is_generated !== 'ALWAYS' && row.is_generated !== 'YES').map(row => ({
        name: row.column_name,
        type: row.data_type,
        nullable: row.is_nullable === 'YES',
        defaultValue: row.column_default,
        primary: primary.has(row.column_name),
      }))
    }
  } catch { columns = [] }
  const problems: RegistrationDraft['problems'] = []
  const excluded: RegistrationDraft['excluded'] = []
  const fields = []
  let tenantColumn: string | undefined
  for (const column of columns) {
    if (column.name === 'tenant_id' || column.name === 'tenant') { tenantColumn = column.name }
    const reason = auditExcluded[column.name]
    if (reason) { excluded.push({ column: column.name, reason }); continue }
    const storageType = fieldTypeOf(column.type)
    if (column.name === 'id' && column.primary) {
      fields.push({
        prop: 'id', label: '编号', type: 'input', display: false,
        storage: { column: 'id', type: storageType, create: false, update: false, generate: true, nullable: false },
      })
      continue
    }
    fields.push({
      prop: camel(column.name),
      label: column.name,
      type: storageType === 'long' ? 'number' : storageType === 'boolean' ? 'switch' : storageType === 'datetime' ? 'datetime' : 'input',
      ...(!column.nullable && column.defaultValue === null ? { rules: [{ required: true, message: `${column.name} 不能为空` }] } : {}),
      storage: {
        column: column.name,
        type: storageType,
        nullable: column.nullable,
        create: !column.primary,
        update: !column.primary,
        ...(column.primary ? { generate: true } : {}),
      },
    })
  }
  if (!columns.length) {
    problems.push({ severity: 'error', code: 'table-missing', message: `数据表 ${table} 不存在或暂无可读列`, column: table })
  }
  const primary = columns.filter(column => column.primary)
  if (columns.length && primary.length === 0) {
    problems.push({ severity: 'error', code: 'key-missing', message: '表没有主键，运行期 CRUD 无法定位记录' })
  }
  if (primary.length > 1) {
    problems.push({ severity: 'error', code: 'key-composite', message: '暂不支持复合主键表' })
  }
  if (tenantColumn) {
    problems.push({ severity: 'info', code: 'tenant-column', message: `已识别租户列 ${tenantColumn}，将按登录主体强制过滤` })
  }
  if (excluded.length) {
    problems.push({ severity: 'info', code: 'excluded-columns', message: `已排除 ${excluded.length} 个系统/审计列` })
  }
  const id = primary.length === 1 ? (primary[0]!.name === 'id' ? 'id' : camel(primary[0]!.name)) : fields[0]?.prop ?? 'id'
  const definition: ResourceDefinition = {
    code,
    table,
    id,
    ...(tenantColumn ? { tenantColumn } : {}),
    permissions: { read: `${code}:read`, create: `${code}:create`, update: `${code}:update`, delete: `${code}:delete` },
    menu: { name: table, path: code, parentPath: '', icon: 'grid', sort: 0, visible: true },
    option: { title: table, rowKey: id, column: fields },
  }
  return {
    code,
    definition,
    schema: { table, columns },
    excluded,
    problems,
  }
}
