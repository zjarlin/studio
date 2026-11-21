import { isJsonObject, parseJsonText, stripJsonDirectives } from '@zjarlin/json-kit/shared'
import {
  isPlatformError,
  platformError,
  type CallContext,
} from '@zjarlin/platform-http/shared'
import {
  avueRenderTypeOf,
  classifyDbWriteFailure,
  dbFieldTypeOf,
  isDbDialect,
  isDbFieldType,
  isDbIdentifier,
  type DbFieldType,
} from '@zjarlin/platform-db/shared'
import { canonicalDecimal } from './decimal.ts'
import { canonicalLong } from './long.ts'

const SUPER_ADMIN_ROLE = 'super_admin'
const WILDCARD_PERMISSION = '*:*'
const QUERY_DIRECTIVES = new Set(['pageNo', 'pageSize', 'orderBy', 'orderDirection'])

/** 单次参数化查询返回的行与实际影响行数。 */
export interface RuntimeCrudDbQueryResult<R extends object = Record<string, unknown>> {
  readonly rows: R[]
  readonly affected: number
}

/** 同一事务会话内的参数化查询能力。 */
export interface RuntimeCrudDbSession {
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<RuntimeCrudDbQueryResult<R>>
}

/** 运行时 CRUD 消费的最小数据库契约；platform-db 连接可结构化传入。 */
export interface RuntimeCrudDbConnection {
  readonly dialect: string
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<RuntimeCrudDbQueryResult<R>>
  transaction<T>(fn: (session: RuntimeCrudDbSession) => Promise<T>): Promise<T>
}

interface RuntimeField {
  readonly prop: string
  readonly column: string
  readonly type: DbFieldType
  readonly nullable: boolean
  readonly create: boolean
  readonly update: boolean
}

interface RuntimeResourceDefinition {
  readonly code: string
  readonly table: string
  readonly id: string
  readonly idField: RuntimeField
  readonly tenantColumn?: string
  readonly permissions: Readonly<Record<'read' | 'create' | 'update' | 'delete', string>>
  readonly menu: RuntimeResourceMenu
  readonly fields: readonly RuntimeField[]
  readonly option: Record<string, unknown>
}

export interface RuntimeResourceMenu {
  readonly name: string
  readonly path: string
  readonly parent?: string
  readonly icon?: string
  readonly sort: number
  readonly visible: boolean
}

/** 运行时 CRUD 的宿主无关能力契约。 */
export interface RuntimeCrudApi {
  resources(context: CallContext): Promise<unknown>
  metadata(code: string, context: CallContext): Promise<unknown>
  page(code: string, context: CallContext, query: Readonly<Record<string, string>>): Promise<unknown>
  create(code: string, context: CallContext, input: Readonly<Record<string, unknown>>): Promise<unknown>
  update(code: string, context: CallContext, input: Readonly<Record<string, unknown>>): Promise<unknown>
  delete(code: string, context: CallContext, id: string): Promise<unknown>
}

/** 从 runtime_resource 登记表执行受权限与租户约束的 CRUD。 */
export class RuntimeCrud implements RuntimeCrudApi {
  private readonly resourceCache = new Map<string, RuntimeResourceDefinition>()
  private resourceListCache: readonly RuntimeResourceDefinition[] | undefined

  constructor(private readonly db: RuntimeCrudDbConnection) {
    if (!isDbDialect(db.dialect)) {
      throw platformError('validation', '不支持的数据库方言')
    }
  }

  /**
   * 清理运行期资源元数据缓存。
   *
   * 正常修改会经过本类的 runtime_resource CRUD，并在事务提交后主动回写缓存；
   * 宿主若直接执行 SQL 修改登记表，必须在提交后调用这个方法，不能等进程重启。
   */
  clearCache(code?: string): void {
    if (code === undefined) {
      this.resourceCache.clear()
    } else {
      this.resourceCache.delete(code)
    }
    this.resourceListCache = undefined
  }

  async resources(context: CallContext): Promise<unknown> {
    requirePrincipal(context)
    const resources = await this.resourceDefinitions()
    const metadataResource = resources.find((resource) => resource.code === 'runtime_resource')
    const metadataEditable = metadataResource !== undefined
      && allowed(metadataResource, context, 'read')
      && allowed(metadataResource, context, 'update')
    return resources.flatMap((resource) => {
      if (!allowed(resource, context, 'read')) {
        return []
      }
      const title = typeof resource.option.title === 'string' && resource.option.title.length > 0
        ? resource.option.title
        : resource.code
      return [{
        code: resource.code,
        label: title,
        menu: resource.menu,
        metadataEditable,
      }]
    })
  }

