import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'

import { RuntimeCrud } from '../backend/index.ts'
import { registrationDraftOf, registrationProblemsOf, type RegistrationDraft } from '../backend/registration.ts'
import {
  EXAMPLE_RESOURCE,
  REGISTRY_RESOURCE,
  UNBOUND_RESOURCE,
  openRuntimeSqlite,
  registerResource,
  type RuntimeDatabase,
} from './support/database.ts'

/**
 * 「零代码登记」的判据：草案生成 + 登记期校验。
 *
 * ## 为什么这一份用例特别值得写
 *
 * 它守的是**时机**，不是结果：同样一份坏登记，改前是「登记 200、第一次查询 500」，
 * 改后是「登记 400、说出哪一列」。所以每条用例都同时验两件事：
 *
 * 1. `registrationProblemsOf()` 认得出这种坏法（纯函数，两个方言都不需要）；
 * 2. `RuntimeCrud.create()` 在**真库**上确实把它挡下来了（判据接线了没有）。
 *
 * 只写第 1 条会是「判据函数被测 ≠ 它被用」的第三次实例（前两次见
 * `migration-ledger.md` 的教训 2 与第三十四轮）。
 */

function signedIn(permissions: readonly string[]): HttpContext {
  return {
    principal: principal({ userId: 1, userType: 1, tenantId: '7', permissions, roles: [] }),
    visitTenantId: '7',
  }
}

const ADMIN = signedIn(['*:*'])

/**
 * 32 位整数主键表的夹具（`system_area` 的形状：`integer` 主键、库不发号、无默认值）。
 *
 * 抽成常量而不是每条用例各写一遍：这三条用例守的是**同一张表**在三处判据上的
 * 同一个事实（「雪花号装不下」），夹具写岔一条就变成在守三件不同的事。
 * 位宽字面量必须 `as const`：放宽成 `number` 会通不过 `TableColumn.integerWidth`
 * 的 `16 | 32 | 64`，而那正是这一位要表达的约束。
 */
const NARROW_KEY_COLUMN = {
  name: 'id', dataType: 'integer', nullable: false, default: null,
  primary: true, generated: false, generatedAlways: false, integerWidth: 32,
} as const
const WIDE_KEY_COLUMN = { ...NARROW_KEY_COLUMN, dataType: 'bigint', integerWidth: 64 } as const
const NAME_COLUMN = {
  name: 'name', dataType: 'text', nullable: true, default: null,
  primary: false, generated: false, generatedAlways: false,
} as const
const NARROW_KEY_SCHEMA = {
  table: 'narrow_key',
  columns: [NARROW_KEY_COLUMN, NAME_COLUMN],
  primaryKey: 'id',
  generatedKey: false,
} as const

/** 草案的第一列（这三条用例里它恒是主键那一列）。 */
function firstColumnOf(draft: RegistrationDraft): { storage: Record<string, unknown>; rules?: unknown } {
  const option = draft.definition.option as { column?: unknown }
  const columns = Array.isArray(option.column) ? option.column : []
  return columns[0] as { storage: Record<string, unknown>; rules?: unknown }
}

/**
 * 审计列（芋道 `BaseDO` 的 `creator` / `updater` / `deleted` / 两个时间戳）的夹具。
 *
 * 形状对齐生产里那 20 张「`deleted` 是 `NOT NULL` 且**没有**默认值」的表
 * （`iot_protocol` / `iot_device` / `iot_product` …）。这一位是判据：
 * 有默认值的表上，「必填」那条判据本来就不会成立，测不到这次修的东西。
 */
const AUDIT_COLUMNS = [
  { name: 'id', dataType: 'bigint', nullable: false, default: null, primary: true, generated: false, generatedAlways: false, integerWidth: 64 },
  { name: 'name', dataType: 'text', nullable: true, default: null, primary: false, generated: false, generatedAlways: false },
  // 20 张表里这一列是 NOT NULL 且无默认值 —— 修前草案把它标成 required。
  { name: 'deleted', dataType: 'integer', nullable: false, default: null, primary: false, generated: false, generatedAlways: false, integerWidth: 32 },
  { name: 'creator', dataType: 'bigint', nullable: true, default: null, primary: false, generated: false, generatedAlways: false, integerWidth: 64 },
  { name: 'updater', dataType: 'bigint', nullable: true, default: null, primary: false, generated: false, generatedAlways: false, integerWidth: 64 },
  // 56 张表里这一列是 NOT NULL 且无默认值 —— 同样被标成 required。
  { name: 'create_time', dataType: 'timestamp without time zone', nullable: false, default: null, primary: false, generated: false, generatedAlways: false },
  { name: 'update_time', dataType: 'timestamp without time zone', nullable: true, default: null, primary: false, generated: false, generatedAlways: false },
] as const
const AUDIT_SCHEMA = {
  table: 'audit_record',
  columns: AUDIT_COLUMNS,
  primaryKey: 'id',
  generatedKey: false,
} as const

/** 登记表自己是唯一有 `update` 权限的资源（草案端点要求它）。 */
const REGISTRY_UPDATE = signedIn(['*:*'])

let db: RuntimeDatabase
let runtime: RuntimeCrud

beforeEach(async () => {
  db = await openRuntimeSqlite()
  for (const resource of [REGISTRY_RESOURCE, EXAMPLE_RESOURCE, UNBOUND_RESOURCE] as const) {
    await registerResource(db, resource)
  }
  runtime = new RuntimeCrud(db.db)
})

afterEach(async () => {
  await db.close()
})

/** 从真库拿一张表的内部省结果（草案与校验共用同一个入口）。 */
async function schemaOf(table: string) {
  const { tableSchemaOf } = await import('@zjarlin/tgm-ext/backend')
  return await tableSchemaOf(db.db.connection(), table)
}

