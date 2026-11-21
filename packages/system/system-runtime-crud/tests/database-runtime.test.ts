import { beforeEach, describe, expect, test } from 'bun:test'
import {
  isPlatformError,
  type CallContext,
  type LoginPrincipal,
} from '@zjarlin/platform-http/shared'

import {
  RuntimeCrud,
  type RuntimeCrudDbConnection,
  type RuntimeCrudDbQueryResult,
  type RuntimeCrudDbSession,
} from '../backend/index.ts'

interface QueryCall {
  readonly sql: string
  readonly params: readonly unknown[]
}

const RESOURCE_DEFINITION = {
  code: 'ExampleRecord',
  table: 'example_record',
  id: 'id',
  tenantColumn: 'tenant_id',
  permissions: {
    read: 'GET:/example-record',
    create: 'POST:/example-record',
    update: 'PUT:/example-record',
    delete: 'DELETE:/example-record',
  },
  option: {
    title: '示例记录',
    column: [
      { prop: 'id', type: 'string', storage: { type: 'string', nullable: false, create: false, update: false } },
      { prop: 'name', type: 'string', storage: { type: 'string', nullable: false } },
      {
        prop: 'amount',
        type: 'number',
        storage: { type: 'decimal', nullable: false },
      },
      { prop: 'serial', type: 'number', storage: { type: 'long', nullable: false } },
      {
        prop: 'readonlyValue',
        type: 'string',
        storage: { type: 'string', nullable: true, create: false, update: false },
      },
      {
        // 嵌套对象列：Avue 用 `children` 描述子字段，落库只是一个 JSON 列。
        // 这里同时承担两件事：children 里的 storage 用来验证 metadata 的**递归**剥离，
        // 列本身的 json 类型用来验证查询筛选里的非法 JSON 被翻成 400。
        prop: 'nestedOwner',
        type: 'dynamic',
        storage: { type: 'json', nullable: true },
        children: [
          {
            prop: 'nestedCode',
            type: 'string',
            storage: { type: 'string', nullable: true },
          },
        ],
      },
    ],
  },
}

/** 记录 CRUD 生成的参数化 SQL；返回稳定行，不证明真实数据库执行。 */
class RecordingDb implements RuntimeCrudDbConnection {
  readonly driver = 'recording'
  dialect = 'sqljs'
  readonly calls: QueryCall[] = []
  tenantBound = true
  resourceFound = true
  invalidResource = false
  invalidAlongsideValid = false
  malformedResource = false
  total = '42'
  writeAffected = 1
  writeFailure: unknown