  async metadata(code: string, context: CallContext): Promise<unknown> {
    const resource = await this.requireResource(code, context, 'read')
    const metadataResource = await this.findResource('runtime_resource')
    const option = structuredClone(resource.option)
    option.rowKey = resource.id
    stripStorage(option)
    const columns = Array.isArray(option.column) ? option.column : []
    // 登记里的 `type` 是**渲染词表**，`storage.type` 是**存储词表**，两者只共享 `datetime`。
    // 历史登记把存储词表直接写进了渲染位（`"type":"string","storage":{"type":"string"}`），
    // 于是 Avue 逐列告警「未知字段类型」并退回默认组件。storage 已经被解析成 `field.type`，
    // 渲染类型在出口现算，登记人写错词表也不会漏到浏览器。子表列（`children`）同样处理：
    // 它们不在 `fields` 里，但写错的词表会以同样的方式告警。
    normalizeColumnTypes(columns, resource.fields)
    // `option.group[].column` 与顶层列是两批互不包含的列，Avue 一样会逐列校验。
    for (const group of Array.isArray(option.group) ? option.group : []) {
      if (!isJsonObject(group) || !Array.isArray(group.column)) continue
      normalizeColumnTypes(group.column, resource.fields)
    }
    for (const field of resource.fields) {
      const column = columns.find((item) => isJsonObject(item) && item.prop === field.prop)
      if (!isJsonObject(column)) {
        continue
      }
      if (!field.create) {
        column.addDisabled = true
      }
      if (!field.update) {
        column.editDisabled = true
      }
    }
    return {
      code: resource.code,
      menu: resource.menu,
      option,
      metadataEditable: metadataResource !== undefined
        && allowed(metadataResource, context, 'read')
        && allowed(metadataResource, context, 'update'),
      permissions: {
        read: allowed(resource, context, 'read'),
        create: allowed(resource, context, 'create'),
        update: allowed(resource, context, 'update'),
        delete: allowed(resource, context, 'delete'),
      },
    }
  }

  async page(
    code: string,
    context: CallContext,
    query: Readonly<Record<string, string>>,
  ): Promise<unknown> {
    const resource = await this.requireResource(code, context, 'read')
    const pageNo = parsePageNumber(query, 'pageNo', 1)
    const pageSize = parsePageNumber(query, 'pageSize', 10)
    if (pageNo < 1 || pageSize < 1 || pageSize > 200) {
      throw platformError('validation', '分页范围非法')
    }
    const filters = Object.entries(query).filter(([key]) =>
      !QUERY_DIRECTIVES.has(key) && !key.startsWith('$'))
    const conditions: string[] = []
    const values: unknown[] = []
    appendTenant(resource, context, conditions, values)
    for (const [key, raw] of filters) {
      appendFilter(this.db.dialect, resource, conditions, values, key, raw)
    }
    const order = fieldOf(resource, query.orderBy ?? resource.id, '排序字段非法')
    const direction = (query.orderDirection ?? 'asc').toLowerCase()
    if (direction !== 'asc' && direction !== 'desc') {
      throw platformError('validation', '排序方向非法')
    }
    const where = conditions.length === 0 ? '' : ` WHERE ${conditions.join(' AND ')}`
    try {
      return await this.db.transaction(async (session) => {
        const totalResult = await session.query<{ total: number | string }>(
          sqlForDialect(this.db, `SELECT COUNT(*) AS total FROM ${identifier(resource.table)}${where}`),
          values,
        )
        const offset = (pageNo - 1) * pageSize
        const sql = `SELECT ${projection(this.db, resource)} FROM ${identifier(resource.table)}${where}`
          + ` ORDER BY ${identifier(order.column)} ${direction.toUpperCase()} LIMIT ? OFFSET ?`
        const list = await selectRows(this.db, session, resource, sql, [...values, pageSize, offset])
        return { list, total: countText(totalResult.rows[0]?.total) }
      })
    } catch (error) {
      throw databaseError(error)
    }
  }