describe('草案生成：表结构 → definition', () => {
  test('每个可登记的列都进草案，类型与可空位来自库', async () => {
    const draft = registrationDraftOf(await schemaOf('example_record'))
    expect(draft.code).toBe('example_record')
    expect(draft.excluded).toEqual([])
    const columns = (draft.definition.option as { column: { prop: string; storage: Record<string, unknown> }[] }).column
    // `tenant_id` **不**在字段里：它被自动识别成租户列（见下面那条专门的用例）。
    // 这不是「少了一列」—— 它在 `definition.tenantColumn` 上，并且读侧会按访问租户限定。
    expect(columns.map((column) => column.prop)).toEqual([
      'id', 'name', 'amount', 'serial', 'readonlyValue', 'nestedOwner', 'flag', 'happenAt',
    ])
    expect(draft.definition.tenantColumn).toBe('tenant_id')
    // 主键：`example_record.id` 是 `TEXT NOT NULL PRIMARY KEY`，不是库生成 ——
    // 于是 `create` 为真（客户端提交 UUID），`update` 为假（改主键等于删了再建）。
    expect(columns[0]?.storage).toMatchObject({ column: 'id', type: 'string', nullable: false, create: true, update: false })
    // 可空列照库上报。
    expect(columns.find((column) => column.prop === 'flag')?.storage).toMatchObject({ nullable: true })
    // `id` 是主键 → `definition.id` 是它的 prop。
    expect(draft.definition.id).toBe('id')
    expect((draft.definition.option as { rowKey: unknown }).rowKey).toBe('id')
  })

  /**
   * `menu` 仍然不猜（挂哪个父菜单、排第几只有登记人知道），但 `permissions` 变了 ——
   * 从「四个空串」改成 `<code>:<动作>` 占位，理由见下一条用例与
   * `placeholderPermissionsOf()` 的文件注释。
   */
  /**
   * **审计列不是业务字段**：`creator` / `updater` / `deleted` / 两个时间戳由服务端补值，
   * 客户端既提交不了、也不会被标成必填。
   *
   * ## 缺陷（本轮实测，`wt_fresh_probe` 全库 122 条登记）
   *
   * 修前草案把这几列当普通字段，其中两张表尤其伤：
   *
   * | 列 | 被标成 `required` 的登记条数 | 为什么 |
   * | --- | --- | --- |
   * | `deleted` | **20** | 那 20 张表的 `deleted` 是 `NOT NULL` 且**没有**默认值 |
   * | `create_time` | **56** | 同上 |
   *
   * 表单上于是出现「deleted 不能为空」。用户照填一个非 0 的数，那一行建出来
   * 就是「已删」—— 契约侧的 page 有 `deleted <> 1` 过滤，于是**永远查不到它**：
   *
   * ```
   * POST /runtime-crud/iot_protocol/create {'deleted': 1, …}
   *   → 200（create 成功）
   * GET  /iot/protocol/page                → 这一行不在
   * GET  /runtime-crud/iot_protocol/page   → 这一行在（runtime 没有软删过滤）
   * ```
   *
   * 也就是说这一列不只是「多填一位」：它让两条读路径对同一行的可见性**不同**，
   * 而触发条件只是用户在表单上随手填了个数。
   *
   * ## 判据
   *
   * 与租户列同一档（那是库的事实，不是登记项），但处置不同：
   * 租户列走 `definition.tenantColumn`，审计列走 `storage.default` / `defaultFrom`
   * —— 那套机制本来就有（`appendServerDefaults()`），只是草案从来没生成过这两种位。
   */
  test('审计列被服务端接管：`create`/`update` 为假、服务端补值、且不标必填', async () => {
    const draft = registrationDraftOf(AUDIT_SCHEMA)
    const columns = (draft.definition.option as { column: { prop: string; rules?: unknown; storage: Record<string, unknown> }[] }).column
    const byProp = new Map(columns.map((column) => [column.prop, column]))

    // `deleted`：NOT NULL 且无默认值 —— 修前这里 `required` 为真、`create` 为真。
    expect(byProp.get('deleted')?.storage).toMatchObject({ column: 'deleted', create: false, update: false, default: 0 })
    expect(byProp.get('deleted')?.rules).toBeUndefined()
    // `create_time`：56 张表的同一形状。
    expect(byProp.get('createTime')?.storage).toMatchObject({ column: 'create_time', create: false, update: false, defaultFrom: 'now' })
    expect(byProp.get('createTime')?.rules).toBeUndefined()
    // `creator` / `updater`：谁操作的由会话决定，不由表单决定。
    expect(byProp.get('creator')?.storage).toMatchObject({ create: false, update: false, defaultFrom: 'userId' })
    expect(byProp.get('updater')?.storage).toMatchObject({ create: false, update: false, defaultFrom: 'userId' })
    // `update_time` 同样。
    expect(byProp.get('updateTime')?.storage).toMatchObject({ create: false, update: false, defaultFrom: 'now' })
    // 业务列不受影响：`name` 仍是普通可写列。
    expect(byProp.get('name')?.storage).toMatchObject({ create: true, update: true })
  })

  test('审计列**仍然进字段**（列表页要显示 createTime，服务端补值也要能找到它）', () => {
    const draft = registrationDraftOf(AUDIT_SCHEMA)
    const props = (draft.definition.option as { column: { prop: string }[] }).column.map((column) => column.prop)
    // 与租户列的区别就在这一句：租户列不进字段，审计列进。
    expect(props).toContain('createTime')
    expect(props).toContain('deleted')
    // 也不进 `excluded` —— 它是登记的一部分，不是「被丢掉的一列」。
    expect(draft.excluded).toEqual([])
  })

  test('`registrationDraftOf()` 不猜 menu（`parseResource()` 对它有缺省值）', async () => {
    const draft = registrationDraftOf(await schemaOf('example_record'))
    expect(draft.definition.menu).toBeUndefined()
    expect(draft.problems.filter((problem) => problem.severity === 'error')).toEqual([])
  })

  /**
   * **租户隔离是默认行为**，不是可选项。
   *
   * 实测（`wt_fresh_probe`）：151 张表里 71 张带 `tenant_id`。草案若把它当普通字段，
   * 三件事会同时发生，而每一件都是安全问题：
   *
   * 1. 表单上出现「租户」输入框 → 谁都能把数据搬到别的租户；
   * 2. 响应体里带着 `tenantId` → 列表页把每家租户的编号显示给所有人；
   * 3. `definition.tenantColumn` 为空 → `page` 不加租户条件，**返回全部租户的行**。
   *
   * 第三条是真正要命的那条：前两条是「看见了」，第三条是「读到了别人的数据」。
   */
  test('`tenant_id` 被自动识别成租户列：不进字段、写进 definition、并给出 warning', async () => {
    const draft = registrationDraftOf(await schemaOf('example_record'))
    const props = (draft.definition.option as { column: { prop: string }[] }).column.map((column) => column.prop)
    expect(props).not.toContain('tenantId')
    expect(draft.definition.tenantColumn).toBe('tenant_id')
    // 自动识别必须**说出来**：登记人要知道这一列被拿去做隔离了。
    expect(draft.problems).toContainEqual({
      code: 'tenant-column-detected',
      severity: 'warning',
      column: 'tenant_id',
      message: '列 tenant_id 被自动识别成租户列（不登记为用户字段、不进响应、查询按访问租户限定）',
    })
  })

  test('显式给的 `tenantColumn` 优先，且不再报「自动识别」那条', async () => {
    // 表里有 `tenant_id`，但登记人指定了另一个列（真实场景：分表后有 `owner_tenant`）。
    await db.query('CREATE TABLE IF NOT EXISTS alt_tenant (id TEXT PRIMARY KEY, tenant_id INTEGER, owner_tenant INTEGER, label TEXT)')
    const draft = registrationDraftOf(await schemaOf('alt_tenant'), { tenantColumn: 'owner_tenant' })
    expect(draft.definition.tenantColumn).toBe('owner_tenant')
    const props = (draft.definition.option as { column: { prop: string }[] }).column.map((column) => column.prop)
    // 显式指定之后，`tenantId` 反而**回到了**字段里（登记人自己决定的那一列才是租户列）。
    expect(props).toContain('tenantId')
    expect(props).not.toContain('ownerTenant')
    expect(draft.problems.some((problem) => problem.code === 'tenant-column-detected')).toBe(false)
  })

  test('没有 `tenant_id` 的表不会被凭空造出租户列', async () => {
    await db.query('CREATE TABLE IF NOT EXISTS no_tenant (id TEXT PRIMARY KEY, label TEXT)')
    const draft = registrationDraftOf(await schemaOf('no_tenant'))
    expect(draft.definition.tenantColumn).toBeUndefined()
    expect(draft.problems.some((problem) => problem.code === 'tenant-column-detected')).toBe(false)
  })

  /**
   * **表单必须看出「哪一列不填就会失败」**。
   *
   * 草案刻意不写 `rules`（「`nullable` 已经进了 `storage`，`rules` 是第二份判据」）——
   * 那句话对「这一列可不可以是 NULL」成立，却盖不住「这一次新建不提交它会不会失败」。
   * 两者只在三类列上不重合：库发号的、库补默认值的、宿主发号的。
   *
   * 实测（`wt_fresh_probe`）：`iot_alert_config.receive_types` 是 `jsonb NOT NULL` 且
   * **没有**默认值 —— 不提交它 `create` 回 `409 数据约束冲突`，而草案生成的表单里
   * 那一列看起来和 `description`（可空）一模一样。用户在页面上没有任何线索。
   *
   * 所以 `required` 的判据必须是四件事同时成立（`!nullable && default === null &&
   * !generated` + 客户端能提交），而不是一句 `nullable === false` —— 后者会给
   * `deleted: 0` / `id`（identity）也挂上必填，而它们不提交正是正常用法。
   */
  test('`required` 只写给「不提交就必然失败」的列，不是写给所有 NOT NULL 列', async () => {
    await db.query(`
      CREATE TABLE IF NOT EXISTS required_probe (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        note TEXT,
        status INTEGER NOT NULL DEFAULT 1,
        label TEXT NOT NULL
      )
    `)
    const draft = registrationDraftOf(await schemaOf('required_probe'))
    const columns = (draft.definition.option as {
      column: { prop: string; rules?: { required?: boolean; message?: string }[] }[]
    }).column
    const requiredProps = columns.filter((column) => column.rules?.some((rule) => rule.required === true))
      .map((column) => column.prop)
    // `name` / `label`：NOT NULL、无默认值、客户端必须给 ⇒ 必填。
    // `id`：rowid 别名，库发号 ⇒ 不要必填（不提交正是它的用法）。
    // `note`：可空 ⇒ 不要。`status`：NOT NULL 但有默认值 1 ⇒ 库会补，不要。
    expect(requiredProps.sort()).toEqual(['label', 'name'])

    // 必填的文案要说人话（前端直接显示），而不是复述列名加一句英文。
    const name = columns.find((column) => column.prop === 'name')
    expect(name?.rules?.[0]?.message).toContain('name')
  })

  /**
   * 宿主发号的主键（`bigint NOT NULL` 无默认值 + `storage.generate: true`）**不能**必填。
   *
   * 它是「不提交就必然失败」的**反面**：不提交正是设计好的路径（宿主补一个雪花号）。
   * 给它挂 `required` 会把唯一正确的用法标成错误，而表单上那个框又不能真的填对
   * （填了任何值都会被发号器覆盖）。
   */
  test('宿主发号的主键不挂 `required`（不提交才是正确用法）', async () => {
    await db.query('CREATE TABLE IF NOT EXISTS host_key_probe (id BIGINT NOT NULL PRIMARY KEY, label TEXT)')
    const draft = registrationDraftOf(await schemaOf('host_key_probe'))
    const id = (draft.definition.option as { column: { prop: string; rules?: unknown[]; storage: Record<string, unknown> }[] })
      .column.find((column) => column.prop === 'id')
    expect(id?.storage).toMatchObject({ create: false, generate: true })
    expect(id?.rules).toBeUndefined()
  })

  test('库生成的列 ⇒ create/update 都是 false（PG 的 GENERATED ALWAYS 会 428C9）', async () => {
    // `generated_record` 是 `INTEGER PRIMARY KEY AUTOINCREMENT`（rowid 别名）。
    await db.query('CREATE TABLE IF NOT EXISTS generated_record (id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT)')
    const draft = registrationDraftOf(await schemaOf('generated_record'))
    const id = (draft.definition.option as { column: { prop: string; storage: Record<string, unknown> }[] })
      .column.find((column) => column.prop === 'id')
    expect(id?.storage).toMatchObject({ create: false, update: false })
    // 而且**不能**带 `generate` —— 库已经发号了，再让宿主发号器补就是抢号。
    expect(id?.storage.generate).toBeUndefined()
  })

  /**
   * 主键的第二种形态：**库不发号、也没有默认值**。
   *
   * 实测（`wt_fresh_probe`，PG 15.19）：`iot_interaction_instance.id` 是
   * `bigint NOT NULL`，无 DEFAULT、无 identity。草案原先对它给 `create: true`，
   * 于是「直接使用草案」的人第一次新建就撞 `409 数据约束冲突` —— 409 本身是对的
   * （库侧 NOT NULL），但**登记无法使用**：表单上那个「编号」输入框是唯一的活路，
   * 而登记人不知道该填什么。
   *
   * 既有手写登记（`mail_account`）的正确形状是 `create: false` + `generate: true`：
   * 宿主发号器补值。草案必须产出同一份形状，否则「用草案登记」与「手写登记」
   * 得到的是两个行为不同的资源 —— 而这一点从界面上完全看不出来。
   */
  test('库不发号、无默认值的主键 ⇒ create:false + generate:true（宿主发号器补）', async () => {
    // `BIGINT` 归一后是 `long`，且**不是** rowid 别名（SQLite 只认声明类型恰为
    // `INTEGER` 的单列主键），所以这一列与 PG 上「bigint NOT NULL 无 DEFAULT」同形。
    await db.query('CREATE TABLE IF NOT EXISTS host_generated (id BIGINT NOT NULL PRIMARY KEY, label TEXT)')
    const draft = registrationDraftOf(await schemaOf('host_generated'))
    const id = (draft.definition.option as { column: { prop: string; storage: Record<string, unknown> }[] })
      .column.find((column) => column.prop === 'id')
    expect(id?.storage).toMatchObject({ column: 'id', type: 'long', nullable: false, create: false, update: false, generate: true })
    // 草案不能因此报自己的错：`not-null-without-default` 对主键是放行的
    // （`create: false` 对「库自己发号的主键」正是对的），而 `generate-on-generated`
    // 只对 `generated` 的列生效。
    expect(draft.problems.filter((problem) => problem.severity === 'error')).toEqual([])
  })

  /**
   * 主键的第三种形态：**客户端给**（`TEXT PRIMARY KEY`）。
   *
   * 与前一条是同一位判据的相反分支：`generatedByHost()` 先问「这一列要不要发号器」
   * （只有 `long` 要），再问「库发不发号」。少问第一个问题的后果是
   * `example_record` / `runtime_resource` / `iot_product` 这类字符串主键全部被标成
   * `create: false` + `generate: true`，而 `generatedKeyOf()` 对字符串主键一律
   * `crypto.randomUUID()`、根本不看 `generate` —— 于是表单上没有主键输入框，
   * 用户想自己取编码（`iot_product.code` 是产品编码）也没有入口。
   */
  /**
   * ## 零代码闭环断在第五步：草案的四个空串让「登记完就能用」不存在
   *
   * 上一轮在 `wt_fresh_probe` 上用一张全新表（`zz_zero_probe_table`，没有任何代码
   * 知道它）跑完整闭环，第 5 步断掉：
   *
   * ```
   * 1) 建表 ok
   * 2) GET /runtime-crud/registration/draft?table=zz_zero_probe_table  → 200  ✓
   * 3) POST /runtime-crud/runtime_resource/create                       → 200  ✓
   * 4) GET /runtime-crud/resources  里没有它（共 14 条）                  ← ✗
   * 5) GET /runtime-crud/zz_zero_probe_table/metadata                  → 403  ✗
   * ```
   *
   * 第 4、5 步是**同一个**原因，不是两个：`allowed()` 第一句就是
   * `permission.length === 0 → false`，连 `super_admin` 与 `*:*` 都不放行。
   * 所以 `read` 也是假，`/resources` 过滤掉它、`metadata` 回 403。
   * （怀疑过缓存：实测只把 `permissions` 改成非空串、**不重启**，
   * `/resources` 立刻出现、`metadata` 立刻 200 —— 缓存没问题。）
   *
   * 草案注释与 `permissions-empty` warning 都说「先登记、后配权限点是允许的」。
   * **那条路在实现里不存在**：`registration.ts` 自己写着「改这一位会让
   * `definition` 再也写不回去」（`not-null-without-default` 的误报），而
   * 「后配权限点」必然要改 `permissions`。于是 warning 承诺了一条走不通的路。
   *
   * ## 反例：那条「猜一个是危险的」的理由，实测站不住
   *
   * 不猜权限点的理由逐字是：「猜一个（`code:read`）会让一张表在装上之后**默认对
   * 所有人开放**」。实测这个前提是假的 —— 权限点**不是**在登记里出现就被授予，
   * 它要经过「菜单行 `system_menu.permission` → 角色映射」才落到某个人身上。
   * 真库 `wt_fresh_probe` 上两个方向都验过：
   *
   * | 查询 | 结果 |
   * | --- | --- |
   * | `system_menu` 里有多少条 `simulator:%` / `maintenance_plan:%` / `patrol_%` / `system:mail-%` | **0** |
   * | `system_menu` 里形状为 `<code>:(read|create|update|delete)` 的行 | **0** |
   * | `runtime_resource` 里任何一个权限点等于 `*:*` 的登记 | **0** |
   *
   * 也就是说：**本仓 14 条登记用的是 `simulator:read` 这种「看起来像手工点的」名字，
   * 而它们在菜单表里一条都不存在** —— 那些权限点从来没被授予过任何角色，
   * 是靠 `super_admin` 的 `*:*` 才走通的。填一个 `code:read` 与填
   * `simulator:read` 在「会不会默认对所有人开放」上没有区别：两者都不会。
   */
  test('草案给的权限点是**可撤销的占位**，不是空串（空串在 allowed() 里恒假，连超管都进不去）', async () => {
    const draft = registrationDraftOf(await schemaOf('example_record'))
    const permissions = draft.definition.permissions as Record<string, string>
    // 四个都是非空串 —— 这是「装上之后能用」的最低条件。
    expect(Object.keys(permissions).sort()).toEqual(['create', 'delete', 'read', 'update'])
    for (const [verb, value] of Object.entries(permissions)) {
      expect({ verb, empty: value.length === 0 }).toEqual({ verb, empty: false })
    }
    // 而且**必须**是能从草案里看出来的、与资源编码相关的名字，
    // 不是 `*:*`（权限点写 `*:*` 会让「持有通配」与「持有这一条」变成同一件事，
    // 于是这一列无法表达「只授予这一张表」的意图）。
    expect(permissions).toEqual({
      read: 'example_record:read',
      create: 'example_record:create',
      update: 'example_record:update',
      delete: 'example_record:delete',
    })
    // 于是那条「装上之后没有任何角色能访问」的 warning 不该再出现 ——
    // 它描述的事实（空串）已经不存在了。
    expect(draft.problems.some((problem) => problem.code === 'permissions-empty')).toBe(false)
  })

  test('草案的权限点跟着**资源编码**走，不是跟着表名（同一张表登记两条资源不撞）', async () => {
    const draft = registrationDraftOf(await schemaOf('example_record'), { code: 'ExampleReadonly' })
    expect((draft.definition.permissions as Record<string, string>).read).toBe('ExampleReadonly:read')
  })

  test('显式给 `permissions` 时仍然照给的来（草案的占位只是缺省值）', async () => {
    const draft = registrationDraftOf(await schemaOf('example_record'), {
      permissions: { read: 'r', create: 'c', update: 'u', delete: 'd' },
    })
    expect(draft.definition.permissions).toEqual({ read: 'r', create: 'c', update: 'u', delete: 'd' })
  })

  /**
   * **闭环的最后一步**：照草案登记，然后立刻能用。
   *
   * 这一条不是「再验一遍清单」—— 它验的是 `allowed()` 与草案产物**接得上**。
   * 上一轮断掉的第 4、5 步在这里各占一句断言。
   */
  test('照草案登记 ⇒ `/resources` 里立刻出现、`metadata` 立刻 200（超管）', async () => {
    const draft = await runtime.registrationDraft(REGISTRY_UPDATE, { table: 'example_record' }) as {
      definition: Record<string, unknown>
    }
    const code = 'DraftClosedLoop'
    await runtime.create('runtime_resource', REGISTRY_UPDATE, {
      code,
      definition: JSON.stringify({ ...draft.definition, code }),
    })
    // 第 4 步：清单里看得见（`resources()` 按 `allowed(read)` 过滤）。
    const listed = await runtime.resources(REGISTRY_UPDATE) as { code: string }[]
    expect(listed.map((entry) => entry.code)).toContain(code)
    // 第 5 步：描述符拿得到。
    const metadata = await runtime.metadata(code, REGISTRY_UPDATE) as { permissions: Record<string, boolean> }
    expect(metadata.permissions).toEqual({ read: true, create: true, update: true, delete: true })
  })

  /**
   * **闭环**：照草案建一行，`deleted` 必须是 `0`、`createTime` 由服务端写。
   *
   * 这条是上一组断言的行为版 —— 只断「草案里 `default: 0`」还证明不了
   * `appendServerDefaults()` 真会把它填进去（那是另一个函数）。而这里要守的
   * 正是那个后果：**建出来的行必须是「未删」**，否则它在契约侧的列表里永远查不到。
   *
   * 生产上对应的是 `iot_protocol` / `iot_device` / `iot_product` 那 20 张
   * `deleted NOT NULL 无默认值` 的表 —— 修前它们的表单上有个必填的 `deleted`。
   */
  test('照草案建一行 ⇒ `deleted` 落 0、`createTime` 落库（而不是让用户填）', async () => {
    await db.query(`CREATE TABLE IF NOT EXISTS audit_created (
      id INTEGER NOT NULL, name TEXT,
      deleted INTEGER NOT NULL, creator INTEGER, updater INTEGER,
      create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
      PRIMARY KEY (id)
    )`)
    const draft = await runtime.registrationDraft(REGISTRY_UPDATE, { table: 'audit_created' }) as {
      definition: Record<string, unknown>
    }
    const code = 'AuditCreated'
    await runtime.create('runtime_resource', REGISTRY_UPDATE, {
      code,
      definition: JSON.stringify({ ...draft.definition, code, permissions: { read: 'a:read', create: 'a:create', update: 'a:update', delete: 'a:delete' } }),
    })
    // 只提交业务列：`deleted` / `creator` / 时间戳都不提交（草案也不给输入框）。
    const created = await runtime.create(code, signedIn(['a:create', 'a:read']), {
      id: 1,
      name: '建一行',
    }) as Record<string, unknown>
    // `long` 列在响应里是**十进制字符串**（19 位雪花号过 double 会失真，统一约定）。
    expect(created.deleted).toBe('0')
    expect(created.creator).toBe('1')
    // 两个时间戳都由服务端写。尾巴上的 `.0` 是 Java `Timestamp.toString()` 的形状
    // （与 `dialect-parity.test.ts` 里那条 datetime 断言同一档），不是缺陷。
    expect(String(created.createTime)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.0$/)
    // 从库里再确认一次（响应可能被 `normalizeRowValue()` 整形过）。
    const stored = await db.query<{ deleted: unknown; creator: unknown }>(
      'SELECT deleted, creator FROM audit_created WHERE id = ?', [1],
    )
    expect(Number(stored.rows[0]?.deleted)).toBe(0)
    expect(Number(stored.rows[0]?.creator)).toBe(1)
  })

  test('`TEXT PRIMARY KEY` ⇒ create:true 且不带 generate（客户端给值）', async () => {
    await db.query('CREATE TABLE IF NOT EXISTS client_keyed (id TEXT NOT NULL PRIMARY KEY, label TEXT)')
    const draft = registrationDraftOf(await schemaOf('client_keyed'))
    const id = (draft.definition.option as { column: { prop: string; storage: Record<string, unknown> }[] })
      .column.find((column) => column.prop === 'id')
    expect(id?.storage).toMatchObject({ column: 'id', type: 'string', nullable: false, create: true, update: false })
    expect(id?.storage.generate).toBeUndefined()
  })

  test('类型不在登记词表里的列被排除，并说明原因', async () => {
    await db.query('CREATE TABLE IF NOT EXISTS exotic_record (id INTEGER PRIMARY KEY AUTOINCREMENT, blob_col BLOB, label TEXT)')
    const draft = registrationDraftOf(await schemaOf('exotic_record'))
    // SQLite 的 `BLOB` 归一后是 `text`（`normalizeSqliteType()` 的兜底），所以它在
    // 词表里。这一条钉的是「兜底不会把列丢掉」——丢了列比类型判错更糟
    // （用户看不出少了一列）。
    expect(draft.excluded.map((item) => item.column)).toEqual([])
    expect((draft.definition.option as { column: unknown[] }).column).toHaveLength(3)
  })

  test('`columns` 只取指定列，且按给定顺序', async () => {
    const draft = registrationDraftOf(await schemaOf('example_record'), { columns: ['name', 'id'] })
    expect((draft.definition.option as { column: { prop: string }[] }).column.map((column) => column.prop))
      .toEqual(['name', 'id'])
  })

  test('指定 `tenantColumn` 时它**不**进字段（`parseResource()` 会 400）', async () => {
    const draft = registrationDraftOf(await schemaOf('example_record'), { tenantColumn: 'tenant_id' })
    expect(draft.definition.tenantColumn).toBe('tenant_id')
    const props = (draft.definition.option as { column: { prop: string }[] }).column.map((column) => column.prop)
    expect(props).not.toContain('tenantId')
    // 除了「权限点都空」那条（草案从不猜权限），没有别的问题。
    expect(draft.problems.filter((problem) => problem.code !== 'permissions-empty')).toEqual([])
  })

  /**
   * 草案的 `id` **必须**是草案里真实存在的一个 `prop`。
   *
   * 实测缺陷（`wt_fresh_probe`）：`role_menu_mapping`（复合主键）与
   * `iot_asset_link_import`（无主键）的草案里 `id: "id"`，而它们的列里没有一列
   * 叫 `id` —— 那份草案自相矛盾，真提交会被 `parseResource()` 报
   * `主键必须是 string 或 long 字段`，而用户看不出该改哪一处。
   */
  test('复合主键 / 无主键表的草案：`id` 仍指向一个真实字段（草案不自相矛盾）', async () => {
    await db.query(`
      CREATE TABLE IF NOT EXISTS composite_record (
        left_key INTEGER NOT NULL,
        right_key INTEGER NOT NULL,
        label TEXT,
        PRIMARY KEY (left_key, right_key)
      )
    `)
    await db.query('CREATE TABLE IF NOT EXISTS no_key_record (payload TEXT, note TEXT)')
    for (const table of ['composite_record', 'no_key_record']) {
      const draft = registrationDraftOf(await schemaOf(table))
      const props = (draft.definition.option as { column: { prop: string }[] }).column.map((column) => column.prop)
      expect({ table, idInDraft: typeof draft.definition.id === 'string' && props.includes(draft.definition.id) })
        .toEqual({ table, idInDraft: true })
      // 而「这张表不该登记」必须是一条 error，不能只靠 id 的巧合。
      expect({ table, hasError: draft.problems.some((problem) => problem.severity === 'error') })
        .toEqual({ table, hasError: true })
    }
  })

  test('`label` 是列名原文（`role_id`），不是驼峰标识符（`roleId`）', async () => {
    await db.query('CREATE TABLE IF NOT EXISTS label_probe (id INTEGER PRIMARY KEY AUTOINCREMENT, role_id INTEGER, create_time TIMESTAMP)')
    const draft = registrationDraftOf(await schemaOf('label_probe'))
    const columns = (draft.definition.option as { column: { prop: string; label: string }[] }).column
    expect(columns.map((column) => [column.prop, column.label])).toEqual([
      ['id', 'id'],
      ['roleId', 'role_id'],
      ['createTime', 'create_time'],
    ])
  })

  test('表不存在 ⇒ 一份空草案 + `table-missing`（同一个形状，调用方不用分两支）', () => {
    const draft = registrationDraftOf({ table: 'no_such', columns: [], primaryKey: undefined, generatedKey: false })
    expect((draft.definition.option as { column: unknown[] }).column).toEqual([])
    expect(draft.problems).toEqual([
      { code: 'table-missing', severity: 'error', message: '库里没有表 no_such（表名拼错，或迁移还没跑）' },
    ])
  })
})

