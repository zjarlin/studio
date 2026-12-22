import type { LowCodeColumn, LowCodeDefinition, LowCodeResourceSummary } from '@zjarlin/plugin-sdk/frontend'
import { actionDefinitionErrors } from '../shared/actions.ts'

export type DefinitionProblem = {
  severity: 'error' | 'warning'
  code: string
  message: string
}

const codePattern = /^[a-z][a-z0-9_]{1,63}$/
const tablePattern = /^[a-z][a-z0-9_]{2,63}$/
const identifier = /^[a-zA-Z_][a-zA-Z0-9_]*$/
const forbidden = /^(sqlite_|studio_|std_|system_|runtime_|lowcode_)/i

export function emptyDefinition(code = ''): LowCodeDefinition {
  return {
    code,
    table: '',
    id: 'id',
    permissions: { read: '', create: '', update: '', delete: '' },
    menu: { name: '', path: '', parentPath: '', icon: 'grid', sort: 0, visible: true },
    page: { type: 'crud', title: '' },
    option: { title: '', rowKey: 'id', column: [] },
  }
}

export function parseDefinition(text: string): { doc: LowCodeDefinition | null; error: '' | 'syntax' | 'shape' } {
  if (!text.trim()) return { doc: null, error: '' }
  let value: unknown
  try { value = JSON.parse(text) } catch { return { doc: null, error: 'syntax' } }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { doc: null, error: 'shape' }
  return { doc: value as LowCodeDefinition, error: '' }
}

/** 规范化：只补齐编辑需要的容器，不补空标量，保留未知字段，不修改入参。 */
export function normalizeDefinition(input: unknown, code = ''): LowCodeDefinition {
  const source = (input && typeof input === 'object' && !Array.isArray(input)
    ? structuredClone(input) : {}) as LowCodeDefinition
  const doc = source
  if (!doc.code && code) doc.code = code
  if (doc.tenantColumn === '' || doc.tenantColumn === null) delete doc.tenantColumn
  if (!doc.permissions || typeof doc.permissions !== 'object' || Array.isArray(doc.permissions)) doc.permissions = {}
  if (!doc.menu || typeof doc.menu !== 'object' || Array.isArray(doc.menu)) doc.menu = {}
  if (!doc.option || typeof doc.option !== 'object' || Array.isArray(doc.option)) doc.option = {}
  if (!Array.isArray(doc.option.column)) doc.option.column = []
  doc.option.column = doc.option.column.map(column => {
    if (!column || typeof column !== 'object') return { prop: '' } as LowCodeColumn
    const next = { ...column } as LowCodeColumn
    if (!next.storage || typeof next.storage !== 'object') next.storage = {}
    return next
  })
  if (doc.page !== undefined && (doc.page === null || typeof doc.page !== 'object' || Array.isArray(doc.page))) {
    delete doc.page
  }
  return doc
}