  async create(
    code: string,
    context: CallContext,
    input: Readonly<Record<string, unknown>>,
  ): Promise<unknown> {
    const resource = await this.requireResource(code, context, 'create')
    const selected = writableFields(resource, input, true).map((field) => ({
      field,
      value: parseWriteValue(field, input[field.prop]),
    }))
    if (!selected.some(({ field }) => field.prop === resource.id) && resource.idField.type === 'string') {
      selected.push({ field: resource.idField, value: crypto.randomUUID() })
    }
    validateResourceRegistration(resource, selected)
    const columns = selected.map(({ field }) => identifier(field.column))
    const values = selected.map(({ value }) => value)
    if (resource.tenantColumn !== undefined) {
      columns.push(identifier(resource.tenantColumn))
      values.push(visitTenantOf(context))
    }
    const insert = columns.length === 0
      ? 'DEFAULT VALUES'
      : `(${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`
    try {
      const created = await this.db.transaction(async (session) => {
        const rows = await selectRows(
          this.db,
          session,
          resource,
          `INSERT INTO ${identifier(resource.table)} ${insert} RETURNING ${projection(this.db, resource)}`,
          values,
        )
        const created = rows[0]
        if (created === undefined) {
          throw new Error('新增后未返回记录')
        }
        return created
      })
      this.pushResourceCache(resource, created)
      return writtenResult(resource, context, created)
    } catch (error) {
      throw databaseError(error)
    }
  }

  async update(
    code: string,
    context: CallContext,
    input: Readonly<Record<string, unknown>>,
  ): Promise<unknown> {
    const resource = await this.requireResource(code, context, 'update')
    if (input[resource.id] === undefined || input[resource.id] === null) {
      throw platformError('validation', '缺少主键')
    }
    const fields = writableFields(resource, input, false).filter((field) => field.prop !== resource.id)
    if (fields.length === 0) {
      throw platformError('validation', '没有可更新字段')
    }
    const assignments = fields.map((field) => `${identifier(field.column)} = ?`)
    const values: unknown[] = fields.map((field) => parseWriteValue(field, input[field.prop]))
    validateResourceRegistration(resource, [
      { field: resource.idField, value: parseWriteValue(resource.idField, input[resource.id]) },
      ...fields.map((field, index) => ({ field, value: values[index] })),
    ])
    const conditions = [`${identifier(resource.idField.column)} = ?`]
    values.push(parseWriteValue(resource.idField, input[resource.id]))
    appendTenant(resource, context, conditions, values)
    try {
      const updated = await this.db.transaction(async (session) => {
        const rows = await selectRows(
          this.db,
          session,
          resource,
          `UPDATE ${identifier(resource.table)} SET ${assignments.join(', ')}`
            + ` WHERE ${conditions.join(' AND ')} RETURNING ${projection(this.db, resource)}`,
          values,
        )
        const updated = rows[0]
        if (updated === undefined) {
          throw platformError('notFound')
        }
        return updated
      })
      this.pushResourceCache(resource, updated)
      return writtenResult(resource, context, updated)
    } catch (error) {
      throw databaseError(error)
    }
  }

  async delete(code: string, context: CallContext, id: string): Promise<unknown> {
    const resource = await this.requireResource(code, context, 'delete')
    const conditions = [`${identifier(resource.idField.column)} = ?`]
    const values: unknown[] = [parseWriteValue(resource.idField, id)]
    appendTenant(resource, context, conditions, values)
    try {
      const deleted = await this.db.transaction(async (session) => {
        const result = await session.query(
          sqlForDialect(this.db, `DELETE FROM ${identifier(resource.table)} WHERE ${conditions.join(' AND ')}`),
          values,
        )
        if (result.affected === 0) {
          throw platformError('notFound')
        }
        return result.affected > 0
      })
      if (resource.table === 'runtime_resource') {
        this.clearCache(id)
      }
      return deleted
    } catch (error) {
      throw databaseError(error)
    }
  }

  private async requireResource(
    code: string,
    context: CallContext,
    operation: keyof RuntimeResourceDefinition['permissions'],
  ): Promise<RuntimeResourceDefinition> {
    requirePrincipal(context)
    const resource = await this.findResource(code)
    if (resource === undefined) {
      throw platformError('notFound', '资源不存在')
    }
    if (!allowed(resource, context, operation)) {
      throw platformError('authorization')
    }
    if (resource.tenantColumn !== undefined && visitTenantOf(context) === null) {
      throw platformError('authorization', '缺少租户上下文')
    }
    return resource
  }