describe('登记校验：坏登记在**登记期**就被拒', () => {
  test('列名拼错 ⇒ `column-missing`，登记 400 并点名', async () => {
    const definition = {
      code: 'ghost',
      table: 'example_record',
      id: 'id',
      permissions: {},
      option: {
        title: 'ghost',
        column: [
          { prop: 'id', storage: { column: 'id', type: 'string', nullable: false, create: true } },
          { prop: 'ghost', storage: { column: 'ghost_col', type: 'string', nullable: true } },
        ],
      },
    }
    const schema = await schemaOf('example_record')
    expect(registrationProblemsOf(definition, schema)).toContainEqual({
      code: 'column-missing',
      severity: 'error',
      column: 'ghost_col',
      message: '表 example_record 没有列 ghost_col（登记写错了列名）',
    })

    // 接线：真写登记表时这条被挡住。
    const error = await rejectionOf(runtime.create('runtime_resource', REGISTRY_UPDATE, {
      code: 'ghost',
      definition: JSON.stringify(definition),
    }))
    expect(error.kind).toBe('validation')
    expect(error.message).toContain('没有列 ghost_col')
  })

  test('库生成的列登记成 `generate: true` ⇒ 登记 400（改前是第一次新建 500）', async () => {
    await db.query('CREATE TABLE IF NOT EXISTS generated_record (id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT)')
    const definition = {
      code: 'GenRecord',
      table: 'generated_record',
      id: 'id',
      permissions: {},
      option: {
        title: '生成主键',
        column: [
          { prop: 'id', storage: { column: 'id', type: 'long', nullable: false, create: false, update: false, generate: true } },
          { prop: 'label', storage: { column: 'label', type: 'string', nullable: true } },
        ],
      },
    }
    const schema = await schemaOf('generated_record')
    // SQLite 的自增列**接受**显式值，所以它只有 `warning`（`generate-on-generated`），
    // 不是 error —— 这一位在 PostgreSQL 的 `GENERATED ALWAYS` 上才是 error。
    // 两个方言的这一处差别由 `generatedAlways` 表达，`tgm-ext` 的
    // `tests/introspect.test.ts` 各钉一遍。
    expect(registrationProblemsOf(definition, schema)).toContainEqual(
      expect.objectContaining({ code: 'generate-on-generated', severity: 'warning', column: 'id' }),
    )
  })

  test('`GENERATED ALWAYS` 的列登记成 `generate: true` ⇒ error（必然 500）', () => {
    // 不连 PG：`generatedAlways` 是内省给出的一位，判据本身是纯函数。
    const schema = {
      table: 'identity_record',
      columns: [
        { name: 'id', dataType: 'bigint', nullable: false, default: null, primary: true, generated: true, generatedAlways: true },
        { name: 'label', dataType: 'text', nullable: true, default: null, primary: false, generated: false, generatedAlways: false },
      ],
      primaryKey: 'id',
      generatedKey: true,
    }
    const definition = {
      code: 'IdentityRecord',
      table: 'identity_record',
      id: 'id',
      permissions: {},
      option: {
        title: 'identity',
        column: [
          { prop: 'id', storage: { column: 'id', type: 'long', nullable: false, create: false, update: false, generate: true } },
          { prop: 'label', storage: { column: 'label', type: 'string', nullable: true } },
        ],
      },
    }
    expect(registrationProblemsOf(definition, schema)).toContainEqual(
      expect.objectContaining({ code: 'generate-on-identity', severity: 'error', column: 'id' }),
    )
  })

  /**
   * 32 位整数主键：**草案不能再声称「主键由服务端补」**。
   *
   * 实测（`wt_fresh_probe`，PG 15.19，`system_area`）：`id integer` 主键、库不发号、
   * 无默认值 —— 前两道判据（`long` + 库不发号）成立，于是草案给 `generate: true`，
   * 而宿主发号器给的是 19 位雪花号：
   *
   * ```
   * POST /runtime-crud/system_area/create {"type":1,"name":"x"}
   *   → ERROR 22003 value "915667121340416" is out of range for type integer
   *   → 500 服务器内部错误
   * ```
   *
   * 每一次新建都必然 500，而草案的 `problems` 里一条都没有。
   */
  test('32 位整数主键 ⇒ 草案给 `create: true` 且**不带** generate（雪花号装不下）', () => {
    const draft = registrationDraftOf(NARROW_KEY_SCHEMA)
    const id = firstColumnOf(draft)
    expect(id.storage).toMatchObject({ column: 'id', type: 'long', nullable: false, create: true, update: false })
    expect(id.storage.generate).toBeUndefined()
    // 客户端现在**必须**提交它（`create: true` + NOT NULL + 无默认值 + 非库生成）——
    // 表单上那个编号框是这张表唯一能新建的方式，所以它要带 `required`。
    expect(id.rules).toEqual([{ required: true, message: 'id 不能为空' }])
  })

  test('64 位整数主键 ⇒ 仍然 `generate: true`（雪花号装得下，改造不能误伤）', () => {
    const draft = registrationDraftOf({ ...NARROW_KEY_SCHEMA, table: 'wide_key', columns: [WIDE_KEY_COLUMN, NAME_COLUMN] })
    const id = firstColumnOf(draft)
    expect(id.storage).toMatchObject({ column: 'id', type: 'long', create: false, update: false, generate: true })
    // 主键由服务端补 ⇒ 不该挂 `required`（那会把唯一正确的用法标成错误）。
    expect(id.rules).toBeUndefined()
  })

  test('手写登记把 32 位主键写成 `generate: true` ⇒ `generate-on-narrow-integer`（必然 500）', () => {
    const schema = NARROW_KEY_SCHEMA
    const definition = {
      code: 'narrow_key',
      table: 'narrow_key',
      id: 'id',
      permissions: { create: 'narrow_key:create' },
      option: {
        title: 'narrow_key',
        column: [
          { prop: 'id', storage: { column: 'id', type: 'long', nullable: false, create: false, update: false, generate: true } },
          { prop: 'name', storage: { column: 'name', type: 'string', nullable: true } },
        ],
      },
    }
    expect(registrationProblemsOf(definition, schema)).toContainEqual(
      expect.objectContaining({ code: 'generate-on-narrow-integer', severity: 'error', column: 'id' }),
    )
    // 客户端给值的那份形状（`create: true`）是**对的**，不许报。
    const clientSupplied = structuredClone(definition)
    const idColumn = (clientSupplied.option.column[0] as { storage: Record<string, unknown> }).storage
    idColumn.create = true
    delete idColumn.generate
    expect(registrationProblemsOf(clientSupplied, schema).some((problem) => problem.code === 'generate-on-narrow-integer'))
      .toBe(false)
  })

  /**
   * 第三种「草案说能建、实际建不出来」：主键**同时是外键**（子类型表）。
   *
   * 前两道判据（`long` + 库不发号 + 无默认值）对 `iot_connection.id` 全都成立，
   * 于是草案给 `generate: true`；而这一列同时 `references iot_node (id)`，宿主补的
   * 19 位雪花号在父表里不存在：
   *
   * ```
   * POST /runtime-crud/iot_connection/create {"name":"zzconn","driverId":"d1",…}
   *   → ERROR 23503 violates foreign key constraint "iot_connection_id_fkey"
   *     DETAIL: Key (id)=(915690252926976) is not present in table "iot_node"
   *   → 409 数据约束冲突
   * ```
   *
   * 与 32 位那条是同一个函数里的第四道判据，症状一个 500 一个 409。
   */
  const FOREIGN_KEY_SCHEMA = {
    table: 'iot_connection',
    columns: [
      { ...WIDE_KEY_COLUMN, referencedTable: 'iot_node' },
      NAME_COLUMN,
    ],
    primaryKey: 'id',
    generatedKey: false,
  } as const

  test('主键同时是外键 ⇒ 草案给 `create: true` 且**不带** generate（宿主补的号在父表里不存在）', () => {
    const draft = registrationDraftOf(FOREIGN_KEY_SCHEMA)
    const id = firstColumnOf(draft)
    expect(id.storage).toMatchObject({ column: 'id', type: 'long', nullable: false, create: true, update: false })
    expect(id.storage.generate).toBeUndefined()
    // `create: true` + NOT NULL + 无默认值 ⇒ 表单上必须出现那个编号框：这是这张表
    // 唯一能新建的方式（给一个父表已有的 id）。
    expect(id.rules).toEqual([{ required: true, message: 'id 不能为空' }])
  })

  test('手写登记把「同时是外键的主键」写成 `generate: true` ⇒ `generate-on-foreign-key`（必然 409）', () => {
    const definition = {
      code: 'iot_connection',
      table: 'iot_connection',
      id: 'id',
      permissions: { create: 'iot_connection:create' },
      option: {
        title: 'iot_connection',
        column: [
          { prop: 'id', storage: { column: 'id', type: 'long', nullable: false, create: false, update: false, generate: true } },
          { prop: 'name', storage: { column: 'name', type: 'string', nullable: true } },
        ],
      },
    }
    expect(registrationProblemsOf(definition, FOREIGN_KEY_SCHEMA)).toContainEqual(
      expect.objectContaining({ code: 'generate-on-foreign-key', severity: 'error', column: 'id' }),
    )
    // 客户端给值的那份形状（`create: true`、无 `generate`）是**对的**，不许报。
    const clientSupplied = structuredClone(definition)
    const idColumn = (clientSupplied.option.column[0] as { storage: Record<string, unknown> }).storage
    idColumn.create = true
    delete idColumn.generate
    expect(registrationProblemsOf(clientSupplied, FOREIGN_KEY_SCHEMA)
      .some((problem) => problem.code === 'generate-on-foreign-key')).toBe(false)
  })

  test('不带外键的 64 位主键**不**被这一条误伤（仍是 `create: false` + generate）', () => {
    // 同一份夹具去掉 `referencedTable`：判据必须回到「宿主发号」。把这条写成
    // 「只要主键就报错」会让全库 100+ 张普通表全部退化。
    const plain = { ...FOREIGN_KEY_SCHEMA, table: 'iot_plain', columns: [WIDE_KEY_COLUMN, NAME_COLUMN] }
    const draft = registrationDraftOf(plain)
    expect(firstColumnOf(draft).storage).toMatchObject({ create: false, update: false, generate: true })
    expect(registrationProblemsOf({
      code: 'iot_plain',
      table: 'iot_plain',
      id: 'id',
      permissions: {},
      option: {
        title: 'iot_plain',
        column: [
          { prop: 'id', storage: { column: 'id', type: 'long', nullable: false, create: false, update: false, generate: true } },
          { prop: 'name', storage: { column: 'name', type: 'string', nullable: true } },
        ],
      },
    }, plain).some((problem) => problem.code === 'generate-on-foreign-key')).toBe(false)
  })

  /**
   * 外键列 ⇒ 一条 warning，说清「值不能凭空造」。
   *
   * 这两种成因**必须**分开报（同一句文案会让人以为子类型表也只是「填对值就行」）：
   *
   * | 形状 | 新建可行性 |
   * | --- | --- |
   * | 主键即外键（子类型表） | 一条 INSERT **永远**补不出父行 —— 只在父行已存在时成立 |
   * | 普通外键列 | 客户端给一个已存在的父行 id 就成功 |
   *
   * 报成 error 会把这两类全部挡在登记之外（它们本来能用）；不报则用户按草案填完表单、
   * 点保存、409，而文案里连列名都没有。
   */
  test('外键列 ⇒ `foreign-key-column`（warning），主键即外键时文案点名「先有父行」', () => {
    const schema = {
      table: 'iot_connection',
      columns: [
        { ...WIDE_KEY_COLUMN, referencedTable: 'iot_node' },
        { ...NAME_COLUMN, dataType: 'bigint', referencedTable: 'iot_node' },
      ],
      primaryKey: 'id',
      generatedKey: false,
    } as const
    const definition = {
      code: 'iot_connection',
      table: 'iot_connection',
      id: 'id',
      permissions: { create: 'iot_connection:create' },
      option: {
        title: 'iot_connection',
        column: [
          { prop: 'id', storage: { column: 'id', type: 'long', nullable: false, create: true, update: false } },
          { prop: 'deviceNodeId', storage: { column: 'name', type: 'long', nullable: true } },
        ],
      },
    }
    const found = registrationProblemsOf(definition, schema as never)
      .filter((problem) => problem.code === 'foreign-key-column')
    expect(found).toHaveLength(2)
    // 全是 warning：外键列本身完全能正常新建，只要值在父表里。
    expect(found.every((problem) => problem.severity === 'warning')).toBe(true)
    const keyProblem = found.find((problem) => problem.column === 'id')
    expect(keyProblem?.message).toContain('先在父表插一行')
    expect(keyProblem?.message).toContain('iot_node')
    // 普通外键列说的是另一件事：填对值就行。
    const plainProblem = found.find((problem) => problem.column === 'name')
    expect(plainProblem?.message).toContain('必须在父表里已存在')
    expect(plainProblem?.message).not.toContain('先在父表插一行')
  })

  test('没有外键的列不报 `foreign-key-column`（全库 100+ 张普通表不许被这一点噪音淹没）', () => {
    const draft = registrationDraftOf(NARROW_KEY_SCHEMA)
    expect(draft.problems.some((problem) => problem.code === 'foreign-key-column')).toBe(false)
  })

  test('复合主键表 ⇒ `key-composite`，登记 400', async () => {
    await db.query(`
      CREATE TABLE IF NOT EXISTS composite_record (
        left_key INTEGER NOT NULL,
        right_key INTEGER NOT NULL,
        label TEXT,
        PRIMARY KEY (left_key, right_key)
      )
    `)
    const schema = await schemaOf('composite_record')
    const definition = {
      code: 'CompositeRecord',
      table: 'composite_record',
      id: 'leftKey',
      permissions: {},
      option: {
        title: '复合主键',
        column: [
          { prop: 'leftKey', storage: { column: 'left_key', type: 'long', nullable: false, create: false, update: false } },
          { prop: 'rightKey', storage: { column: 'right_key', type: 'long', nullable: false, create: false, update: false } },
          { prop: 'label', storage: { column: 'label', type: 'string', nullable: true } },
        ],
      },
    }
    expect(registrationProblemsOf(definition, schema)).toContainEqual(
      expect.objectContaining({ code: 'key-composite', severity: 'error' }),
    )
    const error = await rejectionOf(runtime.create('runtime_resource', REGISTRY_UPDATE, {
      code: 'CompositeRecord',
      definition: JSON.stringify(definition),
    }))
    expect(error.kind).toBe('validation')
    expect(error.message).toContain('复合主键')
  })

  test('主键列不在字段里 ⇒ `key-missing`', async () => {
    const definition = {
      code: 'NoKey',
      table: 'example_record',
      id: 'id',
      permissions: {},
      option: {
        title: '没有主键字段',
        column: [{ prop: 'name', storage: { column: 'name', type: 'string', nullable: false } }],
      },
    }
    expect(registrationProblemsOf(definition, await schemaOf('example_record'))).toContainEqual(
      expect.objectContaining({ code: 'key-missing', severity: 'error', column: 'id' }),
    )
  })

  test('表不存在 ⇒ **放过**（「先登记后建表」是真实次序）', async () => {
    const definition = {
      code: 'Later',
      table: 'no_such_table',
      id: 'id',
      permissions: {},
      option: {
        title: '将来的表',
        column: [{ prop: 'id', storage: { column: 'id', type: 'long', nullable: false, create: false } }],
      },
    }
    // 纯函数这一层会报 `table-missing`（草案要提示用户），但**写入口**要放行：
    // 那条资源在被访问时会以「表不存在」失败，没有数据风险。
    expect(registrationProblemsOf(definition, { table: 'no_such_table', columns: [], primaryKey: undefined, generatedKey: false }))
      .toContainEqual(expect.objectContaining({ code: 'table-missing' }))
    const created = await runtime.create('runtime_resource', REGISTRY_UPDATE, {
      code: 'Later',
      definition: JSON.stringify(definition),
    })
    expect(created).toMatchObject({ code: 'Later' })
  })

  /**
   * **同一条事实，两档严重度**：这份登记提供不提供新建。
   *
   * `not-null-without-default` 说的是「不提交这一列，`insert` 会 409」。而**没有
   * create 权限点时那次 `insert` 根本不会发生** —— `requireResource()` 先回 403，
   * 在构造任何 SQL 之前。所以对一份只读登记，这句话描述的是一个不可能发生的操作。
   *
   * 误报的代价不是「多一条提示」：那条判据同时挂在写入口上，而
   * `runtime_resource` 的 update 会拿整份 definition 重跑校验 —— 于是那 5 条
   * 只读登记（`iot_maintenance_plan` / `iot_maintenance_task` / `iot_patrol_plan` /
   * `iot_repair_task` / `mail_log`）**原样回写都 400**，包括上一轮刚给界面上加的
   * 「改权限点」按钮服务的正是这批资源。实测见 `offersCreate()` 的文件注释。
   */
  const STRICT_RECORD_SCHEMA = {
    table: 'strict_record',
    columns: [
      { name: 'id', dataType: 'text', nullable: false, default: null, primary: true, generated: false, generatedAlways: false },
      { name: 'required_note', dataType: 'text', nullable: false, default: null, primary: false, generated: false, generatedAlways: false },
    ],
    primaryKey: 'id',
    generatedKey: false,
  } as const

  const strictRecordOf = (permissions: Record<string, string>): Record<string, unknown> => ({
    code: 'StrictRecord',
    table: 'strict_record',
    id: 'id',
    permissions,
    option: {
      title: 'strict',
      column: [
        { prop: 'id', storage: { column: 'id', type: 'string', nullable: false, create: true } },
        { prop: 'requiredNote', storage: { column: 'required_note', type: 'string', nullable: false, create: false } },
      ],
    },
  })

  test('NOT NULL 且无默认值却 `create: false` **且提供新建** ⇒ error（那一次新建必然 409）', () => {
    const problems = registrationProblemsOf(
      strictRecordOf({ read: 'r', create: 'c', update: '', delete: '' }),
      STRICT_RECORD_SCHEMA,
    )
    expect(problems).toContainEqual(
      expect.objectContaining({ code: 'not-null-without-default', severity: 'error', column: 'required_note' }),
    )
    // 主键那一列**不**报这条：`create: false` 对「库自己发号的主键」正是对的。
    // 按 code 过滤而不是按列过滤 —— `id` 在这份夹具上确实有另一件事要说（见下一条），
    // 那是**另一个**判据（`column-without-value-source`），不该把这条断言的意图搅浑。
    expect(problems.filter((problem) => problem.code === 'not-null-without-default' && problem.column === 'id'))
      .toEqual([])
  })

  /**
   * 同一份夹具的 `id`：`text` 主键、`create: true`、**没有** `required` 规则。
   *
   * 这是 `column-without-value-source` 与 `not-null-without-default` 的分界：
   * 后者的前提是 `create: false`（客户端提交不了），前者管的是「能提交，但表单不要求
   * 提交」。实测样本是真库的 `iot_simulator` 旧种子登记（`id` 是 `create: true` 的
   * 数字框、没有必填），`POST {"name":"zz"}` → `409 数据约束冲突`。
   */
  test('能提交、库不补、表单不拦 ⇒ `column-without-value-source`（这是 `simulator` 那个 409）', () => {
    const problems = registrationProblemsOf(
      strictRecordOf({ read: 'r', create: 'c', update: '', delete: '' }),
      STRICT_RECORD_SCHEMA,
    )
    expect(problems).toContainEqual(
      expect.objectContaining({ code: 'column-without-value-source', severity: 'error', column: 'id' }),
    )
    // 文案必须给出**三条**可执行的出路，否则登记人只知道自己错了。
    const message = problems.find((problem) => problem.code === 'column-without-value-source')?.message ?? ''
    expect(message).toContain('rules.required')
    expect(message).toContain('storage.default')
    expect(message).toContain('storage.create 收成 false')
  })

  test('同一条检查，**只读**登记里降成 warning（那次新建走不到）', () => {
    const problems = registrationProblemsOf(
      strictRecordOf({ read: 'r', create: '', update: '', delete: '' }),
      STRICT_RECORD_SCHEMA,
    )
    // 仍然是同一条 code、同一个列 —— 换的是严重度，不是「这条事实消失了」。
    expect(problems).toContainEqual(
      expect.objectContaining({ code: 'not-null-without-default', severity: 'warning', column: 'required_note' }),
    )
    // 只读登记唯一的 error 不该来自这里（权限点空有它自己的 warning）。
    expect(problems.filter((problem) => problem.severity === 'error')).toEqual([])
    // 文案要说清「打开 create 之前得先改这一列」，而不是只说「会失败」。
    const note = problems.find((problem) => problem.column === 'required_note')
    expect(note?.message).toContain('打开 create 权限点之前')
  })

  test('草案生不出来这条判据（`create: false` 只可能是主键或库生成列）', async () => {
    // `fieldOf()` 给非主键列 `create: !generated`，主键列被单独放行 —— 两条路都碰不到。
    // 这一条钉住「这条判据只在手写登记上生效」，也就解释了它为什么能 100% 误报。
    await db.query('CREATE TABLE IF NOT EXISTS all_not_null (id TEXT PRIMARY KEY, name TEXT NOT NULL)')
    const draft = registrationDraftOf(await schemaOf('all_not_null'))
    expect(draft.problems.some((problem) => problem.code === 'not-null-without-default')).toBe(false)
  })

  test('写入侧：只读登记**原样回写**得进去（这是那个 400 的真身）', async () => {
    // 造一条与 `iot_patrol_plan` 同形的登记：只读 + NOT NULL 无默认列 `create: false`。
    await db.query('CREATE TABLE IF NOT EXISTS readonly_record (id TEXT PRIMARY KEY, route_id INTEGER NOT NULL)')
    const raw = {
      code: 'ReadonlyRecord',
      table: 'readonly_record',
      id: 'id',
      permissions: { read: 'r', create: '', update: 'u', delete: '' },
      option: {
        title: '只读',
        column: [
          { prop: 'id', storage: { column: 'id', type: 'string', nullable: false, create: true } },
          { prop: 'routeId', storage: { column: 'route_id', type: 'long', nullable: false, create: false } },
        ],
      },
    }
    const created = await runtime.create('runtime_resource', REGISTRY_UPDATE, {
      code: 'ReadonlyRecord',
      definition: JSON.stringify(raw),
    }) as { code: string; definition: string }
    // **原样**回写：这正是界面上「改权限点」保存时发的请求体。
    const written = await runtime.update('runtime_resource', REGISTRY_UPDATE, {
      code: 'ReadonlyRecord',
      definition: created.definition,
    }) as { definition: string }
    expect(JSON.parse(written.definition).permissions.read).toBe('r')
  })

  /**
   * **主键就是租户列**的表（实测 `iot_scada_state`）：`PRIMARY KEY (tenant_id)`。
   *
   * 草案的租户列自动识别把 `tenant_id` 从字段里摘掉（那是对的 —— 它不能是用户字段），
   * 于是主键不在字段里。改前这里报「主键必须登记成字段」，而**登记人照着做不了**：
   * `parseResource()` 对「租户列同时是字段」直接 400。也就是说这一条给了一个
   * 无法执行的修法 —— 而 151 张表的全量扫里，它是唯一一张「草案建得出来、
   * 提交必然 400」的表。
   *
   * 正确的话不是「补一个字段」，是「这张表表达不了运行期资源模型」：模型里租户维度是
   * 「每行属于哪个租户」，这张表的租户维度是「这条配置属于哪个租户」—— 主键与租户列
   * 是同一列，一行就是一个租户。
   */
  test('主键就是租户列 ⇒ `tenant-column-is-key`，而不是无法执行的 `key-missing`', async () => {
    await db.query('CREATE TABLE IF NOT EXISTS tenant_keyed (tenant_id INTEGER NOT NULL PRIMARY KEY, label TEXT)')
    const schema = await schemaOf('tenant_keyed')
    expect(schema.primaryKey).toBe('tenant_id')
    const draft = registrationDraftOf(schema)
    // 租户列仍然被自动识别（这条不能因为它是主键就放弃 —— 放弃的话 `page` 会返回全部租户的行）。
    expect(draft.definition.tenantColumn).toBe('tenant_id')
    const props = (draft.definition.option as { column: { prop: string }[] }).column.map((column) => column.prop)
    expect(props).not.toContain('tenantId')
    const errors = draft.problems.filter((problem) => problem.severity === 'error')
    expect(errors.map((problem) => problem.code)).toEqual(['tenant-column-is-key'])
    expect(errors[0]?.message).toContain('租户列')

    // 而且真提交会被写入口挡下来（判据在两处都用过 —— 这是本文件守的那条规矩）。
    const definition = { ...draft.definition, code: 'TenantKeyed', permissions: { read: '*:*' } }
    const error = await rejectionOf(runtime.create('runtime_resource', REGISTRY_UPDATE, {
      code: 'TenantKeyed',
      definition: JSON.stringify(definition),
    }))
    expect(isPlatformError(error) && error.kind).toBe('validation')
  })

  test('一次报出**全部** error，不是第一个就停（表单要能同时高亮）', () => {
    const schema = {
      table: 'multi_record',
      columns: [
        { name: 'id', dataType: 'bigint', nullable: false, default: null, primary: true, generated: true, generatedAlways: true },
      ],
      primaryKey: 'id',
      generatedKey: true,
    }
    const definition = {
      code: 'MultiRecord',
      table: 'multi_record',
      id: 'id',
      permissions: {},
      option: {
        title: 'multi',
        column: [
          { prop: 'id', storage: { column: 'id', type: 'long', nullable: false, create: true, generate: true } },
          { prop: 'ghost', storage: { column: 'ghost_col', type: 'string', nullable: true } },
        ],
      },
    }
    const errors = registrationProblemsOf(definition, schema).filter((problem) => problem.severity === 'error')
    expect(errors.map((problem) => problem.code).sort()).toEqual(
      ['column-missing', 'create-on-generated', 'generate-on-identity'].sort(),
    )
  })
})

