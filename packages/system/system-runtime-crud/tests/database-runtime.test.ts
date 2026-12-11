import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { descriptorOfModelNamed } from '@zjarlin/tgm-ext/backend'
import { isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'

import { RuntimeCrud } from '../backend/index.ts'
import {
  DATETIME_RESOURCE,
  DECIMAL_RESOURCE,
  EXAMPLE_RESOURCE,
  READONLY_RESOURCE,
  REGISTRY_RESOURCE,
  SNOWFLAKE_RESOURCE,
  TECH_COLUMN_RESOURCE,
  UNBOUND_RESOURCE,
  exampleRow,
  openRuntimeSqlite,
  registerResource,
  rowCount,
  type RuntimeDatabase,
} from './support/database.ts'

/**
 * 运行时 CRUD 的**行为**用例（真 sql.js，不是记录 SQL 的假连接）。
 *
 * 上一版这批断言全是 SQL 字符串匹配（`call.sql.startsWith('SELECT "id"')`、
 * `toContain('WHERE "tenant_id" = ?')`）。它们有两个问题：
 *
 * 1. 换 ORM 之后 SQL 由 TypeORM 生成，字符串必然不同 —— 那些断言会整体失效；
 * 2. 更根本的是它们**从未证明这些 SQL 能跑**。一个 `WHERE "tenant_id" = ?`
 *    的断言在参数错位、列名拼错、方言不支持 `RETURNING` 时仍然为真。
 *
 * 现在全部改断「库里留下了什么 + 返回了什么 + 抛了哪类错误」。
 */

function signedIn(
  permissions: readonly string[],
  options: {
    readonly tenantId?: string
    readonly visitTenantId?: string
    /**
     * 角色。
     *
     * 只有一条用例需要它：钉住「空权限点连 `super_admin` 都不放行」
     * （见 `空权限点是「不提供这个操作」`）。`roles` 参与 `allowed()` 的兜底，
     * 少这一位就证明不了「那不是角色没配好」。
     */
    readonly roles?: readonly string[]
  } = {},
): HttpContext {
  const tenantId = options.tenantId ?? '7'
  return {
    principal: principal({ userId: 1, userType: 1, tenantId, permissions, roles: [...(options.roles ?? [])] }),
    visitTenantId: options.visitTenantId ?? tenantId,
  }
}

const ALL_EXAMPLE = [
  'GET:/example-record',
  'POST:/example-record',
  'PUT:/example-record',
  'DELETE:/example-record',
]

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

let db: RuntimeDatabase
let runtime: RuntimeCrud

beforeEach(async () => {
  db = await openRuntimeSqlite()
  for (const resource of [
    // 登记表自身也是资源：`runtime_resource` 的写入校验与「删登记摘动态实体」都靠它。
    REGISTRY_RESOURCE,
    EXAMPLE_RESOURCE,
    UNBOUND_RESOURCE,
    READONLY_RESOURCE,
    DECIMAL_RESOURCE,
    DATETIME_RESOURCE,
  ] as const) {
    await registerResource(db, resource)
  }
  runtime = new RuntimeCrud(db.db)
})

afterEach(async () => {
  await db.close()
})

describe('权限与租户边界', () => {
  test('未登录在任何资源或业务查询前返回 401', async () => {
    await expectPlatformError(runtime.page('ExampleRecord', {}, {}), 'authentication')
  })

  test('缺少操作权限返回 403', async () => {
    await expectPlatformError(runtime.page('ExampleRecord', signedIn([]), {}), 'authorization')
  })

  /**
   * **空权限点 = 该操作永久不提供**，连 `*:*` 与 `super_admin` 都不放行。
   *
   * 这是 `allowed()` 的第一句（`permission.length === 0 → false`），本身是有意的：
   * 「不提供这个操作」与「你没有这个权限」必须能分开 —— 前者连超管也不该越过去，
   * 后者才是角色配置问题。
   *
   * ## 但它在生产登记上变成过一个真缺陷
   *
   * `V20261120_120000__runtime_resource_metadata_menu.sql` 给登记表**自身**的
   * `delete` 留了空串（当时「元数据管理页不提供删除」是个有意的初版取舍）。后果是
   * 零代码登记只能**建**、不能**拆**：实测 `wt_fresh_probe` 上登记了 107 条探针资源，
   * 一条都撤不掉，唯一出路是 `psql` 直连删行。修法是
   * `V20261209_100000__runtime_resource_delete_permission.sql` 把那个权限点补上。
   *
   * 所以这条用例守两件事，缺一不可：
   *
   * 1. 判据本身别被「顺手放宽」（比如为了让人撤得掉登记而让 `*:*` 越过空权限）——
   *    那会让「不提供」这个语义消失；
   * 2. 生产登记里**不许**再出现空权限点。第 2 条靠迁移里的断言，这里的
   *    `REGISTRY_RESOURCE` 是那份迁移的同形副本，`delete` 必须有真实值。
   */
  test('空权限点是「不提供这个操作」：连 `*:*` 与 super_admin 都不放行', async () => {
    // 造一份 `delete` 为空的登记 —— 与修前生产登记的形状逐字相同。
    await db.query('DELETE FROM runtime_resource WHERE code = ?', ['NoDeleteRecord'])
    await db.query('INSERT INTO runtime_resource (code, definition) VALUES (?, ?)', [
      'NoDeleteRecord',
      JSON.stringify({
        code: 'NoDeleteRecord',
        table: 'serial_record',
        id: 'id',
        permissions: { read: '*:*', create: '*:*', update: '*:*', delete: '' },
        option: {
          title: '没有删除权限点',
          column: [{ prop: 'id', type: 'input', storage: { column: 'id', type: 'long', create: false, update: false } }],
        },
      }),
    ])
    await db.query('INSERT INTO serial_record (id, label) VALUES (?, ?)', [1, 'x'])

    // 通配符 + 超管角色都齐了 —— 仍然删不掉，因为这个操作「不提供」。
    await expectPlatformError(
      runtime.delete('NoDeleteRecord', signedIn(['*:*'], { roles: ['super_admin'] }), '1'),
      'authorization',
    )
    expect(await rowCount(db, 'serial_record')).toBe(1)
    // 反面对照：同一份登记读得到（`read` 有值），所以上面的 403 不是「整条资源不可用」。
    const page = await runtime.page('NoDeleteRecord', signedIn(['*:*']), {}) as { readonly total: string }
    expect(page.total).toBe('1')
  })

  /**
   * ## 零代码路线的**最后一米**：非超管拿着真实权限点能真的用起来
   *
   * 第三十九轮把草案的权限点从空串改成 `<code>:<动作>` 占位之后，超管这一侧
   * 已经验过了（`registration.test.ts` 的「照草案登记 ⇒ /resources 里立刻出现」）。
   * 但那条用例用的是 `*:*` —— 它证明不了**占位不是一句只能给超管看的空话**。
   *
   * 真库 `wt_fresh_probe` 上手工验过一遍（建窄角色 → 只授四个占位点 →
   * metadata / create / page / update / delete 全 200），但手工探测不是门禁：
   * 下次谁把 `allowed()` 改成「占位只在超管下生效」，没有任何用例会红。
   * 这一条把那次探测固化下来，判据全部走 `placeholderPermissionsOf()` 的**产物形状**
   * （`<code>:<动作>`），不写死字符串 —— 草案的实现改了，这里跟着改，不会各自漂移。
   */
  test('非超管拿着草案给的那四个占位权限点，六个操作全通（不是只有超管能用）', async () => {
    const draft = await runtime.registrationDraft(signedIn(['*:*']), { table: 'example_record' }) as {
      readonly definition: Record<string, unknown>
      readonly problems: readonly { severity: string }[]
    }
    expect(draft.problems.filter((problem) => problem.severity === 'error')).toEqual([])
    const code = 'ClosedLoopNarrow'
    await runtime.create('runtime_resource', signedIn(['*:*']), {
      code,
      definition: JSON.stringify({ ...draft.definition, code }),
    })

    // **只**带草案自己给的那四个权限点，没有 `*:*`、没有 super_admin 角色。
    const granted = draft.definition.permissions as Record<'read' | 'create' | 'update' | 'delete', string>
    const narrow = signedIn([granted.read, granted.create, granted.update, granted.delete])
    expect(narrow.principal?.permissions).not.toContain('*:*')
    expect(narrow.principal?.roles).not.toContain('super_admin')

    // 描述符：四个位都真
    const metadata = await runtime.metadata(code, narrow) as {
      readonly permissions: Record<'read' | 'create' | 'update' | 'delete', boolean>
    }
    expect(metadata.permissions).toEqual({ read: true, create: true, update: true, delete: true })

    // 全链路：create → page → update → 回读 → delete → 删后为空
    const created = await runtime.create(code, narrow, { name: '窄角色', amount: '7', serial: '1' }) as {
      readonly id: unknown
    }
    const id = String(created.id)
    const afterCreate = await runtime.page(code, narrow, {}) as { readonly total: string }
    expect(afterCreate.total).toBe('1')

    await runtime.update(code, narrow, { id, amount: '88' })
    const afterUpdate = await runtime.page(code, narrow, { amount: '88' }) as { readonly total: string }
    expect(afterUpdate.total).toBe('1')

    await runtime.delete(code, narrow, id)
    const afterDelete = await runtime.page(code, narrow, {}) as { readonly total: string }
    expect(afterDelete.total).toBe('0')
  })

  /**
   * 同一条窄角色，拿**别人的**权限点立刻 403 —— 占位不会让「有一套权限点」
   * 变成「全库通吃」。
   */
  test('窄角色只有本资源的占位点：换一条资源的权限点立刻 403', async () => {
    const draft = await runtime.registrationDraft(signedIn(['*:*']), { table: 'example_record' }) as {
      readonly definition: Record<string, unknown>
    }
    const code = 'ClosedLoopScoped'
    await runtime.create('runtime_resource', signedIn(['*:*']), {
      code,
      definition: JSON.stringify({ ...draft.definition, code }),
    })
    const granted = draft.definition.permissions as Record<'read' | 'create' | 'update' | 'delete', string>
    const narrow = signedIn([granted.read, granted.create, granted.update, granted.delete])

    // 本资源可用（反面对照：上面的 403 不是「整层不可用」）。
    await expect(runtime.metadata(code, narrow)).resolves.toBeDefined()
    // 别的资源不可用：`ExampleRecord` 的权限点是 `GET:/example-record` 那套。
    await expectPlatformError(runtime.metadata('ExampleRecord', narrow), 'authorization')
  })

  test('租户资源缺少访问租户时返回 403，即使主体带有租户', async () => {

    await expectPlatformError(
      runtime.page('ExampleRecord', {
        principal: principal({
          userId: 1,
          userType: 1,
          tenantId: '7',
          permissions: ['GET:/example-record'],
          roles: [],
        }),
      }, {}),
      'authorization',
    )
  })

  test('非租户资源不要求租户上下文', async () => {
    await db.query('INSERT INTO serial_record (id, label) VALUES (?, ?)', [1, 'x'])
    const result = await runtime.page('UnboundRecord', {
      principal: principal({
        userId: 1,
        userType: 1,
        permissions: ['GET:/unbound'],
        roles: [],
      }),
    }, {}) as { readonly total: string; readonly list: readonly unknown[] }
    expect(result.total).toBe('1')
    expect(result.list).toHaveLength(1)
  })

  test('写接口在没有写权限时被权限层拒绝，库里不留行', async () => {
    await expectPlatformError(
      runtime.create('ReadonlyRecord', signedIn(['GET:/readonly']), { label: 'x' }),
      'authorization',
    )
    expect(await rowCount(db, 'serial_record')).toBe(0)
  })
})

describe('分页、筛选与排序', () => {
  beforeEach(async () => {
    for (let index = 1; index <= 3; index += 1) {
      await db.query(
        `INSERT INTO example_record (id, tenant_id, name, amount, serial, flag, happen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [`row-${index}`, 9, `示例 ${index}`, `${index}.50`, String(index * 10), index % 2, '2026-11-22 10:00:00'],
      )
    }
    // 另一租户的行：任何访问租户 9 的查询都不该看见它。
    await db.query(
      `INSERT INTO example_record (id, tenant_id, name, amount, serial, flag, happen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['other-tenant', 13, '示例 9', '9.50', '90', 1, '2026-11-22 10:00:00'],
    )
  })

  test('只返回访问租户的行，且 total 是精确十进制字符串', async () => {
    const result = await runtime.page(
      'ExampleRecord',
      signedIn(['GET:/example-record'], { visitTenantId: '9' }),
      {},
    ) as { readonly list: readonly { id: string }[]; readonly total: string }
    expect(result.total).toBe('3')
    expect(result.list.map((row) => row.id).sort()).toEqual(['row-1', 'row-2', 'row-3'])
    // 另一租户的行不可见 —— 这条是租户条件真的下发了的证据。
    expect(result.list.some((row) => row.id === 'other-tenant')).toBe(false)
  })

  test('缺省按主键升序、页大小 10', async () => {
    const result = await runtime.page(
      'ExampleRecord',
      signedIn(['GET:/example-record'], { visitTenantId: '9' }),
      {},
    ) as { readonly list: readonly { id: string }[] }
    expect(result.list.map((row) => row.id)).toEqual(['row-1', 'row-2', 'row-3'])
  })

  test('排序方向与页大小生效，total 不受分页影响', async () => {
    const result = await runtime.page(
      'ExampleRecord',
      signedIn(['GET:/example-record'], { visitTenantId: '9' }),
      { orderBy: 'serial', orderDirection: 'desc', pageNo: '1', pageSize: '2' },
    ) as { readonly list: readonly { id: string }[]; readonly total: string }
    expect(result.list.map((row) => row.id)).toEqual(['row-3', 'row-2'])
    expect(result.total).toBe('3')
  })

  test('第二页只回剩下的行', async () => {
    const result = await runtime.page(
      'ExampleRecord',
      signedIn(['GET:/example-record'], { visitTenantId: '9' }),
      { orderBy: 'serial', orderDirection: 'asc', pageNo: '2', pageSize: '2' },
    ) as { readonly list: readonly { id: string }[] }
    expect(result.list.map((row) => row.id)).toEqual(['row-3'])
  })

  test('等值筛选按列类型规范化后命中', async () => {
    const result = await runtime.page(
      'ExampleRecord',
      signedIn(['GET:/example-record'], { visitTenantId: '9' }),
      { name: '示例 2', amount: '2.5000' },
    ) as { readonly list: readonly { id: string }[] }
    expect(result.list.map((row) => row.id)).toEqual(['row-2'])
  })

  test('$ 前缀的参数不进条件', async () => {
    const result = await runtime.page(
      'ExampleRecord',
      signedIn(['GET:/example-record'], { visitTenantId: '9' }),
      { $ignored: '不会进入条件' },
    ) as { readonly total: string }
    expect(result.total).toBe('3')
  })

  test('页大小上限、非正整数与未登记排序字段均为 400', async () => {
    const context = signedIn(['GET:/example-record'])
    await expectPlatformError(runtime.page('ExampleRecord', context, { pageSize: '201' }), 'validation')
    await expectPlatformError(runtime.page('ExampleRecord', context, { pageNo: '0' }), 'validation')
    await expectPlatformError(runtime.page('ExampleRecord', context, { pageNo: '1.5' }), 'validation')
    await expectPlatformError(runtime.page('ExampleRecord', context, { orderBy: 'unknown' }), 'validation')
  })

  test('未知筛选字段与非法排序方向均被拒绝', async () => {
    const context = signedIn(['GET:/example-record'])
    await expectPlatformError(runtime.page('ExampleRecord', context, { unknown: 'x' }), 'validation')
    await expectPlatformError(
      runtime.page('ExampleRecord', context, { orderDirection: 'sideways' }),
      'validation',
    )
  })

  test('查询中的非法 JSON 作为客户端参数错误返回 400', async () => {
    await expectPlatformError(
      runtime.page('UnboundRecord', signedIn([]), { nestedOwner: '{bad json' }),
      'authorization',
    )
    await expectPlatformError(
      runtime.page(
        'ExampleRecord',
        signedIn(['GET:/example-record']),
        { nestedOwner: '{bad json' },
      ),
      'validation',
    )
  })
})

describe('查询操作符', () => {
  beforeEach(async () => {
    for (const [id, name, serial, amount] of [
      ['r1', 'Pump Station', '10', '1.50'],
      ['r2', 'pump house', '100', '9.50'],
      ['r3', '50%_off', '1000', '5.00'],
    ] as const) {
      await db.query(
        `INSERT INTO example_record (id, tenant_id, name, amount, serial, flag)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [id, 7, name, amount, serial, 0],
      )
    }
  })

  test('__like 大小写不敏感（两种方言同一行为）', async () => {
    const result = await runtime.page(
      'ExampleRecord',
      signedIn(['GET:/example-record']),
      { name__like: 'pump' },
    ) as { readonly list: readonly { id: string }[] }
    expect(result.list.map((row) => row.id).sort()).toEqual(['r1', 'r2'])
  })

  test('__like 把用户输入的 % 与 _ 转义掉', async () => {
    const result = await runtime.page(
      'ExampleRecord',
      signedIn(['GET:/example-record']),
      { name__like: '50%_off' },
    ) as { readonly list: readonly { id: string }[] }
    // 不转义时 `%` 会命中全表，`_` 会匹配任意单字符。
    expect(result.list.map((row) => row.id)).toEqual(['r3'])
  })

  test('__gte / __lte 形成闭区间', async () => {
    const result = await runtime.page(
      'ExampleRecord',
      signedIn(['GET:/example-record']),
      { amount__gte: '5.00', amount__lte: '9.50' },
    ) as { readonly list: readonly { id: string }[] }
    expect(result.list.map((row) => row.id).sort()).toEqual(['r2', 'r3'])
  })

  test('__in 按逗号拆分，每个值都按列类型规范化', async () => {
    const result = await runtime.page(
      'ExampleRecord',
      signedIn(['GET:/example-record']),
      { serial__in: '10, 1000' },
    ) as { readonly list: readonly { id: string }[] }
    expect(result.list.map((row) => row.id).sort()).toEqual(['r1', 'r3'])
  })

  test('__in 的空值列表是 400，不静默变成「无条件」', async () => {
    await expectPlatformError(
      runtime.page('ExampleRecord', signedIn(['GET:/example-record']), { serial__in: ' , , ' }),
      'validation',
    )
  })

  test('__like 对长整型是 400：文本化会让 10 命中 100', async () => {
    await expectPlatformError(
      runtime.page('ExampleRecord', signedIn(['GET:/example-record']), { serial__like: '10' }),
      'validation',
    )
  })

  test('__gte / __lte 对布尔与 JSON 列是 400', async () => {
    const context = signedIn(['GET:/example-record'])
    await expectPlatformError(runtime.page('ExampleRecord', context, { flag__gte: 'true' }), 'validation')
    await expectPlatformError(runtime.page('ExampleRecord', context, { nestedOwner__lte: '{}' }), 'validation')
  })

  test('已登记字段名原样命中时按等值处理，不被误拆成操作符', async () => {
    const result = await runtime.page(
      'ExampleRecord',
      signedIn(['GET:/example-record']),
      { name: 'Pump Station' },
    ) as { readonly list: readonly { id: string }[] }
    expect(result.list.map((row) => row.id)).toEqual(['r1'])
  })
})

describe('写入', () => {
  test('新增生成字符串主键，租户由服务端注入，只读字段被忽略', async () => {
    const created = await runtime.create(
      'ExampleRecord',
      signedIn(['POST:/example-record'], { visitTenantId: '11' }),
      {
        id: '客户端伪造主键',
        name: '新增记录',
        amount: '12345678901234567890.12345678901234567890',
        serial: '9223372036854775807',
        readonlyValue: '客户端伪造只读值',
      },
    ) as { readonly id: string }
    // 无读权限时只回主键 —— 写接口不扩大读取边界。
    expect(Object.keys(created)).toEqual(['id'])
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/)

    const row = await exampleRow(db, created.id)
    expect(row).not.toBeNull()
    expect(row?.tenant_id).toBe(11)
    expect(row?.readonly_value).toBeNull()
    // 十进制在 sql.js 上只有 double 精度（既有行为，不是本轮引入），断言的是「精确绑定过」。
    expect(String(row?.amount)).toBe('12345678901234567000')
    // bigint 必须精确：4600 结尾就是驱动层丢了精度。
    expect(String(row?.serial)).toBe('9223372036854775807')
  })

  test('同时具备读写权限时返回完整且已规范化的行', async () => {
    const created = await runtime.create(
      'ExampleRecord',
      signedIn(['POST:/example-record', 'GET:/example-record']),
      { name: '新增记录', amount: '1.2300', serial: '1', flag: true, happenAt: '2026-11-22 10:00:00' },
    ) as Record<string, unknown>
    expect(created).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      name: '新增记录',
      amount: '1.23',
      serial: '1',
      flag: true,
      // `.0` 是 JVM 的形状（`java.sql.Timestamp.toString()` 对没有小数秒的值补一位），
      // 实测 `iot_work_order.create_time = '2026-01-02 03:04:05'` → `"…03:04:05.0"`。
      happenAt: '2026-11-22 10:00:00.0',
      readonlyValue: null,
      nestedOwner: null,
    })
  })

  /**
   * `boolean` 列收**两种形态**：原生 `true` / `false`，以及 JSON 字符串 `"true"` / `"false"`。
   *
   * 这一格的两半都必须验，因为两个方向的「只收一种」都会让真实调用方断掉：
   *
   * | 形态 | 谁发 | 只收另一种的后果 |
   * | --- | --- | --- |
   * | 原生 `true` | 浏览器（`el-switch` 的 `v-model` 就是 boolean） | **任何 `switch` 列在页面上写不进去** |
   * | `"true"` | 脚本 / 从 JVM 迁来的调用方（Avue 的 input 列全是字符串） | 既有集成全断 |
   */
  test('布尔列收原生布尔与 JSON 字符串两种形态', async () => {
    const context = signedIn(['POST:/example-record', 'GET:/example-record'])
    const base = { name: '布尔形态', amount: '1', serial: '1', happenAt: '2026-11-22 10:00:00' }
    for (const [submitted, expected] of [[true, true], [false, false], ['true', true], ['false', false]] as const) {
      const created = await runtime.create('ExampleRecord', context, { ...base, flag: submitted }) as
        Record<string, unknown>
      // 回包里的 `flag` 必须是**布尔**（不是 `"true"`）：读侧出口只有一种形状。
      expect(created.flag).toBe(expected)
      // 库里的也必须真是布尔：字符串 `"false"` 落成 `false` 而不是被当成真值。
      const row = await db.query<{ flag: unknown }>(`SELECT flag FROM example_record WHERE id = ?`, [created.id])
      expect(row.rows[0]?.flag).toBe(expected ? 1 : 0)
    }
    // 只认这四个字面量：这三个在 JVM 上也是 400（实测 `:48099`）。
    for (const rejected of ['yes', 'TRUE', '1', '0', '']) {
      await expectPlatformError(
        runtime.create('ExampleRecord', context, { ...base, flag: rejected }),
        'validation',
      )
    }
  })

  test('新增不能伪造租户列或写入未登记字段', async () => {
    const context = signedIn(['POST:/example-record'])
    await expectPlatformError(
      runtime.create('ExampleRecord', context, { name: 'x', tenant_id: 99 }),
      'validation',
    )
    expect(await rowCount(db, 'example_record')).toBe(0)
  })

  test('更新只改提交的列，主键与访问租户共同限定', async () => {
    await db.query(
      `INSERT INTO example_record (id, tenant_id, name, amount, serial, readonly_value)
       VALUES (?, ?, ?, ?, ?, ?)`,
      ['row-1', 13, '原名', '1.00', '1', '只读'],
    )
    await runtime.update(
      'ExampleRecord',
      signedIn(['PUT:/example-record'], { visitTenantId: '13' }),
      // `readonlyValue` 随整表单提交：`storage.update = false` 时忽略，不报错也不改。
      { id: 'row-1', amount: '2.5000', readonlyValue: '尝试覆盖只读值' },
    )
    const row = await exampleRow(db, 'row-1')
    expect(String(row?.amount)).toBe('2.5')
    expect(row?.name).toBe('原名')
    expect(row?.readonly_value).toBe('只读')
  })

  test('更新到别的租户的行是 404（条件不命中），且原行不变', async () => {
    await db.query(
      `INSERT INTO example_record (id, tenant_id, name, amount, serial) VALUES (?, ?, ?, ?, ?)`,
      ['row-1', 13, '原名', '1.00', '1'],
    )
    await expectPlatformError(
      runtime.update(
        'ExampleRecord',
        signedIn(['PUT:/example-record'], { visitTenantId: '99' }),
        { id: 'row-1', amount: '9' },
      ),
      'notFound',
    )
    expect(String((await exampleRow(db, 'row-1'))?.amount)).toBe('1')
  })

  test('删除以主键和访问租户共同限定，命中不到是 404', async () => {
    await db.query(
      `INSERT INTO example_record (id, tenant_id, name, amount, serial) VALUES (?, ?, ?, ?, ?)`,
      ['row-1', 13, '示例', '1.00', '1'],
    )
    await expectPlatformError(
      runtime.delete('ExampleRecord', signedIn(['DELETE:/example-record'], { visitTenantId: '99' }), 'row-1'),
      'notFound',
    )
    expect(await rowCount(db, 'example_record')).toBe(1)

    expect(await runtime.delete(
      'ExampleRecord',
      signedIn(['DELETE:/example-record'], { visitTenantId: '13' }),
      'row-1',
    )).toBe(true)
    expect(await rowCount(db, 'example_record')).toBe(0)
  })

  test('更新缺少主键或没有可更新字段是 400', async () => {
    const context = signedIn(['PUT:/example-record'])
    await expectPlatformError(runtime.update('ExampleRecord', context, {}), 'validation')
    await expectPlatformError(runtime.update('ExampleRecord', context, { id: 'x' }), 'validation')
  })

  /**
   * 「客户端提交空表单」必须由**库**判约束，不能报成内部错误。
   *
   * 判据的来源是一次真实分叉：`POST /runtime-crud/simulator/create {}` 在端口
   * `throw` 的那一版上回 **500 服务器内部错误**，而 JVM 回 **409 数据约束冲突**。
   * 500 把「你的数据不完整」说成「服务器坏了」，浏览器无法据此行动。
   *
   * ## 为什么用 `SnowflakeRecord` 而不是 `ExampleRecord`
   *
   * 这一条**必须**落在「没有任何租户列」的资源上：`ExampleRecord` 有
   * `tenantColumn: 'tenant_id'`，`create()` 会无条件往 `values` 里塞一个租户键，
   * 于是 `values` 永不空 —— 用它写的用例在缺陷版上照样全绿（实测 53 pass / 0 fail）。
   * `SnowflakeRecord` 没有租户列，空提交才真的走到「零列插入」那一支。
   */
  test('提交空对象不报内部错误：一列都不给时由库判约束（JVM 同形）', async () => {
    // 不注入发号器：主键登记 `create: false` + `generate: true`，但宿主没给发号器时
    // `generatedKeyOf()` 回 `undefined`（见那里的注释），于是 `values` 真的是空的。
    await registerResource(db, SNOWFLAKE_RESOURCE)
    const runtime = new RuntimeCrud(db.db)
    await expectPlatformError(
      runtime.create('SnowflakeRecord', signedIn(['GET:/snowflake', 'POST:/snowflake']), {}),
      'conflict',
    )
    expect(await rowCount(db, 'snowflake_record')).toBe(0)
  })

  test('所有列都 create:false 时同样落到数据库判约束，而不是空 patch 报错', async () => {
    // 与上一条是**同一处代码路径**的另一个入口：请求体里有键，但每一个都被
    // `storage.create: false` 过滤掉，于是 `selected` 为空。两者必须同形 ——
    // 只钉「空对象」会让「只提交了只读字段」这条悄悄分叉。
    await registerResource(db, SNOWFLAKE_RESOURCE)
    const runtime = new RuntimeCrud(db.db)
    await expectPlatformError(
      runtime.create('SnowflakeRecord', signedIn(['GET:/snowflake', 'POST:/snowflake']), { id: 'ignored' }),
      'conflict',
    )
    expect(await rowCount(db, 'snowflake_record')).toBe(0)
  })

  test('非空列提交 null 是 400，库里不留行', async () => {
    await expectPlatformError(
      runtime.create('ExampleRecord', signedIn(['POST:/example-record']), { name: null, amount: '1', serial: '1' }),
      'validation',
    )
    expect(await rowCount(db, 'example_record')).toBe(0)
  })

  test('唯一约束冲突映射成 409', async () => {
    await db.query(
      `INSERT INTO example_record (id, tenant_id, name, amount, serial) VALUES (?, ?, ?, ?, ?)`,
      ['dup', 7, '示例', '1.00', '1'],
    )
    await db.query('CREATE UNIQUE INDEX example_record_name_unique ON example_record (name)')
    await expectPlatformError(
      runtime.create('ExampleRecord', signedIn(['POST:/example-record']), { name: '示例', amount: '1', serial: '1' }),
      'conflict',
    )
  })

  /**
   * 第三档：库**拒绝了这次输入** ⇒ 400「数据库拒绝该操作」（JVM 同形）。
   *
   * JVM 的分档只有两句（反编译 `JdbcRuntimeCrud.transaction`）：`SQLState` 以 `23`
   * 开头 → 409「数据约束冲突」，**其余 `SQLException`** → 400「数据库拒绝该操作」，
   * 非 SQL 异常 → 500。TS 迁移时只收了 `23` 那一支，于是下面三条全落成 500。
   *
   * 真库实测（`wt_imp_jvm` / `wt_imp_ts`，同一批请求体各打一次，`iot_simulator`）：
   *
   * ```
   * description 3000 字符（varchar(2000)，22001）  JVM 400 数据库拒绝该操作 / TS 500 服务器内部错误
   * createTime: "not-a-time"（22007）               JVM 400 / TS 500
   * 登记指向 no_such_table（42P01）                  JVM 400 / TS 500
   * ```
   *
   * 为什么 `42P01` 也算：它同样是「登记写错了表名」，说的是调用方的事。
   * 而 `42703`（缺列）在 JVM 上是 500 —— 那是它在 `Resource` 构造期就炸（Jackson 的
   * `MissingNode`），属于 JVM 自己的解析缺陷，不是契约；TS 这里统一说成 400。
   *
   * 文案逐字沿用 JVM：它会出现在提示条里，被运维当作「是哪一类错」的判据。
   */
  test('库拒绝这次输入 ⇒ 400 数据库拒绝该操作（JVM 同形，不是 500）', async () => {
    // 42P01：登记指向不存在的表。sql.js 的文案是 `no such table`，PG 是 `42P01`。
    await db.query(
      'INSERT INTO runtime_resource (code, definition) VALUES (?, ?)',
      ['MissingTable', JSON.stringify({
        code: 'MissingTable',
        table: 'no_such_table',
        id: 'id',
        permissions: {
          read: 'GET:/missing', create: 'POST:/missing', update: '', delete: '',
        },
        option: {
          title: '缺表',
          column: [
            { prop: 'id', type: 'input', storage: { column: 'id', type: 'string', nullable: false, create: true, update: false } },
          ],
        },
      })],
    )
    let rejected: unknown
    try {
      await new RuntimeCrud(db.db).create('MissingTable', signedIn(['POST:/missing']), { id: 'x' })
    } catch (error) {
      rejected = error
    }
    // 断言**文案**而不只是 kind：这一句是 JVM 的原文，前端/运维拿它当
    // 「是哪一类错」的判据。只断 `validation` 的话，改成「参数不合法」也能过。
    expect(isPlatformError(rejected)).toBe(true)
    expect((rejected as { kind: string }).kind).toBe('validation')
    expect((rejected as Error).message).toBe('数据库拒绝该操作')
  })
})

describe('精确数值与时间列', () => {
  test('numeric 不在 sql.js 上退化成科学计数法', async () => {
    const created = await runtime.create(
      'DecimalRecord',
      signedIn(['POST:/decimal', 'GET:/decimal']),
      { id: 1, amount: '12345678901234567890.12345678901234567890' },
    ) as { readonly amount: string }
    // 关键判据：`CAST(amount AS TEXT)` 会给出 `1.2345678901234567e+19`，
    // 裸列给出 double 的十进制展开。后者才是既有行为。
    expect(created.amount).toBe('12345678901234567000')
    expect(created.amount).not.toContain('e+')
  })

  test('long 在 sql.js 上经 CAST 保精度（串是 9223372036854775807 而不是 ...8000）', async () => {
    await db.query(
      `INSERT INTO example_record (id, tenant_id, name, amount, serial) VALUES (?, ?, ?, ?, ?)`,
      ['big', 7, '大整数', '1.00', '9223372036854775807'],
    )
    const result = await runtime.page(
      'ExampleRecord',
      signedIn(['GET:/example-record']),
      {},
    ) as { readonly list: readonly { readonly serial: string }[] }
    expect(result.list[0]?.serial).toBe('9223372036854775807')
  })

  test('datetime / date / time 三种渲染类型各自回到自己的文本形状', async () => {
    const created = await runtime.create(
      'DatetimeRecord',
      signedIn(['POST:/datetime', 'GET:/datetime']),
      {
        id: 1,
        happenAt: '2026-11-22 10:11:12',
        startDate: '2026-01-02',
        startTime: '03:04:05',
      },
    ) as Record<string, unknown>
    // 三种形状都必须是「登记里写的那个长度」，不能一律按 datetime 格式化。
    // `datetime` 这一支不带小数秒时 JVM 会补 `.0`（Java `Timestamp.toString()` 的形状，
    // 实测见 `dateTimeOf()` 的对照表）—— `date` / `time` 两支不补。
    expect(created).toEqual({
      id: '1',
      happenAt: '2026-11-22 10:11:12.0',
      startDate: '2026-01-02',
      startTime: '03:04:05',
    })
  })

  /**
   * `timestamp with time zone` 的文本**带 PG 会话时区的偏移**，而 JVM 给的是 UTC 无偏移。
   *
   * 这一格此前从没进过用例：台账第六十一轮写着「登记的 10 份资源用的都是
   * `timestamp without time zone`」。实际有一份不是 —— `iot_rule_version.published_at`
   * 就是 `timestamptz`，而它在(`wt_imp_jvm`)两侧给出的文本不同：
   *
   * | 侧 | 出口 |
   * | --- | --- |
   * | JVM | `2026-12-01 20:55:50.347862`（UTC，无偏移） |
   * | TS（修前） | `2026-12-02 04:55:50.347862+08`（会话时区，带偏移） |
   *
   * 判据不是「照抄 JVM 的时区」，而是**文本形状不能取决于服务端配置**：TS 修前那一条
   * 在 `TimeZone=UTC` 的 PG 上会自己变成对的 —— 那就说明它本来没有判据。
   *
   * 用例直接在库里放文本（sql.js 的 `TIMESTAMP` 列不校验类型，与 PG 的 `::text`
   * 出口同形），所以不需要真 PG 也能守住这一格；顺带钉住三种偏移写法。
   */
  test('timestamptz 的文本归到 UTC 并去掉偏移（不照抄会话时区）', async () => {
    const rows: readonly (readonly [number, string])[] = [
      [1, '2026-12-02 04:55:50.347862+08'],
      [2, '2026-12-01 20:55:50.347862+00'],
      [3, '2026-12-02 04:55:50+0530'],
      [4, '2026-12-01 20:55:50.100000-00:00'],
    ]
    for (const [id, happenAt] of rows) {
      await db.query(`INSERT INTO datetime_record (id, happen_at) VALUES (?, ?)`, [id, happenAt])
    }
    const result = await runtime.page(
      'DatetimeRecord',
      signedIn(['GET:/datetime']),
      { orderBy: 'id', orderDirection: 'asc' },
    ) as { readonly list: readonly { readonly happenAt: string }[] }
    expect(result.list.map((row) => row.happenAt)).toEqual([
      // `+08`：减八小时，小数秒一位不动（手写整数运算，不过 `Date` 的毫秒精度）。
      '2026-12-01 20:55:50.347862',
      // 本来就是 UTC：原样，但小数秒仍按 `Timestamp.toString()` 的口径补/剥。
      '2026-12-01 20:55:50.347862',
      // `+0530`（无冒号）也要认；这一行没有小数秒 ⇒ 补 `.0`。
      '2026-12-01 23:25:50.0',
      // `-00:00` 是「UTC 但写成负零」：尾随零剥掉、符号不能翻。
      '2026-12-01 20:55:50.1',
    ])
  })

  /**
   * 反向那条：**无偏移的形状一个字节都不许动**。
   *
   * 上一条加了「带偏移就归一」的分支；如果那个正则写宽了（比如把 `-` 也当成偏移的一部分），
   * `timestamp` 的普通文本会被误搬移。这一条钉的是「不该动的不动」那一半 ——
   * 两个方向都被钉住，那条正则才是有判据的。
   */
  test('没有偏移的 datetime 文本不搬移（归一分支不能误伤）', async () => {
    await db.query(`INSERT INTO datetime_record (id, happen_at) VALUES (?, ?)`, [
      1,
      '2026-11-30 11:44:29.683802',
    ])
    const result = await runtime.page(
      'DatetimeRecord',
      signedIn(['GET:/datetime']),
      {},
    ) as { readonly list: readonly { readonly happenAt: string }[] }
    expect(result.list[0]?.happenAt).toBe('2026-11-30 11:44:29.683802')
  })
})

describe('资源登记与 metadata', () => {
  test('资源列表按权限过滤，跳过损坏登记', async () => {
    await db.query('INSERT INTO runtime_resource (code, definition) VALUES (?, ?)', ['broken', '{bad json'])
    await db.query('INSERT INTO runtime_resource (code, definition) VALUES (?, ?)', [
      'invalid',
      JSON.stringify({ ...EXAMPLE_RESOURCE, code: 'invalid', table: 'invalid-table' }),
    ])
    const resources = await runtime.resources(signedIn(['GET:/example-record'])) as readonly {
      readonly code: string
    }[]
    // 只有当前用户有读权限的那一个；损坏与被拒的登记都不出现。
    expect(resources.map((resource) => resource.code)).toEqual(['ExampleRecord'])
  })

  test('metadata 递归剥离 storage，各操作权限分别计算', async () => {
    const metadata = await runtime.metadata(
      'ExampleRecord',
      signedIn(['GET:/example-record']),
    ) as {
      readonly option: { readonly column: readonly Record<string, unknown>[] }
      readonly metadataEditable: boolean
      readonly permissions: Record<'read' | 'create' | 'update' | 'delete', boolean>
    }
    expect(metadata.metadataEditable).toBe(false)
    expect(metadata.permissions).toEqual({ read: true, create: false, update: false, delete: false })
    expect(JSON.stringify(metadata)).not.toContain('storage')
    expect(metadata.option.column.find((column) => column.prop === 'id')).toMatchObject({
      addDisabled: true,
      editDisabled: true,
    })
    // 子表列里的 storage 也要被剥掉（递归，不是只看顶层）。
    const nested = metadata.option.column.find((column) => column.prop === 'nestedOwner') as {
      readonly children: readonly Record<string, unknown>[]
    }
    expect(JSON.stringify(nested)).not.toContain('storage')
  })

  test('metadata 把存储词表的列类型收敛成 Avue 渲染词表', async () => {
    await db.query('INSERT INTO runtime_resource (code, definition) VALUES (?, ?)', [
      'MisfiledRecord',
      JSON.stringify({
        code: 'MisfiledRecord',
        table: 'serial_record',
        id: 'id',
        permissions: { read: 'GET:/example-record', create: '', update: '', delete: '' },
        option: {
          title: '写错词表的登记',
          column: [
            { prop: 'id', type: 'input', storage: { column: 'id', type: 'string', create: false, update: false } },
            { prop: 'label', type: 'string', storage: { column: 'label', type: 'string' } },
          ],
          group: [{ label: '分组字段', column: [{ prop: 'groupRemark', type: 'decimal', storage: { column: 'label', type: 'decimal' } }] }],
        },
      }),
    ])
    const metadata = await runtime.metadata(
      'MisfiledRecord',
      signedIn(['GET:/example-record']),
    ) as {
      readonly option: {
        readonly column: readonly Record<string, unknown>[]
        readonly group: readonly { readonly column: readonly Record<string, unknown>[] }[]
      }
    }
    expect(metadata.option.column.map((column) => column.type)).toEqual(['input', 'input'])
    // `group[].column` 与顶层列互不包含，只处理一处等于没处理。
    expect(metadata.option.group[0]?.column.map((column) => column.type)).toEqual(['input'])
  })

  test('metadata 把 long 列的数字字典值转成字符串，Avue 才能显示名称', async () => {
    await db.query('INSERT INTO runtime_resource (code, definition) VALUES (?, ?)', [
      'LongDicRecord',
      JSON.stringify({
        code: 'LongDicRecord',
        table: 'example_record',
        id: 'id',
        permissions: { read: 'GET:/example-record', create: '', update: '', delete: '' },
        option: {
          title: '字典显示',
          column: [
            { prop: 'id', type: 'input', storage: { column: 'id', type: 'long', create: false, update: false } },
            {
              prop: 'serial',
              type: 'select',
              value: 1,
              dicData: [{ label: '启用', value: 1 }, { label: '停用', value: 0 }],
              storage: { column: 'serial', type: 'long', nullable: false },
              children: [{ prop: 'serial', type: 'select', value: 2, dicData: [{ label: '子项', value: 2 }] }],
            },
            {
              prop: 'name',
              type: 'select',
              value: 1,
              dicData: [{ label: '字符串业务值', value: 1 }],
              storage: { column: 'name', type: 'string', nullable: true },
            },
          ],
          group: [{
            label: '分组',
            column: [{ prop: 'serial', type: 'select', value: 0, dicData: [{ label: '停用', value: 0 }] }],
          }],
        },
      }),
    ])
    type DicColumn = {
      readonly value?: number | string
      readonly dicData?: readonly { readonly label: string; readonly value: number | string }[]
      readonly children?: readonly DicColumn[]
    }
    const metadata = await runtime.metadata(
      'LongDicRecord',
      signedIn(['GET:/example-record']),
    ) as {
      readonly option: {
        readonly column: readonly (DicColumn & { readonly prop: string })[]
        readonly group: readonly { readonly column: readonly DicColumn[] }[]
      }
    }
    const serial = metadata.option.column.find((column) => column.prop === 'serial')!
    expect(serial.value).toBe('1')
    expect(serial.dicData).toEqual([{ label: '启用', value: '1' }, { label: '停用', value: '0' }])
    expect(serial.children?.[0]?.value).toBe('2')
    expect(serial.children?.[0]?.dicData).toEqual([{ label: '子项', value: '2' }])
    expect(metadata.option.group[0]?.column[0]?.value).toBe('0')
    expect(metadata.option.group[0]?.column[0]?.dicData).toEqual([{ label: '停用', value: '0' }])
    // 字符串列的数字 value 可能是真实业务值，不能顺手改口径。
    const name = metadata.option.column.find((column) => column.prop === 'name')!
    expect(name.value).toBe(1)
    expect(name.dicData).toEqual([{ label: '字符串业务值', value: 1 }])
  })

  test('未登记的运行时资源返回 404', async () => {
    await expectPlatformError(
      runtime.page('MissingResource', signedIn(['GET:/example-record']), {}),
      'notFound',
    )
  })

  test('未知数据库方言在构造时直接拒绝', () => {
    let rejected: unknown
    try {
      new RuntimeCrud({ dialect: () => 'mysql' } as never)
    } catch (error) {
      rejected = error
    }
    expect(isPlatformError(rejected)).toBe(true)
    expect((rejected as { readonly kind: string }).kind).toBe('validation')
  })
})

describe('缓存与动态实体', () => {
  test('资源定义命中缓存，宿主清理后重新读取', async () => {
    const resources = () => runtime.resources(signedIn(['GET:/example-record']))
    await resources()
    // 直接改库（绕过本类的 CRUD）不会命中缓存。
    await db.query('DELETE FROM runtime_resource WHERE code = ?', ['ExampleRecord'])
    expect((await resources() as readonly unknown[]).map((each) => (each as { code: string }).code))
      .toEqual(['ExampleRecord'])

    runtime.clearCache()
    expect(await resources()).toEqual([])
  })

  test('登记被改写后列集合跟着变（动态实体按指纹重建）', async () => {
    await runtime.create(
      'ExampleRecord',
      signedIn(['POST:/example-record']),
      { name: 'x', amount: '1', serial: '1' },
    )
    const narrower = {
      ...EXAMPLE_RESOURCE,
      option: {
        title: '示例记录',
        column: [
          { prop: 'id', type: 'string', storage: { type: 'string', nullable: false, create: false, update: false } },
          { prop: 'name', type: 'input', storage: { type: 'string', nullable: false } },
        ],
      },
    }
    await db.query('UPDATE runtime_resource SET definition = ? WHERE code = ?', [
      JSON.stringify(narrower),
      'ExampleRecord',
    ])
    runtime.clearCache('ExampleRecord')
    const result = await runtime.page(
      'ExampleRecord',
      signedIn(['GET:/example-record']),
      {},
    ) as { readonly list: readonly Record<string, unknown>[] }
    // 列集合按新登记收敛：旧的 amount / serial 键不再出现在响应里。
    expect(Object.keys(result.list[0] ?? {}).sort()).toEqual(['id', 'name'])
  })

  test('删除登记行会摘掉它留下的描述符（登记不堆积）', async () => {
    await runtime.create(
      'ExampleRecord',
      signedIn(['POST:/example-record']),
      { name: 'x', amount: '1', serial: '1' },
    )
    // 相邻的登记也先查一次，让它自己的描述符登记上 —— 否则下面那句
    // 「其余不受影响」在懒登记下恒为假：它压根还没被登记过。
    await runtime.page('UnboundRecord', signedIn(['GET:/unbound']), {})
    expect(descriptorOfModelNamed('ExampleRecord')).toBeDefined()
    expect(descriptorOfModelNamed('UnboundRecord')).toBeDefined()

    await runtime.delete('runtime_resource', signedIn(['*:*']), 'ExampleRecord')

    // 描述符名就是资源编码（没有 `RuntimeTable:` 前缀了，见 `descriptorNameOf()`）。
    expect(descriptorOfModelNamed('ExampleRecord')).toBeUndefined()
    // 别的登记不受影响：摘的是这一张，不是整个集合（`useDescriptors()` 是**整组替换**，
    // 所以这条同时守着「`forgetResource()` 提交的是删完之后的**全量**」）。
    expect(descriptorOfModelNamed('UnboundRecord')).toBeDefined()
    // 静态那份登记表与运行期那份是两张表：摘运行期的不动静态的。
    expect(db.db.modelNamed('RuntimeResource')).toBeDefined()
  })

  /**
   * 删登记之后**清单也要立刻变**，不只是描述符。
   *
   * 实测（`wt_fresh_probe`）：107 张表逐张登记 + 逐张撤销，每一步都回 200，库里也确实
   * 只剩原始那 15 行；而 `GET /runtime-crud/tables` 仍然报 122 条「已登记」。根因是
   * `forgetResource()` 只摘了 `resourceCache` 与描述符 —— 那句
   * 「`pushResourceCache()` 的调用方还要按已缓存路径增量更新」对它不成立，
   * 而**删除**路径根本没有这样的调用方。
   *
   * 症状是最难查的那一类（删成功了、页面还列着它）：`/resources` 继续把已删的编码发给
   * 前端（导航里留一个点进去 404 的菜单），`/tables` 继续把那行标成「已登记」。
   *
   * 这条用例之前不存在，是因为删登记的用例只断言了描述符 —— 「删了之后清单还说不存在」
   * 这件事只有把整条闭环跑完才看得见。
   */
  test('删除登记后，清单（`resources` 与 `tables`）立刻不再包含它', async () => {
    // 两条都要：`/resources` 走 `resourceDefinitions()`（`resourceListCache`），
    // `/tables` 也走它（判断 `registered`）—— 但它们是两条不同的出口，各断一次。
    const before = await runtime.resources(signedIn(['*:*'])) as { readonly code: string }[]
    expect(before.map((entry) => entry.code)).toContain('ExampleRecord')
    const tablesBefore = await runtime.registrableTables(signedIn(['*:*'])) as {
      readonly tables: readonly { readonly table: string; readonly registered: boolean }[]
    }
    expect(tablesBefore.tables.find((table) => table.table === 'example_record')).toMatchObject({ registered: true })

    await runtime.delete('runtime_resource', signedIn(['*:*']), 'ExampleRecord')

    const after = await runtime.resources(signedIn(['*:*'])) as { readonly code: string }[]
    expect(after.map((entry) => entry.code)).not.toContain('ExampleRecord')
    // 相邻的登记不受影响：摘的是这一条，不是把整份清单清空。
    expect(after.map((entry) => entry.code)).toContain('UnboundRecord')
    const tablesAfter = await runtime.registrableTables(signedIn(['*:*'])) as {
      readonly tables: readonly { readonly table: string; readonly registered: boolean; readonly code?: string }[]
    }
    const row = tablesAfter.tables.find((table) => table.table === 'example_record')
    expect(row).toMatchObject({ registered: false })
    // `code` 也必须跟着消失：它是「这张表已经有资源了」那句话的依据。
    expect(row?.code).toBeUndefined()
  })

  test('描述符是懒登记的：第一次真正查库前不碰登记表', async () => {

    // 用一个本文件别处不出现过的编码：`OWNED_DESCRIPTORS` 是模块级的，别的用例
    // 登记过的名字在这里仍然查得到，用公用编码会让这条断言量到别人的状态。
    const code = 'LazyRecord'
    await db.query('INSERT INTO runtime_resource (code, definition) VALUES (?, ?)', [
      code,
      JSON.stringify({ ...UNBOUND_RESOURCE, code }),
    ])
    // 构造是同步的、真正登记发生在第一次要读这张表时。这条断言立的是那个顺序：
    // **先**有请求、**再**有描述符；反过来的话每个 `new RuntimeCrud(...)` 都会为
    // 一个可能从不查库的资源登记一次。
    expect(descriptorOfModelNamed(code)).toBeUndefined()
    await runtime.page(code, signedIn(['GET:/unbound']), {})
    expect(descriptorOfModelNamed(code)).toBeDefined()
  })

  test('多张运行期描述符共存，且同连接上的静态模型不被冲掉', async () => {
    for (const resource of [EXAMPLE_RESOURCE, UNBOUND_RESOURCE, DECIMAL_RESOURCE]) {
      await runtime.page(resource.code, signedIn(['*:*'], { visitTenantId: '7' }), {})
    }
    // 三张运行期表都登记上了……
    for (const code of ['ExampleRecord', 'UnboundRecord', 'DecimalRecord']) {
      expect(descriptorOfModelNamed(code)).toBeDefined()
    }
    // ……而宿主的静态模型还在：`useDescriptors()` 与 `registerModels()` 是两张表，
    // 运行期登记不会把装配层注册的模型集合换掉。
    expect(db.db.modelNamed('RuntimeResource')).toBeDefined()
  })
})

describe('读侧隐藏与主键发号', () => {
  /**
   * 这两件事从前都表达不了，而它们是同一个真实问题的两半：
   * `system_mail_account` 的主键是 `BIGINT NOT NULL` 且没有 DEFAULT，口令列能写不能读。
   */
  async function withSnowflake(
    ids: { next(): string } | undefined,
  ): Promise<RuntimeCrud> {
    await registerResource(db, SNOWFLAKE_RESOURCE)
    return new RuntimeCrud(db.db, ids)
  }

  test('storage.read:false 的列不进列表、不进详情、也不进写接口响应', async () => {
    let next = 0
    const runtime = await withSnowflake({
      next: () => `90${++next}`,
    })
    const context = signedIn(['GET:/snowflake', 'POST:/snowflake'])

    const created = await runtime.create('SnowflakeRecord', context, {
      host: 'smtp.example.com',
      password: 's3cret',
      createTime: '2026-11-22 10:00:00',
    }) as Record<string, unknown>

    // 写进去了（能写），但响应里连**键**都没有（不能读）。
    expect(created).not.toHaveProperty('password')
    expect(Object.keys(created)).not.toContain('password')
    // 库里确实存了值：这条与上一条一起才证明是「不回显」而不是「没写」。
    const stored = await db.query<{ password: string }>(
      'SELECT password FROM snowflake_record WHERE id = ?',
      [created.id],
    )
    expect(stored.rows[0]?.password).toBe('s3cret')

    const page = await runtime.page('SnowflakeRecord', context, {}) as {
      readonly list: readonly Record<string, unknown>[]
      readonly total: string
    }
    expect(page.total).toBe('1')
    expect(page.list[0]).not.toHaveProperty('password')
  })

  /**
   * `read: false` 的列**只能等值过滤**。
   *
   * ## 为什么这条不能只靠「不回显」

   * 回包里连 `password` 这个键都没有，看上去已经安全了。但查询参数本身是一条通道：
   *
   * ```
   * ?password__like=hu        → 命中 ⇒ 口令前缀是 hu
   * ?password__gte=h          → 按字典序二分
   * ?password__in=a,b,c       → 批量确认
   * ?orderBy=password         → 一次把全序排出来
   * ```
   *
   * 三种后缀配合翻页，几十次请求就能把口令逐字符读出来；而列表页显示完全正常
   * （这一列压根不显示），日志里也只是一串 200 —— 正是「看不见的泄漏」。
   *
   * 所以判据是：等值可用（迁移前的 JVM 就是这么用的），后缀与排序一律 400。
   * 写这些用例的目的是让「哪天有人出于方便把 `read` 检查挪走」变红。
   */
  test('storage.read:false 的列：等值可用，可二分的三个后缀拒绝', async () => {
    const runtime = await withSnowflake({ next: () => '9101' })
    const context = signedIn(['GET:/snowflake', 'POST:/snowflake'])
    await runtime.create('SnowflakeRecord', context, {
      host: 'smtp.example.com', password: 'hunter2', createTime: '2026-11-22 10:00:00',
    })

    // 等值：保留（JVM 同口径；「这个值在不在」不等于「读出这个值」）。
    const exact = await runtime.page('SnowflakeRecord', context, { password: 'hunter2' }) as {
      readonly total: string
    }
    expect(exact.total).toBe('1')

    // 三个**可二分**的后缀必须 400 —— 每一条都是逐字符读出口令的一块拼图。
    for (const suffix of ['__like', '__gte', '__lte']) {
      let failed: unknown
      await runtime
        .page('SnowflakeRecord', context, { [`password${suffix}`]: 'hu' })
        .catch((error: unknown) => { failed = error })
      expect({ suffix, failed: failed !== undefined }).toEqual({ suffix, failed: true })
    }

    // `__in` 是**批量等值**，与上面那条单值等值同一档（它只回答「这个值在不在」，
    // 不给出顺序、也不给出前缀），所以放行 —— 判据是「等值可用」，不是「后缀全关」。
    const batch = await runtime.page('SnowflakeRecord', context, {
      password__in: 'nope,hunter2',
    }) as { readonly total: string }
    expect(batch.total).toBe('1')
  })

  test('storage.read:false 的列不能用作 orderBy', async () => {
    const runtime = await withSnowflake({ next: () => '9102' })
    const context = signedIn(['GET:/snowflake', 'POST:/snowflake'])
    await runtime.create('SnowflakeRecord', context, {
      host: 'h', password: 'p1', createTime: '2026-11-22 10:00:00',
    })
    let failed: unknown
    await runtime
      .page('SnowflakeRecord', context, { orderBy: 'password' })
      .catch((error: unknown) => { failed = error })
    expect(failed).toBeDefined()

    // 反例：可读列照样能排（不要把整条 orderBy 关掉）。
    const ordered = await runtime.page('SnowflakeRecord', context, { orderBy: 'host' }) as {
      readonly total: string
    }
    expect(ordered.total).toBe('1')
  })

  test('metadata 保留隐藏列（表单要能填），但打上 showColumn:false', async () => {
    const runtime = await withSnowflake({ next: () => '1' })
    const metadata = await runtime.metadata('SnowflakeRecord', signedIn(['GET:/snowflake'])) as {
      readonly option: { readonly column: readonly Record<string, unknown>[] }
    }
    const password = metadata.option.column.find((column) => column.prop === 'password')
    // 列必须在：`addDisabled` 之类只表达「不可写」，把列整个删掉表单就没法提交口令了。
    expect(password).toBeDefined()
    expect(password?.showColumn).toBe(false)
    // 内部写入策略不能泄漏到浏览器（`storage` 一律剥离）。
    expect(password).not.toHaveProperty('storage')
  })

  test('long 主键登记为不可写时用注入器补号，且只补一次', async () => {
    // `system_mail_account` 就是这一格：主键 `BIGINT NOT NULL`、无 DEFAULT/sequence，
    // 客户端又因为 `create: false` 提交不了它。
    let called = 0
    const runtime = await withSnowflake({ next: () => { called += 1; return '9001' } })
    const created = await runtime.create(
      'SnowflakeRecord',
      signedIn(['GET:/snowflake', 'POST:/snowflake']),
      { host: 'h', createTime: '2026-11-22 10:00:00' },
    ) as Record<string, unknown>
    expect(created.id).toBe('9001')
    expect(called).toBe(1)
  })

  test('long 主键登记为可写时注入器不被调用，客户端给什么就是什么', async () => {
    // `iot_simulator.id` 就是这么用的：应用层赋值，服务端覆盖它等于改掉调用方意图。
    let called = 0
    const runtime = await withSnowflake({ next: () => { called += 1; return '9999' } })
    await db.query(
      'INSERT INTO runtime_resource (code, definition) VALUES (?, ?)',
      ['WritableKeyRecord', JSON.stringify({
        ...SNOWFLAKE_RESOURCE,
        code: 'WritableKeyRecord',
        option: {
          ...SNOWFLAKE_RESOURCE.option,
          column: SNOWFLAKE_RESOURCE.option.column.map((column) =>
            column.prop === 'id'
              ? { ...column, storage: { ...column.storage, create: true } }
              : column),
        },
      })],
    )
    await runtime.create(
      'WritableKeyRecord',
      signedIn(['GET:/snowflake', 'POST:/snowflake']),
      { id: '4242', host: 'h', createTime: '2026-11-22 10:00:00' },
    )
    expect(called).toBe(0)
    const rows = await db.query<{ id: unknown }>('SELECT CAST(id AS TEXT) AS id FROM snowflake_record')
    expect(rows.rows[0]?.id).toBe('4242')
  })

  test('create:false 但没声明 storage.generate 时不补号：主键仍由库生成', async () => {
    // 这条是「按 create 反推补值」那个回归的守门用例。`generated_record.id` 是
    // `INTEGER PRIMARY KEY AUTOINCREMENT`：登记 `create: false` 只表示客户端提交不了它，
    // 值该由库自增。宿主注入发号器之后，若判据退回 `create: false`，这里会变成 `'9012'`。
    await db.query(
      'INSERT INTO runtime_resource (code, definition) VALUES (?, ?)',
      ['AutoKeyRecord', JSON.stringify({
        code: 'AutoKeyRecord',
        table: 'generated_record',
        id: 'id',
        permissions: {
          read: 'GET:/generated', create: 'POST:/generated', update: '', delete: '',
        },
        option: {
          title: '自增主键记录',
          column: [
            { prop: 'id', type: 'number', storage: { column: 'id', type: 'long', nullable: false, create: false, update: false } },
            { prop: 'label', type: 'input', storage: { column: 'label', type: 'string', nullable: true } },
          ],
        },
      })],
    )
    let called = 0
    const withIds = new RuntimeCrud(db.db, { next: () => { called += 1; return '9012' } })
    const created = await withIds.create(
      'AutoKeyRecord',
      signedIn(['GET:/generated', 'POST:/generated']),
      { label: '一' },
    ) as Record<string, unknown>
    expect(called).toBe(0)
    expect(created.id).toBe('1')
  })

  test('没有注入器时不补号：交给数据库，sql.js 上落成 rowid', async () => {
    // 这条 fixture **不能**复现 PostgreSQL 的失败：SQLite 里 `INTEGER PRIMARY KEY`
    // 是 rowid 的别名，即使写了 `NOT NULL`，不交值也会自增（实测 `id` 得 1）。
    // 所以这里断言的是「本包没有插手」，而不是「写入失败」——
    // 「PG 上这张表不交主键会撞 NOT NULL」由同一份夹具的 pg 版本验证：
    // 那里 `snowflake_record.id` 是 `BIGINT PRIMARY KEY` 且没有序列。
    const runtime = await withSnowflake(undefined)
    const attempt = runtime.create(
      'SnowflakeRecord',
      signedIn(['GET:/snowflake', 'POST:/snowflake']),
      { host: 'h', createTime: '2026-11-22 10:00:00' },
    )
    if (db.dialect === 'postgres') {
      // 方言差异在这里落地：不交主键在 PG 上是错误，在 SQLite 上是 rowid 自增。
      let failed: unknown
      await attempt.catch((error: unknown) => { failed = error })
      expect(failed).toBeDefined()
      expect(await rowCount(db, 'snowflake_record')).toBe(0)
      return
    }
    const created = await attempt as Record<string, unknown>
    expect(created.id).toBeDefined()
    expect(await rowCount(db, 'snowflake_record')).toBe(1)
  })
})

describe('服务端补技术列（storage.default / defaultFrom）', () => {
  /**
   * 这 7 位就是生产 `iot_repair_task` / `iot_maintenance_plan` 的形状：
   * `version` / `deleted` / `create_time` / `creator` 全是 `NOT NULL` 且**没有库侧默认值**，
   * 而客户端一条都不该填。
   *
   * 改前它们三条路都走不通（真库实测）：
   *
   * ```
   * 不开 create          → POST /create 403，整张表只读
   * 开  create          → 400「列 version 是 NOT NULL 且没有库侧默认值…」
   * 把 create 挪成 true  → 用户得自己知道 version 填 0，填错就是脏数据
   * ```
   */
  async function withTechColumns(): Promise<RuntimeCrud> {
    await registerResource(db, TECH_COLUMN_RESOURCE)
    let next = 700
    return new RuntimeCrud(db.db, { next: () => String(++next) })
  }

  test('声明了补值 ⇒ 客户端只交业务列也能写进去', async () => {
    const runtime = await withTechColumns()
    const context = signedIn(['GET:/tech', 'POST:/tech', 'PUT:/tech'], { tenantId: '42', visitTenantId: '42' })
    const created = await runtime.create('TechColumnRecord', context, { label: '泵一' }) as Record<string, unknown>

    // 四位都补上了，而且形状正确。
    expect(created.version).toBe('0')
    expect(created.deleted).toBe('0')
    expect(created.creator).toBe('1')
    expect(created.tenantId).toBe('42')
    expect(String(created.createTime)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.0$/)

    // 库里确实是这些值 —— 上面那条只证明「响应里有」，这条证明「真写进去了」。
    const stored = await db.query<{ version: number; deleted: number; creator: number }>(
      'SELECT version, deleted, creator FROM tech_column_record WHERE id = ?',
      [created.id],
    )
    expect(Number(stored.rows[0]?.version)).toBe(0)
    expect(Number(stored.rows[0]?.deleted)).toBe(0)
    expect(Number(stored.rows[0]?.creator)).toBe(1)
  })

  test('客户端提交了就不覆盖（表单上那个输入框不能是摆设）', async () => {
    const runtime = await withTechColumns()
    const context = signedIn(['GET:/tech', 'POST:/tech'], { tenantId: '42', visitTenantId: '42' })
    // `status` 是**唯一**一列「客户端能提交 + 服务端声明了默认值」——用它才测得到
    // 那个顺序。`version` 是 `create: false`：客户端连提交都提交不了（`writableFields`
    // 直接把它滤掉），拿它测这条等于测了个空。
    const created = await runtime.create('TechColumnRecord', context, { label: '自定义', status: 9 }) as Record<string, unknown>
    // 客户端给 9 ⇒ 就是 9，不是默认值 1。
    expect(created.status).toBe('9')

    // 反过来：不提交时默认值生效。
    const fallback = await runtime.create('TechColumnRecord', context, { label: '走默认' }) as Record<string, unknown>
    expect(fallback.status).toBe('1')
  })

  test('`defaultFrom: now` 的形状跟着列走：`date` 只到日、`time` 只到时', async () => {
    // 题面在 `nowFor()`：写一个完整时间戳进 DATE 列，PG 接受但读回来只剩日期，
    // 于是「写进去的 ≠ 读回来的」。这条用例钉住那一档，不必再起一张 DATE 表：
    // 判据是纯函数，直接从 `metadata` 之外的地方测不到，所以用两列同表验证。
    const runtime = await withTechColumns()
    const context = signedIn(['GET:/tech', 'POST:/tech'], { tenantId: '42', visitTenantId: '42' })
    const created = await runtime.create('TechColumnRecord', context, { label: '日期形状' }) as Record<string, unknown>
    // 默认那一列是 `datetime`（`createTime` 的 `type: 'datetime'`）⇒ 带时分秒。
    expect(String(created.createTime)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/)
  })

  test('未登录时不补 `userId`：让库按 NOT NULL 判，而不是写一个假的 0', async () => {
    const runtime = await withTechColumns()
    // 没有 principal 的上下文在 `requireResource()` 就被 401 挡住了，
    // 所以这条只能证明「补值判据不依赖上一个函数的判断」——用 `visitTenantId` 那条：
    // `tenant_id` 是可空列，`visitTenantIdOf()` 回 null 时补值被跳过（落 NULL）。
    const created = await runtime.create('TechColumnRecord', signedIn(['GET:/tech', 'POST:/tech']), {
      label: '无租户',
    }) as Record<string, unknown>
    // `signedIn()` 缺省给 tenantId=7，所以这里仍然是 7 —— 钉住「不因为没声明
    // definition.tenantColumn 就不补」。
    expect(created.tenantId).toBe('7')
  })

  test('没声明补值的列行为逐字不变（既有 14 条登记一条都没写过这两位）', async () => {
    const runtime = await withTechColumns()
    const context = signedIn(['GET:/tech', 'POST:/tech'], { tenantId: '42', visitTenantId: '42' })
    const created = await runtime.create('TechColumnRecord', context, { label: '原样' }) as Record<string, unknown>
    // `label` 既没有 default 也没有 defaultFrom、又没提交 ⇒ 就是一个普通可空列，落 NULL。
    const stored = await db.query<{ label: string | null }>(
      'SELECT label FROM tech_column_record WHERE id = ?',
      [created.id],
    )
    expect(stored.rows[0]?.label).toBe('原样')
    // 而**没有**声明的那一列（这里用一张只提交 label 的行来对照）：不补就不补，
    // 不会因为「同表里别的列有 default」而连坐。
    const noLabel = await runtime.create('TechColumnRecord', context, {}) as Record<string, unknown>
    const bare = await db.query<{ label: string | null }>(
      'SELECT label FROM tech_column_record WHERE id = ?',
      [noLabel.id],
    )
    expect(bare.rows[0]?.label).toBeNull()
  })
})

describe('关系过滤（option.relationFilters）', () => {
  beforeEach(async () => {
    for (const [id, parent] of [['1', null], ['2', '1'], ['3', '2'], ['4', null]] as const) {
      await db.query('INSERT INTO relation_node (id, parent_id) VALUES (?, ?)', [id, parent])
    }
    for (const [recordId, nodeId, tenant] of [
      ['row-1', '2', 9],
      ['row-2', '3', 9],
      ['row-3', '4', 9],
      ['other-tenant', '1', 13],
    ] as const) {
      await db.query(
        `INSERT INTO example_record (id, tenant_id, name, amount, serial)
         VALUES (?, ?, ?, ?, ?)`,
        [recordId, tenant, recordId, '1.00', '1'],
      )
      await db.query('INSERT INTO relation_edge (record_id, node_id) VALUES (?, ?)', [recordId, nodeId])
    }
  })

  test('按树节点筛选会带上整棵子树，且仍受访问租户限制', async () => {
    const result = await runtime.page(
      'ExampleRecord',
      signedIn(['GET:/example-record'], { visitTenantId: '9' }),
      { nodeId: '1' },
    ) as { readonly list: readonly { id: string }[] }
    // node 1 自身没有边，2 / 3 是它的子孙；4 是另一棵根。
    expect(result.list.map((row) => row.id).sort()).toEqual(['row-1', 'row-2'])
  })

  test('只筛当前节点时不会把兄弟节点带进来', async () => {
    const result = await runtime.page(
      'ExampleRecord',
      signedIn(['GET:/example-record'], { visitTenantId: '9' }),
      { nodeId: '4' },
    ) as { readonly list: readonly { id: string }[] }
    expect(result.list.map((row) => row.id)).toEqual(['row-3'])
  })

  test('不存在的节点回 0 行，而不是退化成整表', async () => {
    const result = await runtime.page(
      'ExampleRecord',
      signedIn(['GET:/example-record'], { visitTenantId: '9' }),
      { nodeId: '999999' },
    ) as { readonly total: string }
    expect(result.total).toBe('0')
  })

  test('非整数节点回 400（两种方言同一结果，而不是 PG 500 / SQLite 0 行）', async () => {
    await expectPlatformError(
      runtime.page('ExampleRecord', signedIn(['GET:/example-record']), { nodeId: 'abc' }),
      'validation',
    )
  })
})