  private async findResource(code: string): Promise<RuntimeResourceDefinition | undefined> {
    const cached = this.resourceCache.get(code)
    if (cached !== undefined) {
      return cached
    }
    const result = await this.db.query<{ definition: string }>(
      sqlForDialect(this.db, 'SELECT definition FROM runtime_resource WHERE code = ? LIMIT 1'),
      [code],
    )
    const raw = result.rows[0]?.definition
    if (raw === undefined) {
      return undefined
    }
    const resource = parseResource(parseJsonText(raw))
    this.resourceCache.set(resource.code, resource)
    return resource
  }

  private async resourceDefinitions(): Promise<readonly RuntimeResourceDefinition[]> {
    if (this.resourceListCache !== undefined) {
      return this.resourceListCache
    }
    const result = await this.db.query<{ definition: string }>(
      'SELECT definition FROM runtime_resource ORDER BY code',
    )
    const resources: RuntimeResourceDefinition[] = []
    for (const row of result.rows) {
      try {
        const resource = parseResource(parseJsonText(row.definition))
        this.resourceCache.set(resource.code, resource)
        resources.push(resource)
      } catch {
        // 单个损坏登记不能遮住其它可用资源；单资源接口仍会返回校验错误。
      }
    }
    this.resourceListCache = resources
    return resources
  }

  /** runtime_resource 写入提交后立即推送新定义，避免下一次请求再读旧字段。 */
  private pushResourceCache(
    resource: RuntimeResourceDefinition,
    row: Record<string, unknown>,
  ): void {
    if (resource.table !== 'runtime_resource') {
      return
    }
    const definition = row.definition
    if (typeof definition !== 'string') {
      this.clearCache()
      return
    }
    try {
      const next = parseResource(parseJsonText(definition))
      this.resourceCache.set(next.code, next)
      if (this.resourceListCache !== undefined) {
        const replaced = this.resourceListCache.some((item) => item.code === next.code)
        this.resourceListCache = (replaced
          ? this.resourceListCache.map((item) => item.code === next.code ? next : item)
          : [...this.resourceListCache, next]
        ).sort((left, right) => left.code.localeCompare(right.code))
      }
    } catch {
      // 数据已经提交时不能把写请求伪装成失败；清空后让下一次请求重新从库校验。
      this.clearCache()
    }
  }
}

function parseResource(value: unknown): RuntimeResourceDefinition {
  if (!isJsonObject(value)) {
    throw platformError('validation', '资源定义必须是对象')
  }
  const code = requiredIdentifier(value.code, '资源编码')
  const table = requiredIdentifier(value.table, '资源表名')
  const id = value.id === undefined ? 'id' : requiredIdentifier(value.id, '主键字段')
  const tenantColumn = value.tenantColumn === undefined || value.tenantColumn === null
    ? undefined
    : requiredIdentifier(value.tenantColumn, '租户列')
  const permissions = objectOf(value.permissions, '资源权限')
  const option = objectOf(value.option, '资源选项')
  const title = typeof option.title === 'string' && option.title.trim().length > 0
    ? option.title.trim()
    : code
  const menuValue = value.menu === undefined || value.menu === null ? {} : objectOf(value.menu, '资源菜单')
  const menuName = optionalText(menuValue.name)?.trim() || title
  const menuPath = optionalText(menuValue.path)?.trim() || code
  if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(menuPath)) {
    throw platformError('validation', '资源菜单路径非法')
  }
  const parent = optionalText(menuValue.parent)?.trim()
  const icon = optionalText(menuValue.icon)?.trim()
  const sortValue = menuValue.sort
  const sort = typeof sortValue === 'number' && Number.isFinite(sortValue) ? sortValue : 0
  const visible = menuValue.visible === undefined ? true : booleanValue(menuValue.visible, true)
  const columns = Array.isArray(option.column) ? option.column : []
  if (columns.length === 0) {
    throw platformError('validation', 'option.column 不能为空')
  }
  const fields = columns.map(parseField)
  assertUnique(fields.map((field) => field.prop), '字段 prop')
  assertUnique(fields.map((field) => field.column), '字段 column')
  const idField = fields.find((field) => field.prop === id)
  if (idField === undefined || (idField.type !== 'string' && idField.type !== 'long')) {
    throw platformError('validation', '主键必须是 string 或 long 字段')
  }
  if (tenantColumn !== undefined && fields.some((field) => field.column === tenantColumn)) {
    throw platformError('validation', '租户列不能登记为用户字段')
  }
  return {
    code,
    table,
    id,
    idField,
    ...(tenantColumn === undefined ? {} : { tenantColumn }),
    permissions: {
      read: optionalText(permissions.read) ?? '',
      create: optionalText(permissions.create) ?? '',
      update: optionalText(permissions.update) ?? '',
      delete: optionalText(permissions.delete) ?? '',
    },
    menu: {
      name: menuName,
      path: menuPath,
      ...(parent ? { parent } : {}),
      ...(icon ? { icon } : {}),
      sort,
      visible,
    },
    fields,
    option: structuredClone(option),
  }
}