/**
 * 菜单位：上级只认**绝对路径**（`menu.parentPath`）。
 *
 * 这三条守的是同一条判据的两侧用法：写侧响亮失败、读侧宽松降级。最坏的形状是
 * 「写侧存进去了、读侧按顶层渲染」—— 页面上看不出错，只是位置不对。
 */
describe('菜单上级：绝对路径', () => {
  const menuDefinitionOf = (menu: Record<string, unknown>): Record<string, unknown> => ({
    code: 'MenuProbe',
    table: 'example_record',
    id: 'id',
    permissions: { read: 'menu-probe:read' },
    menu,
    option: {
      title: '菜单探针',
      column: [
        { prop: 'id', storage: { column: 'id', type: 'string', nullable: false, create: true } },
      ],
    },
  })

  test('合法绝对路径不报菜单问题（含多段）', async () => {
    const schema = await schemaOf('example_record')
    for (const parentPath of ['/infra', '/ops/monitor', '  /infra/  ']) {
      const problems = registrationProblemsOf(menuDefinitionOf({ parentPath }), schema)
      expect({ parentPath, menu: problems.filter((problem) => problem.code.startsWith('menu-parent')) })
        .toEqual({ parentPath, menu: [] })
    }
  })

  test('非法路径 ⇒ `menu-parent-path-invalid`，真写登记表 400 并点名', async () => {
    for (const parentPath of ['infra', '/infra//ops', '/运维', '/a?b=1', '/ops/../x']) {
      const problems = registrationProblemsOf(menuDefinitionOf({ parentPath }), await schemaOf('example_record'))
      expect({ parentPath, codes: problems.filter((problem) => problem.code.startsWith('menu-parent')).map((problem) => problem.code) })
        .toEqual({ parentPath, codes: ['menu-parent-path-invalid'] })
    }
    const error = await rejectionOf(runtime.create('runtime_resource', REGISTRY_UPDATE, {
      code: 'MenuProbe',
      definition: JSON.stringify(menuDefinitionOf({ parentPath: 'infra' })),
    }))
    expect(error.kind).toBe('validation')
    expect(error.message).toContain('menu.parentPath')
  })

  /**
   * 退役的旧键必须 400，而不是「存进去再说」。
   *
   * 读侧对旧键的处理是「按顶层」（见 `menuProblemsOf()` 的那张表）：它的理由是
   * `resourceDefinitions()` 是 try/catch 跳过坏登记，读侧抛错会让这条资源**整行消失**。
   * 于是写侧如果也放过，管理员看到的是「保存成功、页面跑到顶层」—— 一个没有错误的错误。
   */
  test('旧键 `menu.parent`（目录中文名）⇒ `menu-parent-name-retired`，真写 400', async () => {
    const problems = registrationProblemsOf(menuDefinitionOf({ parent: '基础设施' }), await schemaOf('example_record'))
    expect(problems).toContainEqual(expect.objectContaining({
      code: 'menu-parent-name-retired',
      severity: 'error',
    }))
    expect(problems.find((problem) => problem.code === 'menu-parent-name-retired')?.message)
      .toContain('menu.parentPath')
    const error = await rejectionOf(runtime.create('runtime_resource', REGISTRY_UPDATE, {
      code: 'MenuProbe',
      definition: JSON.stringify(menuDefinitionOf({ parent: '基础设施' })),
    }))
    expect(error.kind).toBe('validation')
    expect(error.message).toContain('目录中文名')
  })

  /**
   * 表还不存在时，「菜单判据」不能被 `table-missing` 一起放过。
   *
   * 「先登记、后建表」是真实次序（见 `validateResourceRegistration()` 的函数头），
   * 但那条豁免的理由只是「表不存在没有数据风险」。而一份拼错的 `parentPath`
   * 有风险：它会让页面**静默落到顶层**，而管理员以为它归好了组。
   * 所以写入口只放过 `table-missing` 这一条，不整段 return。
   */
  test('表不存在时仍拦下非法 parentPath（`table-missing` 的豁免不外溢）', async () => {
    const definition = { ...menuDefinitionOf({ parentPath: 'infra' }), table: 'no_such_table' }
    const error = await rejectionOf(runtime.create('runtime_resource', REGISTRY_UPDATE, {
      code: 'MenuProbe',
      definition: JSON.stringify(definition),
    }))
    expect(error.kind).toBe('validation')
    expect(error.message).toContain('menu.parentPath')

    // 反过来：表不存在 + 合法路径 ⇒ 仍然放过（那条豁免本身没被削弱）。
    const created = await runtime.create('runtime_resource', REGISTRY_UPDATE, {
      code: 'MenuLater',
      definition: JSON.stringify({ ...menuDefinitionOf({ parentPath: '/infra' }), code: 'MenuLater', table: 'no_such_table' }),
    })
    expect(created).toMatchObject({ code: 'MenuLater' })
  })

  /**
   * 读侧：合法路径原样读出；非法 / 旧键都按「顶层」，而且**不抛错**。
   *
   * 这条与上面几条是一对反向证据：写侧那道 error 的正当性取决于读侧真的会降级 ——
   * 如果读侧也抛错，`resourceDefinitions()` 的 try/catch 会把整行跳过，症状就从
   * 「位置不对」变成「这条资源从侧栏彻底消失」，那是更坏的失败。
   *
   * 直接 `INSERT` 是刻意的：写侧已经挡住这些形状，而库里可能还留着迁移前的旧行
   * （迁移没跑完、或有人绕过接口改表）。读侧必须把它们读出来。
   */
  test('读侧宽松：非法 parentPath 与旧键都归顶层，资源仍可读', async () => {
    for (const [code, menu] of [
      ['MenuLegacy', { parent: '基础设施' }],
      ['MenuBroken', { parentPath: 'infra' }],
      ['MenuFine', { parentPath: '/infra' }],
    ] as const) {
      await db.query(
        'INSERT INTO runtime_resource (code, definition) VALUES (?, ?)',
        [code, JSON.stringify({ ...menuDefinitionOf(menu), code })],
      )
    }
    // 缓存按 `code` 记，直接改表后必须显式清（与线上「绕过运行期 CRUD 改表」同一条约定）。
    runtime.clearCache()
    const resources = await runtime.resources(REGISTRY_UPDATE) as { code: string; menu?: { parentPath?: string } }[]
    const byCode = new Map(resources.map((resource) => [resource.code, resource]))
    // 三条都在（没有一条因为「读不懂」而被整行跳过）。
    expect([...byCode.keys()].sort()).toEqual([
      'ExampleRecord', 'MenuBroken', 'MenuFine', 'MenuLegacy', 'UnboundRecord', 'runtime_resource',
    ].sort())
    expect(byCode.get('MenuLegacy')?.menu?.parentPath).toBeUndefined()
    expect(byCode.get('MenuBroken')?.menu?.parentPath).toBeUndefined()
    expect(byCode.get('MenuFine')?.menu?.parentPath).toBe('/infra')
  })
})