/** 菜单在宿主中的完整路径；绝对路径原样返回，相对路径拼到 parentPath。 */
export function menuFullPath(menu: LowCodeDefinition['menu']): string {
  const path = typeof menu?.path === 'string' ? menu.path.trim() : ''
  if (!path) return ''
  if (path.startsWith('/')) return path
  const parent = typeof menu?.parentPath === 'string' ? menu.parentPath.trim() : ''
  if (!parent) return path
  return `${parent.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}

/** 菜单父目录链的展示文本；多级 parentName 用斜杠连接。 */
export function menuParentLabel(menu: LowCodeDefinition['menu']): string {
  const parent = menu?.parentName
  if (Array.isArray(parent)) return parent.filter((item): item is string => typeof item === 'string').join(' / ')
  return typeof parent === 'string' ? parent : ''
}

export function renameColumnReferences(doc: LowCodeDefinition, previous: string, next: string) {
  const columns = doc.option?.column ?? []
  for (const column of columns) {
    if (column.storage?.column === previous) column.storage = { ...column.storage, column: next }
  }
  if (doc.id === previous) doc.id = next
  if (doc.option?.rowKey === previous) doc.option.rowKey = next
  return doc
}

export function definitionProblems(doc: LowCodeDefinition, code = ''): DefinitionProblem[] {
  const problems: DefinitionProblem[] = []
  const effectiveCode = code || doc.code || ''
  if (!codePattern.test(effectiveCode)) {
    problems.push({ severity: 'error', code: 'code-invalid', message: '资源标识需以小写字母开头，仅含小写字母、数字和下划线' })
  }
  if (doc.code && effectiveCode && doc.code !== effectiveCode) {
    problems.push({ severity: 'error', code: 'code-mismatch', message: 'definition.code 与资源标识不一致' })
  }
  if (doc.table) {
    if (!tablePattern.test(doc.table)) {
      problems.push({ severity: 'error', code: 'table-invalid', message: '数据表名不合法' })
    } else if (forbidden.test(doc.table)) {
      problems.push({ severity: 'warning', code: 'table-reserved', message: '该表使用平台保留前缀，引用可以但不能再用于新建表' })
    }
  }
  const page = doc.page
  const hasPage = page && typeof page === 'object'
  if (!doc.table && !hasPage) {
    problems.push({ severity: 'error', code: 'target-missing', message: '至少需要数据表或页面配置' })
  }
  if (!doc.table && hasPage && page.type !== 'tree-table') {
    problems.push({ severity: 'error', code: 'table-missing', message: 'CRUD 页面必须配置数据表；纯页面元数据仅支持左树右表' })
  }
  if (page?.type === 'tree-table') {
    if (typeof page.tree?.resource !== 'string' || !codePattern.test(page.tree.resource)) {
      problems.push({ severity: 'error', code: 'tree-resource-missing', message: '左树页面必须指定合法的 tree.resource' })
    }
    if (page.table?.resource !== undefined && (typeof page.table.resource !== 'string' || !codePattern.test(page.table.resource))) {
      problems.push({ severity: 'error', code: 'table-resource-invalid', message: '右表 resource 不合法' })
    }
  }
  const columns = doc.option?.column ?? []
  if (doc.table && !columns.length) {
    problems.push({ severity: 'error', code: 'columns-empty', message: '数据资源至少需要一个字段' })
  }
  const props = new Set<string>()
  const dbColumns = new Set<string>()
  for (const [index, column] of columns.entries()) {
    if (!identifier.test(column.prop ?? '')) {
      problems.push({ severity: 'error', code: 'prop-invalid', message: `第 ${index + 1} 个字段标识不合法` })
    } else {
      if (props.has(column.prop)) problems.push({ severity: 'error', code: 'prop-duplicate', message: `字段标识 ${column.prop} 重复` })
      props.add(column.prop)
    }
    const dbColumn = column.storage?.column ?? column.prop
    if (!identifier.test(dbColumn ?? '')) {
      problems.push({ severity: 'error', code: 'column-invalid', message: `字段 ${column.prop ?? index + 1} 的物理列名不合法` })
    } else {
      if (dbColumns.has(dbColumn)) problems.push({ severity: 'error', code: 'column-duplicate', message: `物理列 ${dbColumn} 重复` })
      dbColumns.add(dbColumn)
    }
  }
  if (doc.table && doc.id && !props.has(doc.id)) {
    problems.push({ severity: 'warning', code: 'id-column-missing', message: `主键 ${doc.id} 未出现在字段列表中` })
  }
  const permissions = doc.permissions ?? {}
  for (const key of ['read', 'create', 'update', 'delete'] as const) {
    if (permissions[key] === '') {
      problems.push({ severity: 'warning', code: 'permission-empty', message: `权限点 ${key} 为空串，表示该动作始终拒绝` })
    }
  }
  const menuPath = doc.menu?.path
  if (menuPath && !/^\/?[A-Za-z0-9_/-]+$/.test(menuPath)) {
    problems.push({ severity: 'error', code: 'menu-path-invalid', message: '菜单路径只能包含字母、数字、下划线、短横线和斜杠' })
  }
  if (doc.actions !== undefined) {
    for (const message of actionDefinitionErrors(doc.actions)) {
      problems.push({ severity: 'error', code: 'action-invalid', message })
    }
  }
  return problems
}

/** 在元数据管理页把一个资源复制成新的低代码定义。 */
export function cloneDefinition(item: LowCodeResourceSummary, code: string): LowCodeDefinition {
  const doc = normalizeDefinition(item.definition, code)
  doc.code = code
  return doc
}