/** 登记表由 RuntimeCrud 自己写时，先校验 definition，避免产生「列表可见但编码找不到」的孤儿行。 */
function validateResourceRegistration(
  resource: RuntimeResourceDefinition,
  selected: readonly { field: RuntimeField; value: unknown }[],
): void {
  if (resource.table !== 'runtime_resource') return
  const code = selected.find(({ field }) => field.prop === resource.id)?.value
  const definition = selected.find(({ field }) => field.prop === 'definition')?.value
  if (typeof code !== 'string' || typeof definition !== 'string') {
    throw platformError('validation', '资源登记必须包含编码和定义')
  }
  try {
    const parsed = parseResource(parseJsonText(definition))
    if (parsed.code !== code) {
      throw platformError('validation', '资源定义编码必须与资源编码一致')
    }
  } catch (error) {
    if (isPlatformError(error)) throw error
    throw platformError('validation', '资源定义无效')
  }
}

function parseField(value: unknown): RuntimeField {
  if (!isJsonObject(value)) {
    throw platformError('validation', '资源字段必须是对象')
  }
  const prop = requiredIdentifier(value.prop, '字段 prop')
  const storage = isJsonObject(value.storage) ? value.storage : {}
  const column = storage.column === undefined
    ? prop
    : requiredIdentifier(storage.column, '字段列名')
  const type = storage.type === undefined
    ? dbFieldTypeOf(typeof value.type === 'string' ? value.type : undefined)
    : storageFieldType(storage.type)
  return {
    prop,
    column,
    type,
    nullable: booleanValue(storage.nullable, true),
    create: booleanValue(storage.create, true),
    update: booleanValue(storage.update, true),
  }
}

function storageFieldType(value: unknown): DbFieldType {
  if (value === 'string' || value === 'long' || value === 'decimal'
    || value === 'boolean' || value === 'json' || value === 'datetime') {
    return value
  }
  throw platformError('validation', '不支持的字段类型')
}

function allowed(
  resource: RuntimeResourceDefinition,
  context: CallContext,
  operation: keyof RuntimeResourceDefinition['permissions'],
): boolean {
  const principal = requirePrincipal(context)
  const permission = resource.permissions[operation]
  if (permission.length === 0) {
    return false
  }
  return principal.permissions.includes(WILDCARD_PERMISSION)
    || principal.roles.includes(SUPER_ADMIN_ROLE)
    || principal.permissions.includes(permission)
}

function requirePrincipal(context: CallContext) {
  if (context.principal === undefined || context.principal === null) {
    throw platformError('authentication')
  }
  return context.principal
}

function visitTenantOf(context: CallContext): number | null {
  return context.visitTenantId ?? null
}

function appendTenant(
  resource: RuntimeResourceDefinition,
  context: CallContext,
  conditions: string[],
  values: unknown[],
): void {
  if (resource.tenantColumn === undefined) {
    return
  }
  conditions.push(`${identifier(resource.tenantColumn)} = ?`)
  values.push(visitTenantOf(context))
}

/**
 * 查询操作符：`prop` 等值，`prop__like` / `prop__gte` / `prop__lte` / `prop__in` 带后缀。
 *
 * 不带后缀时先按完整 key 找字段，所以 `storage.column` 或 `prop` 里自带 `__` 的登记
 * 仍然走等值 —— 后缀只在该 key 不是已登记字段时才解释，不需要给字段名加约束。
 */