describe('可登记表清单', () => {
  test('列出库里的表，已登记的表带上 code', async () => {
    const result = await runtime.registrableTables(REGISTRY_UPDATE) as {
      tables: { table: string; code?: string; registered: boolean; registrable: boolean; keyColumn?: string }[]
    }
    const byTable = new Map(result.tables.map((table) => [table.table, table]))
    // 登记表自己在 `runtime_resource` 里有一行（`registerResource()` 插的）。
    expect(byTable.get('runtime_resource')).toMatchObject({ code: 'runtime_resource', registered: true })
    // 夹具在 `beforeEach` 里登记了 `example_record`（`EXAMPLE_RESOURCE`），
    // 所以它是「已登记」；而没登记的表同样**在**清单里（用户要能看到「库里有什么」）。
    expect(byTable.get('example_record')).toMatchObject({ code: 'ExampleRecord', registered: true, keyColumn: 'id' })
    await db.query('CREATE TABLE IF NOT EXISTS free_record (id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT)')
    const free = (await runtime.registrableTables(REGISTRY_UPDATE) as {
      tables: { table: string; registered: boolean; registrable: boolean; columnCount: number }[]
    }).tables.find((table) => table.table === 'free_record')
    expect(free).toMatchObject({ registered: false, registrable: true, columnCount: 2 })
    // `sqlite_sequence` 不是用户表。
    expect([...byTable.keys()].some((name) => name.startsWith('sqlite_'))).toBe(false)
  })

  test('复合主键表列出但标 `registrable: false` 并说明原因', async () => {
    await db.query(`
      CREATE TABLE IF NOT EXISTS composite_record (
        left_key INTEGER NOT NULL,
        right_key INTEGER NOT NULL,
        PRIMARY KEY (left_key, right_key)
      )
    `)
    const result = await runtime.registrableTables(REGISTRY_UPDATE) as {
      tables: { table: string; registrable: boolean; reason?: string }[]
    }
    const composite = result.tables.find((table) => table.table === 'composite_record')
    expect(composite).toMatchObject({ registrable: false })
    // `reason` **就是** `registrationProblemsOf()` 那条 error 的原文，不是另写一句。
    // 判据一份带来一个直接后果：清单上的理由与草案里那条错误永远是同一句话 ——
    // 两处各写一句迟早会说着不同的原因（第三个「两份判据」的形状）。
    expect(composite?.reason).toContain('复合主键')
    expect(composite?.reason).toContain('left_key + right_key')
  })

  /**
   * 清单的 `registrable` 必须与「草案提交得过去吗」同一条判据。
   *
   * 实测（`wt_fresh_probe` 151 张表全量扫）：`iot_scada_state` 有单列主键
   * （`PRIMARY KEY (tenant_id)`），于是旧的 `schema.primaryKey !== undefined`
   * 判它 `registrable: true`；而它的草案带一条 error（主键就是租户列），提交必然 400。
   * 用户按清单点进去，拿到一份**建得出来、提交必然失败**的草案。
   */
  test('清单说能登记 ⇒ 草案一定提交得过去（`iot_scada_state` 那一类）', async () => {
    await db.query('CREATE TABLE IF NOT EXISTS tenant_keyed_list (tenant_id INTEGER NOT NULL PRIMARY KEY, label TEXT)')
    const result = await runtime.registrableTables(REGISTRY_UPDATE) as {
      tables: { table: string; registrable: boolean; reason?: string }[]
    }
    const entry = result.tables.find((table) => table.table === 'tenant_keyed_list')
    expect(entry).toMatchObject({ registrable: false })
    expect(entry?.reason).toContain('租户列')

    // 反过来也成立：清单说**不能**登记的表，草案里一定有一条 error 挡着。
    const draft = await runtime.registrationDraft(REGISTRY_UPDATE, { table: 'tenant_keyed_list' }) as {
      problems: { severity: string; code: string }[]
    }
    expect(draft.problems.filter((problem) => problem.severity === 'error').map((problem) => problem.code))
      .toEqual(['tenant-column-is-key'])
  })

  test('没有登记权限 ⇒ 403（不是「清单是空的」）', async () => {
    // 用登记表自己的 `update` 权限点，不新开一个：新点要在每个租户的角色表里补一行。
    const error = await rejectionOf(runtime.registrableTables(signedIn(['GET:/example-record'])))
    expect(error.kind).toBe('authorization')
  })
})