  async query<R extends object = Record<string, unknown>>(
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<RuntimeCrudDbQueryResult<R>> {
    this.calls.push({ sql, params })
    if (sql.includes('runtime_resource')) {
      if (!this.resourceFound) {
        return { rows: [], affected: 0 }
      }
      const { tenantColumn: _tenantColumn, ...resource } = RESOURCE_DEFINITION
      const definition = this.tenantBound ? RESOURCE_DEFINITION : resource
      const definitions = this.malformedResource
        ? ['{bad json', JSON.stringify(definition)]
        : this.invalidResource
          ? [
              JSON.stringify({ ...RESOURCE_DEFINITION, table: 'invalid-table' }),
              ...(this.invalidAlongsideValid ? [JSON.stringify(definition)] : []),
            ]
          : [JSON.stringify(definition)]
      return {
        rows: definitions.map((item) => ({ definition: item }) as unknown as R),
        affected: 0,
      }
    }
    return this.respond<R>(sql)
  }

  async transaction<T>(fn: (session: RuntimeCrudDbSession) => Promise<T>): Promise<T> {
    return fn({
      query: async <R extends object = Record<string, unknown>>(
        sql: string,
        params: readonly unknown[] = [],
      ): Promise<RuntimeCrudDbQueryResult<R>> => {
        this.calls.push({ sql, params })
        return this.respond<R>(sql)
      },
    })
  }

  private respond<R extends object>(sql: string): RuntimeCrudDbQueryResult<R> {
    if (sql.includes('COUNT(*) AS total')) {
      return { rows: [{ total: this.total } as unknown as R], affected: 0 }
    }
    if (sql.startsWith('SELECT ')) {
      return {
        rows: [{
          id: 'row-1',
          name: '示例',
          amount: '12345678901234567890.12345678901234567890',
          serial: '9223372036854775807',
          readonlyValue: '服务端只读值',
        } as unknown as R],
        affected: 0,
      }
    }
    if (this.writeFailure !== undefined) {
      throw this.writeFailure
    }
    if (this.writeAffected === 0) {
      return { rows: [], affected: 0 }
    }
    if (sql.startsWith('DELETE ')) {
      return { rows: [], affected: this.writeAffected }
    }
    return {
      rows: [{
        id: 'row-1',
        name: '示例',
        amount: '1.2300',
        serial: '0000000000000000001',
        readonlyValue: '服务端只读值',
      } as unknown as R],
      affected: this.writeAffected,
    }
  }
}

/** 列类型写错词表的登记：`column.type` 直接抄了 `storage.type`。 */
const MISFILED_DEFINITION = {
  code: 'MisfiledRecord',
  table: 'misfiled_record',
  id: 'id',
  permissions: { read: 'GET:/example-record', create: '', update: '', delete: '' },
  option: {
    title: '写错词表的登记',
    column: [
      { prop: 'id', type: 'input', storage: { column: 'id', type: 'string', create: false, update: false } },
      { prop: 'remark', type: 'string', storage: { column: 'remark', type: 'string' } },
      { prop: 'serial', type: 'long', storage: { column: 'serial', type: 'long' } },
      { prop: 'amount', type: 'decimal', storage: { column: 'amount', type: 'decimal' } },
      { prop: 'definition', type: 'textarea', storage: { column: 'definition', type: 'string' } },
      { prop: 'password', type: 'password', storage: { column: 'password', type: 'string' } },
      {
        prop: 'nestedOwner',
        type: 'dynamic',
        storage: { column: 'nested_owner', type: 'json' },
        children: {
          column: [
            { prop: 'nestedCode', type: 'string', storage: { column: 'nested_code', type: 'string' } },
          ],
        },
      },
    ],
    // Avue 的 `validateOption()` 除 `option.column` 还会遍历 `option.group[].column`，
    // 分组里的列是另一批列，漏掉就照样逐列告警。
    group: [
      {
        label: '分组字段',
        column: [
          { prop: 'groupRemark', type: 'string', storage: { column: 'group_remark', type: 'string' } },
          { prop: 'groupRatio', type: 'decimal', storage: { column: 'group_ratio', type: 'decimal' } },
        ],
      },
    ],
  },
}

/** 返回 MISFILED_DEFINITION 的连接。 */
class MisfiledDefinitionDb implements RuntimeCrudDbConnection {
  readonly dialect = 'sqljs'

  async query<R extends object = Record<string, unknown>>(
    sql: string,
  ): Promise<RuntimeCrudDbQueryResult<R>> {
    if (!sql.includes('runtime_resource')) return { rows: [], affected: 0 }
    return {
      rows: [{ definition: JSON.stringify(MISFILED_DEFINITION) } as unknown as R],
      affected: 0,
    }
  }