const QUERY_OPERATORS = ['like', 'gte', 'lte', 'in'] as const
type QueryOperator = (typeof QUERY_OPERATORS)[number]

/** 解析 `prop` / `prop__op`；未知后缀按「整串就是字段名」处理，由 fieldOf 决定是否合法。 */
function splitFilterKey(resource: RuntimeResourceDefinition, key: string): {
  readonly prop: string
  readonly operator?: QueryOperator
} {
  if (resource.fields.some((field) => field.prop === key)) {
    return { prop: key }
  }
  const index = key.lastIndexOf('__')
  if (index > 0) {
    const suffix = key.slice(index + 2) as QueryOperator
    if ((QUERY_OPERATORS as readonly string[]).includes(suffix)) {
      return { prop: key.slice(0, index), operator: suffix }
    }
  }
  return { prop: key }
}

/**
 * 把一个查询参数折成 SQL 条件。
 *
 * `like` 只对文本列开放：给长整型做模糊匹配要先把列转成文本，既走不了索引，
 * 也会让 `10` 命中 `100`。`gte` / `lte` 对应 Avue 的日期区间与数值区间。
 * 用户输入里的 `%` / `_` 一律转义并显式声明 `ESCAPE`，否则搜 `50%` 会命中全表。
 */
function appendFilter(
  dialect: string,
  resource: RuntimeResourceDefinition,
  conditions: string[],
  values: unknown[],
  key: string,
  raw: string,
): void {
  const { prop, operator } = splitFilterKey(resource, key)
  const field = fieldOf(resource, prop, '未登记查询字段')
  const column = identifier(field.column)
  if (operator === undefined) {
    conditions.push(`${column} = ?`)
    values.push(parseQueryValue(field, raw))
    return
  }
  if (operator === 'like') {
    if (field.type !== 'string' && field.type !== 'datetime') {
      throw platformError('validation', `${prop} 不支持模糊查询`)
    }
    // 两个方言的 `LIKE` 大小写行为不同：PostgreSQL 区分，SQLite 对 ASCII 不区分。
    // 同一份资源登记要给出同样的结果，所以 PostgreSQL 用 `ILIKE`，与 SQLite 对齐。
    const like = dialect === 'postgres' ? 'ILIKE' : 'LIKE'
    conditions.push(`${column} ${like} ? ESCAPE '\\'`)
    values.push(`%${escapeLike(raw)}%`)
    return
  }
  if (operator === 'in') {
    const parts = raw.split(',').map((item) => item.trim()).filter((item) => item.length > 0)
    if (parts.length === 0) {
      throw platformError('validation', `${prop} 的 in 查询至少需要一个值`)
    }
    conditions.push(`${column} IN (${parts.map(() => '?').join(', ')})`)
    for (const part of parts) {
      values.push(parseQueryValue(field, part))
    }
    return
  }
  if (field.type === 'json' || field.type === 'boolean') {
    throw platformError('validation', `${prop} 不支持范围查询`)
  }
  conditions.push(`${column} ${operator === 'gte' ? '>=' : '<='} ?`)
  values.push(parseQueryValue(field, raw))
}