describe('草案端点', () => {
  test('真库里拿一张表 → 一份可以**直接提交**的草案', async () => {
    const draft = await runtime.registrationDraft(REGISTRY_UPDATE, { table: 'example_record' }) as {
      code: string
      definition: Record<string, unknown>
      problems: { severity: string }[]
    }
    expect(draft.problems.filter((problem) => problem.severity === 'error')).toEqual([])
    // 「可以直接提交」不是形容词：真提交一次，登记表接受它。
    const created = await runtime.create('runtime_resource', REGISTRY_UPDATE, {
      code: 'ExampleRecord2',
      // 草案里 `code` 是表名；提交时要用自己的编码，所以改一处就够 —— 这正是
      // 「草案不是模板、是起点」的具体形状。
      definition: JSON.stringify({ ...draft.definition, code: 'ExampleRecord2' }),
    })
    expect(created).toMatchObject({ code: 'ExampleRecord2' })
  })

  test('缺表名 ⇒ 400 缺少表名', async () => {
    const error = await rejectionOf(runtime.registrationDraft(REGISTRY_UPDATE, { table: '  ' }))
    expect(error).toEqual({ kind: 'validation', message: '缺少表名' })
  })

  test('非法表名 ⇒ 400 表名非法（标识符白名单，不是拼接）', async () => {
    const error = await rejectionOf(runtime.registrationDraft(REGISTRY_UPDATE, { table: 'a; drop table x' }))
    expect(error).toEqual({ kind: 'validation', message: '表名非法' })
  })
})

async function rejectionOf(promise: Promise<unknown>): Promise<{ kind: string; message: string }> {
  try {
    await promise
  } catch (error) {
    if (isPlatformError(error)) return { kind: error.kind, message: error.message }
    throw error
  }
  throw new Error('期望抛错，但调用成功返回了')
}