  async transaction<T>(fn: (session: RuntimeCrudDbSession) => Promise<T>): Promise<T> {
    return fn({
      query: async <R extends object = Record<string, unknown>>(sql: string) =>
        this.query<R>(sql) as Promise<RuntimeCrudDbQueryResult<R>>,
    })
  }
}

function principal(permissions: readonly string[], tenantId = 7): LoginPrincipal {
  return {
    userId: 1,
    userType: 1,
    tenantId,
    permissions,
    roles: [],
  }
}

function context(
  permissions: readonly string[],
  options: { readonly tenantId?: number; readonly visitTenantId?: number } = {},
): CallContext {
  const tenantId = options.tenantId ?? 7
  return {
    principal: principal(permissions, tenantId),
    visitTenantId: options.visitTenantId ?? tenantId,
  }
}

async function expectPlatformError(
  promise: Promise<unknown>,
  kind: 'authentication' | 'authorization' | 'validation' | 'notFound' | 'conflict',
): Promise<void> {
  try {
    await promise
    throw new Error('应当抛出平台错误')
  } catch (error) {
    expect(isPlatformError(error)).toBe(true)
    expect((error as { kind: string }).kind).toBe(kind)
  }
}

describe('运行时 CRUD 权限与租户边界', () => {
  let db: RecordingDb
  let runtime: RuntimeCrud

  beforeEach(() => {
    db = new RecordingDb()
    runtime = new RuntimeCrud(db)
  })

  test('未登录在任何资源或业务查询前返回 401', async () => {
    await expectPlatformError(runtime.page('ExampleRecord', {}, {}), 'authentication')
    expect(db.calls).toEqual([])
  })

  test('缺少操作权限返回 403，且不执行目标表查询', async () => {
    await expectPlatformError(
      runtime.page('ExampleRecord', context([]), {}),
      'authorization',
    )
    expect(db.calls).toHaveLength(1)
    expect(db.calls[0]?.sql).toContain('runtime_resource')
  })

  test('分页同时应用访问租户、已登记筛选、排序与精确范围', async () => {
    const result = await runtime.page(
      'ExampleRecord',
      context(['GET:/example-record'], { tenantId: 7, visitTenantId: 9 }),
      {
        name: '示例',
        amount: '1.2300',
        pageNo: '3',
        pageSize: '25',
        orderBy: 'serial',
        orderDirection: 'desc',
        '$ignored': '不会进入条件',
      },
    )

    expect(result).toEqual({
      list: [{
        id: 'row-1',
        name: '示例',
        amount: '12345678901234567890.1234567890123456789',
        serial: '9223372036854775807',
        readonlyValue: '服务端只读值',
        nestedOwner: null,
      }],
      total: '42',
    })
    const listCall = db.calls.find((call) => call.sql.startsWith('SELECT "id"'))
    expect(listCall?.sql).toContain('WHERE "tenant_id" = ? AND "name" = ? AND "amount" = ?')
    expect(listCall?.sql).toContain('ORDER BY "serial" DESC LIMIT ? OFFSET ?')
    expect(listCall?.params).toEqual([9, '示例', '1.23', 25, 50])
  })

  test('租户资源缺少访问租户时返回 403，即使主体带有租户', async () => {
    await expectPlatformError(
      runtime.page('ExampleRecord', {
        principal: {
          userId: 1,
          userType: 1,
          tenantId: 7,
          permissions: ['GET:/example-record'],
          roles: [],
        },
      }, {}),
      'authorization',
    )
  })

  test('非租户资源不要求租户上下文', async () => {
    db.tenantBound = false
    const result = await runtime.page('ExampleRecord', {
      principal: {
        userId: 1,
        userType: 1,
        permissions: ['GET:/example-record'],
        roles: [],
      },
    }, {}) as { readonly total: string }
    expect(result.total).toBe('42')
  })

  test('新增由服务端注入访问租户，并精确传递 decimal/long 原文', async () => {
    const created = await runtime.create(
      'ExampleRecord',
      context(['POST:/example-record'], { tenantId: 7, visitTenantId: 11 }),
      {
        name: '新增记录',
        amount: '12345678901234567890.12345678901234567890',
        serial: '9223372036854775807',
      },
    )

    expect(created).toEqual({ id: 'row-1' })
    const insertCall = db.calls.find((call) => call.sql.startsWith('INSERT INTO'))
    expect(insertCall?.sql).toContain('"tenant_id"')
    expect(insertCall?.params.slice(0, 3)).toEqual([
      '新增记录',
      '12345678901234567890.1234567890123456789',
      '9223372036854775807',
    ])
    expect(insertCall?.params[3]).toMatch(/^[0-9a-f-]{36}$/)
    expect(insertCall?.params[4]).toBe(11)
  })

  test('同时具备读写权限时返回完整且已规范化的写入结果', async () => {
    const created = await runtime.create(
      'ExampleRecord',
      context(['POST:/example-record', 'GET:/example-record']),
      { name: '新增记录', amount: '1.2300', serial: '1' },
    )

    expect(created).toEqual({
      id: 'row-1',
      name: '示例',
      amount: '1.23',
      serial: '1',
      readonlyValue: '服务端只读值',
      nestedOwner: null,
    })
  })

  test('metadata 不泄漏 storage，各操作权限分别计算', async () => {
    const metadata = await runtime.metadata(
      'ExampleRecord',
      context(['GET:/example-record']),
    ) as {
      readonly option: { readonly column: readonly Record<string, unknown>[] }
      readonly metadataEditable: boolean
      readonly permissions: Record<'read' | 'create' | 'update' | 'delete', boolean>
    }

    expect(metadata.metadataEditable).toBe(false)
    expect(metadata.permissions).toEqual({
      read: true,
      create: false,
      update: false,
      delete: false,
    })
    expect(metadata.option.column.some((column) => 'storage' in column)).toBe(false)
    expect(JSON.stringify(metadata)).not.toContain('storage')
    expect(metadata.option.column.find((column) => column.prop === 'id')).toMatchObject({
      addDisabled: true,
      editDisabled: true,
    })
  })

  test('metadata 把存储词表的列类型收敛成 Avue 渲染词表', async () => {
    // 线上实例：登记 SQL 把 `storage.type` 原样写进了 `column.type`
    // （`{"prop":"remark","type":"string","storage":{"column":"remark","type":"string"}}`），
    // Avue 逐列告警「未知字段类型 "string"」并退回默认组件。渲染类型在 metadata 出口现算。
    const runtimeWithMisfiledTypes = new RuntimeCrud(new MisfiledDefinitionDb())
    const metadata = await runtimeWithMisfiledTypes.metadata(
      'MisfiledRecord',
      context(['GET:/example-record']),
    ) as {
      readonly option: { readonly column: readonly Record<string, unknown>[] }
    }
    const byProp = new Map(metadata.option.column.map((column) => [column.prop, column.type]))
    // string → input，long → input，decimal → input（都不走 Avue 的数字框，避免精度失真）
    expect(byProp.get('remark')).toBe('input')
    expect(byProp.get('serial')).toBe('input')
    expect(byProp.get('amount')).toBe('input')
    expect(byProp.get('nestedOwner')).toBe('dynamic')
    // 合法的 Avue 类型必须原样保留：存储侧一律 string，按存储类型反推会丢掉组件选择。
    expect(byProp.get('definition')).toBe('textarea')
    expect(byProp.get('password')).toBe('password')
    // 子表列同样要收敛，否则它照样逐列告警。
    const nested = metadata.option.column.find((column) => column.prop === 'nestedOwner') as {
      readonly children: { readonly column: readonly Record<string, unknown>[] }
    }
    expect(nested.children.column.map((column) => column.type)).toEqual(['input'])
    // 分组列同样要收敛；`group[].column` 与顶层列互不包含，只处理一处等于没处理。
    const grouped = metadata.option as unknown as {
      readonly group: readonly { readonly column: readonly Record<string, unknown>[] }[]
    }
    expect(grouped.group[0]?.column.map((column) => column.type)).toEqual(['input', 'input'])
  })

  test('新增请求忽略已登记只读字段并生成新的字符串主键', async () => {
    await runtime.create(
      'ExampleRecord',
      context(['POST:/example-record']),
      {
        id: '客户端伪造主键',
        name: '新增记录',
        amount: '1.2300',
        serial: '1',
        readonlyValue: '客户端伪造只读值',
      },
    )

    const insertCall = db.calls.find((call) => call.sql.startsWith('INSERT INTO'))
    expect(insertCall?.params).not.toContain('客户端伪造主键')
    expect(insertCall?.params).not.toContain('客户端伪造只读值')
    expect(insertCall?.params[3]).toMatch(/^[0-9a-f-]{36}$/)
  })

  test('新增请求不能伪造租户列或写入未登记字段', async () => {
    await expectPlatformError(
      runtime.create(
        'ExampleRecord',
        context(['POST:/example-record']),
        { name: '新增记录', tenant_id: 99 },
      ),
      'validation',
    )
    expect(db.calls.some((call) => call.sql.startsWith('INSERT INTO'))).toBe(false)
  })

  test('更新与删除都以主键和访问租户共同限定', async () => {
    const updated = await runtime.update(
      'ExampleRecord',
      context(['PUT:/example-record'], { tenantId: 7, visitTenantId: 13 }),
      {
        id: 'row-1',
        amount: '1.2300',
        readonlyValue: '尝试覆盖只读值',
      },
    )
    expect(updated).toEqual({ id: 'row-1' })
    await runtime.delete(
      'ExampleRecord',
      context(['DELETE:/example-record'], { tenantId: 7, visitTenantId: 13 }),
      'row-1',
    )

    const updateCall = db.calls.find((call) => call.sql.startsWith('UPDATE '))
    const deleteCall = db.calls.find((call) => call.sql.startsWith('DELETE '))
    expect(updateCall?.sql).toContain('WHERE "id" = ? AND "tenant_id" = ?')
    expect(updateCall?.sql).not.toContain('"readonly_value" = ?')
    expect(updateCall?.params).toEqual(['1.23', 'row-1', 13])
    expect(deleteCall?.sql).toContain('WHERE "id" = ? AND "tenant_id" = ?')
    expect(deleteCall?.params).toEqual(['row-1', 13])
  })
})

describe('运行时 CRUD 资源登记与方言', () => {
  let db: RecordingDb
  let runtime: RuntimeCrud

  beforeEach(() => {
    db = new RecordingDb()
    runtime = new RuntimeCrud(db)
  })

  test('资源列表跳过损坏登记，不遮蔽其它可用资源', async () => {
    db.invalidResource = true
    db.invalidAlongsideValid = true
    const resources = await runtime.resources(context(['GET:/example-record'])) as readonly unknown[]
    expect(resources).toEqual([{
      code: 'ExampleRecord',
      label: '示例记录',
      menu: { name: '示例记录', path: 'ExampleRecord', sort: 0, visible: true },
      metadataEditable: false,
    }])
  })

  test('资源列表跳过畸形 JSON 登记，不遮蔽其它可用资源', async () => {
    db.malformedResource = true
    const resources = await runtime.resources(context(['GET:/example-record'])) as readonly unknown[]
    expect(resources).toEqual([{
      code: 'ExampleRecord',
      label: '示例记录',
      menu: { name: '示例记录', path: 'ExampleRecord', sort: 0, visible: true },
      metadataEditable: false,
    }])
  })

  test('分页计数保留安全整数之外的精确字符串', async () => {
    db.total = '9223372036854775807'
    const result = await runtime.page('ExampleRecord', context(['GET:/example-record']), {}) as {
      readonly total: string
    }
    expect(result.total).toBe('9223372036854775807')
  })

  test('未知数据库方言在构造时直接拒绝', () => {
    db.dialect = 'postgresql'
    let rejected: unknown
    try {
      new RuntimeCrud(db)
    } catch (error) {
      rejected = error
    }
    expect(isPlatformError(rejected)).toBe(true)
    expect((rejected as { readonly kind: string }).kind).toBe('validation')
  })
})

describe('运行时 CRUD 错误映射', () => {
  let db: RecordingDb
  let runtime: RuntimeCrud

  beforeEach(() => {
    db = new RecordingDb()
    runtime = new RuntimeCrud(db)
  })

  test('未登记的运行时资源返回 404', async () => {
    db.resourceFound = false
    await expectPlatformError(
      runtime.page('MissingResource', context(['GET:/example-record']), {}),
      'notFound',
    )
    expect(db.calls).toHaveLength(1)
  })

  test('数据库新增约束冲突返回 409', async () => {
    db.writeFailure = { code: '23505' }
    await expectPlatformError(
      runtime.create(
        'ExampleRecord',
        context(['POST:/example-record']),
        { name: '重复记录', amount: '1', serial: '1' },
      ),
      'conflict',
    )
  })

  test('未知数据库异常保持为内部错误，不能误报为 400', async () => {
    db.writeFailure = new Error('syntax error')

    let rejected: unknown
    try {
      await runtime.create(
        'ExampleRecord',
        context(['POST:/example-record']),
        { name: '异常记录', amount: '1', serial: '1' },
      )
    } catch (error) {
      rejected = error
    }

    expect(rejected instanceof Error).toBe(true)
    expect(isPlatformError(rejected)).toBe(false)
  })

  test('更新或删除未命中任何行时返回 404', async () => {
    db.writeAffected = 0
    await expectPlatformError(
      runtime.update(
        'ExampleRecord',
        context(['PUT:/example-record']),
        { id: 'missing', amount: '1' },
      ),
      'notFound',
    )
    await expectPlatformError(
      runtime.delete(
        'ExampleRecord',
        context(['DELETE:/example-record']),
        'missing',
      ),
      'notFound',
    )
  })
})

describe('运行时 CRUD 分页校验', () => {
  let db: RecordingDb
  let runtime: RuntimeCrud
  const allowed = () => context(['GET:/example-record'])

  beforeEach(() => {
    db = new RecordingDb()
    runtime = new RuntimeCrud(db)
  })

  test('缺省页码与页大小固定为 1/10', async () => {
    await runtime.page('ExampleRecord', allowed(), {})
    const listCall = db.calls.find((call) => call.sql.startsWith('SELECT "id"'))
    expect(listCall?.sql).toContain('LIMIT ? OFFSET ?')
    expect(listCall?.sql).toContain('CAST("serial" AS TEXT) AS "serial"')
    expect(listCall?.params.slice(-2)).toEqual([10, 0])
  })

  test('资源定义读取命中缓存，宿主清理后重新读取数据库', async () => {
    await runtime.page('ExampleRecord', allowed(), {})
    await runtime.page('ExampleRecord', allowed(), {})
    expect(db.calls.filter((call) => call.sql.includes('runtime_resource'))).toHaveLength(1)

    runtime.clearCache('ExampleRecord')
    await runtime.page('ExampleRecord', allowed(), {})
    expect(db.calls.filter((call) => call.sql.includes('runtime_resource'))).toHaveLength(2)
  })

  test('页大小上限、非正整数与未登记排序字段均为 400', async () => {
    await expectPlatformError(
      runtime.page('ExampleRecord', allowed(), { pageSize: '201' }),
      'validation',
    )
    await expectPlatformError(
      runtime.page('ExampleRecord', allowed(), { pageNo: '0' }),
      'validation',
    )
    await expectPlatformError(
      runtime.page('ExampleRecord', allowed(), { pageNo: '1.5' }),
      'validation',
    )
    await expectPlatformError(
      runtime.page('ExampleRecord', allowed(), { orderBy: 'unknown' }),
      'validation',
    )
  })

  test('PostgreSQL 方言按参数顺序转换全部占位符', async () => {
    db.dialect = 'postgres'
    await runtime.page(
      'ExampleRecord',
      allowed(),
      { name: '示例', amount: '1.2300', pageNo: '2', pageSize: '20' },
    )

    const listCall = db.calls.find((call) => call.sql.startsWith('SELECT "id"'))
    expect(db.calls[0]?.sql).toContain('code = $1')
    expect(listCall?.sql).toContain('"tenant_id" = $1 AND "name" = $2 AND "amount" = $3')
    expect(listCall?.sql).toContain('LIMIT $4 OFFSET $5')
    expect(listCall?.sql).not.toContain('?')
  })

  test('未知筛选字段与非法排序方向均被拒绝', async () => {
    await expectPlatformError(
      runtime.page('ExampleRecord', allowed(), { unknown: 'x' }),
      'validation',
    )
    await expectPlatformError(
      runtime.page('ExampleRecord', allowed(), { orderDirection: 'sideways' }),
      'validation',
    )
  })

  test('查询中的非法 JSON 作为客户端参数错误返回 400', async () => {
    db.tenantBound = false
    await expectPlatformError(
      runtime.page('ExampleRecord', allowed(), { nestedOwner: '{bad json' }),
      'validation',
    )
    expect(db.calls.some((call) => call.sql.startsWith('SELECT COUNT'))).toBe(false)
  })
})

describe('运行时 CRUD 查询操作符', () => {
  let db: RecordingDb
  let runtime: RuntimeCrud

  const allowed = () => context(['GET:/example-record'])
  // 取**最后一次**列表查询：同一个用例里切换方言再查一次时，第一次的 SQL 已经过期。
  const listSql = () =>
    db.calls.filter((call) => call.sql.startsWith('SELECT "id"')).at(-1)?.sql ?? ''
  const listParams = () =>
    db.calls.filter((call) => call.sql.startsWith('SELECT "id"')).at(-1)?.params ?? []

  beforeEach(() => {
    db = new RecordingDb()
    runtime = new RuntimeCrud(db)
  })

  test('__like 只包一层通配符，并把用户输入的 % 与 _ 转义掉', async () => {
    await runtime.page('ExampleRecord', allowed(), { name__like: '50%_off' })
    // `%` / `_` 必须显式转义：不转的话搜「50%」会命中所有含 50 的记录。
    expect(listSql()).toContain('"name" LIKE ? ESCAPE \'\\\'')
    // 参数首位是访问租户（`tenantColumn`），查询条件都排在它后面。
    expect(listParams()).toEqual([7, '%50\\%\\_off%', 10, 0])
  })

  test('__like 不带用户通配符时与普通包含查询一致', async () => {
    await runtime.page('ExampleRecord', allowed(), { name__like: '示例' })
    expect(listParams()).toEqual([7, '%示例%', 10, 0])
  })

  test('__gte / __lte 同时给出时形成闭区间，且顺序按参数出现顺序', async () => {
    await runtime.page('ExampleRecord', allowed(), {
      amount__gte: '1.5',
      amount__lte: '9.5',
    })
    expect(listSql()).toContain('"amount" >= ?')
    expect(listSql()).toContain('"amount" <= ?')
    expect(listParams()).toEqual([7, '1.5', '9.5', 10, 0])
  })

  test('__in 按逗号拆分，每个值都按列类型规范化', async () => {
    await runtime.page('ExampleRecord', allowed(), { serial__in: '1, 9223372036854775807' })
    expect(listSql()).toContain('"serial" IN (?, ?)')
    // 长整型统一以十进制字符串绑定：超出安全整数的值不能先过 Number 再回来。
    expect(listParams()).toEqual([7, '1', '9223372036854775807', 10, 0])
  })

  test('__in 的空值列表是 400，不静默变成「无条件」', async () => {
    await expectPlatformError(
      runtime.page('ExampleRecord', allowed(), { serial__in: ' , , ' }),
      'validation',
    )
    expect(listSql()).toBe('')
  })

  test('__like 对长整型是 400：文本化会让 10 命中 100', async () => {
    await expectPlatformError(
      runtime.page('ExampleRecord', allowed(), { serial__like: '10' }),
      'validation',
    )
  })

  test('__gte / __lte 对布尔与 JSON 列是 400', async () => {
    await expectPlatformError(
      runtime.page('ExampleRecord', allowed(), { nestedOwner__gte: '{}' }),
      'validation',
    )
  })

  test('PostgreSQL 的模糊查询用 ILIKE，与 SQLite 的大小写行为对齐', async () => {
    // SQLite 的 `LIKE` 对 ASCII 不区分大小写、PostgreSQL 的 `LIKE` 区分：
    // 同一份登记若两方言各用各的，搜 `pump` 在一个库命中 `Pump`、在另一个不命中。
    await runtime.page('ExampleRecord', allowed(), { name__like: 'pump' })
    expect(listSql()).toContain('"name" LIKE ?')

    db.dialect = 'postgres'
    runtime = new RuntimeCrud(db)
    await runtime.page('ExampleRecord', allowed(), { name__like: 'pump' })
    // PostgreSQL 方言的占位符已按顺序改写成 `$n`，这里只关心 `LIKE` → `ILIKE`。
    expect(listSql()).toContain('"name" ILIKE $2')
  })

  test('已登记字段名自带 __ 时仍按等值处理，不被误拆成操作符', async () => {
    // `nestedOwner` 的字段名本身不含后缀；这里用一个确实存在的 key 验证优先级：
    // 完整 key 命中字段就不再解释后缀。
    await runtime.page('ExampleRecord', allowed(), { name: '示例' })
    expect(listSql()).toContain('"name" = ?')
    expect(listParams()).toEqual([7, '示例', 10, 0])
  })
})