/** LIKE 的通配符转义：`\\` 先转，否则会把后面补的转义符再转一次。 */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`)
}

function writableFields(
  resource: RuntimeResourceDefinition,
  input: Readonly<Record<string, unknown>>,
  create: boolean,
): RuntimeField[] {
  return Object.keys(input).filter((prop) => !prop.startsWith('$')).map((prop) => {
    const field = fieldOf(resource, prop, '未登记写入字段')
    if ((create && field.create) || (!create && (field.update || prop === resource.id))) {
      return field
    }
    return undefined
  }).filter((field): field is RuntimeField => field !== undefined)
}

function fieldOf(
  resource: RuntimeResourceDefinition,
  prop: string,
  missingMessage: string,
): RuntimeField {
  const field = resource.fields.find((candidate) => candidate.prop === prop)
  if (field === undefined) {
    throw platformError('validation', missingMessage)
  }
  return field
}

function parseWriteValue(field: RuntimeField, value: unknown): unknown {
  if (value === undefined || value === null) {
    if (!field.nullable) {
      throw platformError('validation', `${field.prop} 不可为空`)
    }
    return null
  }
  switch (field.type) {
    case 'long': {
      const long = canonicalLong(value)
      if (long === null) {
        throw platformError('validation', `${field.prop} 必须是整数`)
      }
      return long
    }
    case 'decimal': {
      const decimal = canonicalDecimal(value)
      if (decimal === null) {
        throw platformError('validation', `${field.prop} 必须是数字`)
      }
      return decimal
    }
    case 'boolean':
      if (typeof value !== 'boolean') {
        throw platformError('validation', `${field.prop} 必须是布尔值`)
      }
      return value
    case 'json':
      return JSON.stringify(stripJsonDirectives(value))
    case 'string':
    case 'datetime':
      if (typeof value !== 'string') {
        throw platformError('validation', `${field.prop} 必须是字符串`)
      }
      return value
  }
}

function parseQueryValue(field: RuntimeField, value: string): unknown {
  switch (field.type) {
    case 'long': {
      const long = canonicalLong(value)
      if (long === null) {
        throw platformError('validation', `${field.prop} 必须是整数`)
      }
      return long
    }
    case 'decimal':
      if (canonicalDecimal(value) === null) {
        throw platformError('validation', `${field.prop} 必须是数字`)
      }
      return canonicalDecimal(value)
    case 'boolean':
      if (value !== 'true' && value !== 'false') {
        throw platformError('validation', `${field.prop} 必须是布尔值`)
      }
      return value === 'true'
    case 'json':
      try {
        return JSON.stringify(parseJsonText(value))
      } catch {
        throw platformError('validation', `${field.prop} 必须是合法 JSON`)
      }
    case 'string':
    case 'datetime':
      return value
  }
}

async function selectRows(
  db: RuntimeCrudDbConnection,
  session: RuntimeCrudDbSession,
  resource: RuntimeResourceDefinition,
  sql: string,
  values: readonly unknown[],
): Promise<Record<string, unknown>[]> {
  const result = await session.query<Record<string, unknown>>(sqlForDialect(db, sql), values)
  return result.rows.map((row) => Object.fromEntries(resource.fields.map((field) => [
    field.prop,
    normalizeRowValue(field, row[field.column]),
  ])))
}

function normalizeRowValue(field: RuntimeField, value: unknown): unknown {
  if (value === null || value === undefined) {
    return null
  }
  switch (field.type) {
    case 'long':
      return longText(value)
    case 'boolean':
      return typeof value === 'boolean' ? value : Number(value) !== 0
    case 'json':
      return typeof value === 'string' ? parseJsonText(value) : value
    case 'decimal':
      return decimalText(value)
    case 'datetime':
    case 'string':
      return value
  }
}

/** COUNT(*) 在 PG 是字符串、sql.js 是 number；保留十进制原文，避免大表计数越过安全整数后失真。 */
function countText(value: unknown): string {
  const count = canonicalLong(value)
  if (count === null || count.startsWith('-')) {
    throw platformError('validation', '数据库返回了非法计数')
  }
  return count
}

/**
 * bigint 在 PG 是字符串、sql.js 里经 `CAST(... AS TEXT)` 也是字符串。
 * 读回值必须和写入值同口径规范化：不归一的话，`'"0000000000000000001"'`
 * 这类驱动原文会原样回给前端，而同一个字段写进去时是 `'1'` —— 前端拿到两种写法。
 */
function longText(value: unknown): string {
  const long = canonicalLong(value)
  if (long !== null) {
    return long
  }
  if (typeof value === 'number') {
    throw platformError('validation', '数据库返回了已失真的整数')
  }
  if (typeof value !== 'string') {
    throw platformError('validation', '数据库返回的整数类型非法')
  }
  throw platformError('validation', '数据库返回了非法整数')
}

/** numeric 在 PG 是字符串、sql.js 是 number；统一成十进制原文，避免同资源随方言漂移。 */
function decimalText(value: unknown): string {
  const decimal = canonicalDecimal(value)
  if (decimal !== null) {
    return decimal
  }
  if (typeof value === 'number') {
    throw platformError('validation', '数据库返回了非有限小数')
  }
  if (typeof value !== 'string') {
    throw platformError('validation', '数据库返回的小数类型非法')
  }
  throw platformError('validation', '数据库返回了非法小数')
}

function projection(db: Pick<RuntimeCrudDbConnection, 'dialect'>, resource: RuntimeResourceDefinition): string {
  return resource.fields.map((field) => {
    const column = identifier(field.column)
    return db.dialect === 'sqljs' && field.type === 'long'
      ? `CAST(${column} AS TEXT) AS ${column}`
      : column
  }).join(', ')
}

function identifier(value: string): string {
  if (!isDbIdentifier(value)) {
    throw platformError('validation', '非法标识符')
  }
  return `"${value}"`
}

function requiredIdentifier(value: unknown, label: string): string {
  if (!isDbIdentifier(value)) {
    throw platformError('validation', `${label}非法`)
  }
  return value
}

function parsePageNumber(
  query: Readonly<Record<string, string>>,
  name: string,
  fallback: number,
): number {
  const raw = query[name]
  if (raw === undefined) {
    return fallback
  }
  if (!/^[+-]?\d+$/.test(raw)) {
    throw platformError('validation', `${name} 非法`)
  }
  const number = Number(raw)
  if (!Number.isSafeInteger(number) || number < -2_147_483_648 || number > 2_147_483_647) {
    throw platformError('validation', `${name} 非法`)
  }
  return number
}

function assertUnique(values: readonly string[], label: string): void {
  if (new Set(values).size !== values.length) {
    throw platformError('validation', `${label} 重复`)
  }
}

// 以下三个是资源定义校验，不是通用 JSON 能力：报错文案带资源字段名、默认值按登记语义取，
// 因此留在本文件。通用 JSON 能力（解析、判形、剥离 $ 指令键）一律用 @zjarlin/json-kit。
function objectOf(value: unknown, label: string): Record<string, unknown> {
  if (!isJsonObject(value)) {
    throw platformError('validation', `${label}必须是对象`)
  }
  return value
}

function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

/** 递归剥离登记侧 storage，避免子表列把内部写入策略带回浏览器。 */
function stripStorage(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      stripStorage(item)
    }
    return
  }
  if (!isJsonObject(value)) {
    return
  }
  delete value.storage
  for (const item of Object.values(value)) {
    stripStorage(item)
  }
}

/**
 * 把列（含子表列、分组列）的 `type` 从存储词表收敛成 Avue 说的渲染词表。
 *
 * 顶层列能从已解析的 `fields` 拿到 `storage.type`；子表列与 `group[].column` 没有解析结果，
 * 此时登记值只要本身就是存储词表里的词，就按它自己反推（`"type":"string"` 的列本来也只想
 * 表达字符串）。
 *
 * 三处都要走：Avue 的 `validateOption()` 除 `option.column` 之外还会遍历
 * `option.group[].column` 与列的 `children.column`，漏掉哪一处，哪一处就照样逐列告警。
 */
function normalizeColumnTypes(
  columns: readonly unknown[],
  fields: readonly RuntimeField[],
): void {
  for (const item of columns) {
    if (!isJsonObject(item)) continue
    const field = fields.find((candidate) => candidate.prop === item.prop)
    const inferred = field === undefined
      ? isDbFieldType(item.type) ? item.type : undefined
      : field.type
    if (inferred !== undefined) {
      item.type = avueRenderTypeOf(item.type ?? inferred, inferred)
    }
    const children = isJsonObject(item.children) ? item.children.column : undefined
    if (Array.isArray(children)) normalizeColumnTypes(children, fields)
  }
}

/** 有读权限时返回完整写入结果，否则只回传主键，避免写权限扩大读取边界。 */
function writtenResult(
  resource: RuntimeResourceDefinition,
  context: CallContext,
  row: Record<string, unknown>,
): unknown {
  if (allowed(resource, context, 'read')) {
    return row
  }
  return { [resource.id]: row[resource.id] }
}

function databaseError(error: unknown): unknown {
  if (isPlatformError(error)) {
    return error
  }
  if (classifyDbWriteFailure(error) === 'conflict') {
    return platformError('conflict', '数据约束冲突')
  }
  return error instanceof Error ? error : new Error('数据库操作失败', { cause: error })
}


/**
 * 把轻量 SQL 的 `?` 占位符转换为当前数据库方言要求的格式。
 * PostgreSQL 使用 `$1..$n`，sql.js 保持问号占位符。
 */
function sqlForDialect(
  db: Pick<RuntimeCrudDbConnection, 'dialect'>,
  sql: string,
): string {
  if (db.dialect !== 'postgres') {
    return sql
  }
  let index = 0
  return sql.replace(/\?/g, () => `$${++index}`)
}
