import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/grm-db/backend'
import { query, type DatabaseHandle } from './support/grm.ts'
import { isPlatformError } from '@zjarlin/platform-http/shared'
import {
  RoleReadService,
  type RoleMenuView,
  type RolePage,
  type RolePageQuery,
  type RoleView,
} from '../backend/index.ts'
import {
  insertRoleMenu,
  insertRoleMenuMapping,
  openRoleSqlite,
  roleMenuOf,
  ROLE_1_MENUS,
  seedRoleDatabase,
} from './support/role.ts'

/**
 * `/system/role` 读侧的**真 sql.js 库**测试。
 *
 * 为什么不记录 SQL：这一层的价值全在**形状**上 —— `menus` 里 16 个键的键序、
 * `null` 即缺键与空串保留的差别、`dataScopeDeptIds` 的「有值才出现」、
 * `menuIds` 恒在（空也是 `[]`）、`menus` 数组是堆顺序而不是授权顺序。
 * 记录式假库只会把 SQL 文本抄一遍再断言它等于自己，上面五条一条都拦不住。
 *
 * 夹具直接照抄 182 真库（`support/role.ts`），所以用例里的数字（`11`、
 * `4 行`、`?name=管理` 回 `1,3`）与 JVM 探针同一个口径。
 *
 * 分工：`route.test.ts` 证明「协议怎么翻成语义」，这一份证明「库里的行怎么变成
 * 响应体」。两份都跑真库，但不重复 —— 那份看不到 `menus` 的键序与堆顺序。
 */

const opened: DatabaseHandle[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

async function harness(): Promise<{ readonly db: Db; readonly read: RoleReadService }> {
  const handle = await openRoleSqlite()
  opened.push(handle)
  const db = handle.db
  await seedRoleDatabase(db)
  return { db, read: new RoleReadService(db) }
}

/** 把视图当成「任意键的字典」看：本组用例断言的正是键**存不存在**。 */
function asRecord(view: object | undefined): Record<string, unknown> {
  return view as unknown as Record<string, unknown>
}

/** 只比 `kind` 与文案的校验类错误断言；入参是**已经调用**的 Promise。 */
async function expectValidationError(pending: Promise<unknown>, message: string): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as Error).message).toBe(message)
}

/**
 * `page` 的参数默认值：`toRolePageQuery()` 的 `null` 与 `1 / 10`。
 *
 * 必须显式标注类型：写成 `as const` 会把每个属性推成字面量 `null`，
 * 于是下面 `{ ...EMPTY_PAGE_QUERY, name: '管理' }` 直接编译不过（TS2322）。
 */
const EMPTY_PAGE_QUERY: RolePageQuery = {
  name: null,
  code: null,
  status: null,
  createTimeStart: null,
  createTimeEnd: null,
}

/**
 * 同一条「无 `ORDER BY` 的 `IN` 查询」在这个连接上返回的 id 序列。
 *
 * 用它当期望值而不是写死数组：实现与测试都应当服从**存储的物理顺序**，
 * 而不是服从某一份「看起来对」的清单。PG 给堆顺序、SQLite 给 rowid 顺序
 * （`id INTEGER PRIMARY KEY` 是 rowid 别名），两者不同但各自稳定。
 */
async function menuQueryOrder(db: Db): Promise<string[]> {
  const result = await db.query<{ id: unknown }>(
    `SELECT CAST(id AS TEXT) AS id FROM system_menu
     WHERE id IN (SELECT menu_id FROM role_menu_mapping WHERE role_id = 1)`,
  )
  return result.rows.map((row) => String(row.id))
}

describe('list 一族（六个 SIMPLE_LIST 别名共用）', () => {
  test('键序与 JVM 逐字节一致；menus 的 14 个键与内层顺序也对齐', async () => {
    const { db, read } = await harness()
    const rows = await read.findSimpleList()
    expect(rows).toHaveLength(4)
    // 没有 ORDER BY（`simpleList` 的查询里只有 `where`）。sql.js 按 rowid 升序给，
    // 4 行种子也按 id 升序插入 —— 所以这里恰好是 id 升序。
    // 断言它只是为了让用例可读，**不要**据此给实现加排序。
    expect(rows.map((row) => row.id)).toEqual(['1', '2', '3', '155'])

    // `155` 是唯一带 `dataScopeDeptIds` 的行，也是 `remark` 空串的那一行 ——
    // 一行同时覆盖「数组列有值才出现」与「空串保留」两条判据。
    const dp = rows.find((row) => row.id === '155') as RoleView
    expect(Object.keys(dp)).toEqual([
      'id', 'createTime', 'updateTime', 'code', 'dataScope', 'name', 'remark',
      'dataScopeDeptIds',
      'sort', 'status', 'tenantId', 'type', 'menus', 'menuIds', 'status_dictText',
    ])
    // `remark` 是空串而不是 null：键在、值空。
    expect(dp.remark).toBe('')
    // `Set<Long>` → 十进制**字符串**数组：前端拿它跟 `el-tree` 的 `node-key` 比。
    expect(dp.dataScopeDeptIds).toEqual(['112', '100', '102', '103', '104', '105', '107', '108'])
    expect(dp.status_dictText).toBe('开启')

    // 其余三行 `data_scope_dept_ids` 是 NULL → 整个键不出现。
    for (const id of ['1', '2', '3']) {
      const row = rows.find((candidate) => candidate.id === id) as RoleView
      expect('dataScopeDeptIds' in row).toBe(false)
    }

    // `menus` / `menuIds` **恒在**：`3` 一行授权都没有，仍是两个空数组。
    const empty = rows.find((row) => row.id === '3') as RoleView
    expect(empty.menus).toEqual([])
    expect(empty.menuIds).toEqual([])

    // role 1 的 11 条菜单。**顺序不写死**：实现承诺的是「与无 `ORDER BY` 的
    // `SELECT … WHERE id IN (…)` 同一顺序」，而那个顺序是存储的物理事实 ——
    // PG 上按堆、SQLite 上按 rowid，两种方言给出两个不同但各自稳定的序列。
    // 写死其中任何一个都会让这份用例在另一种方言上假红，而真正要守住的判据是
    // 「**不要**给菜单查询加排序」（见 `role-read.ts` 文件头「坑 3」）。
    const admin = rows.find((row) => row.id === '1') as RoleView
    expect(admin.menus.map((menu) => menu.id)).toEqual(await menuQueryOrder(db))
  })

  test('菜单条目的键序：null 缺键、空串保留', async () => {
    const { read } = await harness()
    const rows = await read.findSimpleList()
    const admin = rows.find((row) => row.id === '1') as RoleView

    // `9000000000021`：`component` 有值、`componentName` 是空串 → 两个键都在，
    // 后者值为空。这一行证明「空串不当 null 处理」—— 若按 `null` 统一过滤，
    // `componentName` 会整个消失，而前端读 `componentName === ''` 的分支永远走不到。
    const workbench = admin.menus.find((menu) => menu.id === '9000000000021') as RoleMenuView
    expect(Object.keys(workbench)).toEqual([
      'id', 'createTime', 'updateTime', 'alwaysShow', 'component', 'componentName', 'icon',
      'keepAlive', 'name', 'path', 'permission', 'sort', 'type', 'visible',
    ])
    expect(workbench.component).toBe('scada/graphics/index')
    expect(workbench.componentName).toBe('')
    // 同一角色里的 `9000000000020` 反过来：`component` 与 `componentName` 都是空串、
    // `type=1`（目录）。两条合起来才说明「空串一律保留」不是碰巧。
    const directory = admin.menus.find((menu) => menu.id === '9000000000020') as RoleMenuView
    expect(directory.component).toBe('')
    expect(directory.componentName).toBe('')
    expect(directory.type).toBe(1)
    // 菜单**没有** `status`：迁移 `20261124.120000` 把 `system_menu.status` 删了，
    // 启用与否只剩 `visible` 一个字段（`visible=false` 是详情页，不是「停用」）。
    expect('status' in workbench).toBe(false)
    expect('status_dictText' in workbench).toBe(false)

    // `6201`：`component` / `componentName` 是 NULL → 两个键都缺失，
    // 而 `path` 是空串（键在）—— 同一行里三种取值同时出现，最容易暴露
    // 「整行按 null 统一过滤」的写法。
    const query = admin.menus.find((menu) => menu.id === '6201') as RoleMenuView
    expect(Object.keys(query)).toEqual([
      'id', 'createTime', 'updateTime', 'alwaysShow', 'icon', 'keepAlive', 'name',
      'path', 'permission', 'sort', 'type', 'visible',
    ])
    expect('component' in query).toBe(false)
    expect('componentName' in query).toBe(false)
    expect(query.path).toBe('')
    expect(query.permission).toBe('GET:/infra/metadata/**')

    // `menuIds` 是 `menus` 的 id 视图：逐项相同、顺序相同。
    expect(admin.menuIds).toEqual(admin.menus.map((menu) => menu.id))
  })

  test('字典里查不到的状态：整个 status_dictText 键缺失（不是空串）', async () => {
    const { db, read } = await harness()
    // 真库 `system_role` 现在就有一行 `status = 9`（`2126422859136585728`），
    // JVM 的 `/system/role/page` 对它**整个键不出现**（实测两次：role 与 dept 同一口径，
    // 依据是 Kotlin 侧那个可空属性的 `set(null)` + Jackson `NON_NULL`）。
    // 夹具里 155 是 `status=1`，所以这里插一行 `status=9` 来覆盖缺席那一支。
    await query(
      db,
      `INSERT INTO system_role (create_time, id, code, sort, name, tenant_id, status, type)
       VALUES ('2026-11-22 10:00:00', 424242, 'probe_status9', 7, '未译状态', 1, 9, 2)`,
    )
    const rows = await read.findSimpleList()
    const probe = rows.find((row) => row.id === '424242') as RoleView
    expect(probe.status).toBe(9)
    expect('status_dictText' in probe).toBe(false)
    // 同一批里 `155`（`status=1`）仍然带着文案 —— 缺席是**逐行**判的，不是整批关掉。
    expect((rows.find((row) => row.id === '155') as RoleView).status_dictText).toBe('开启')
  })

  test('字典文案改了，响应跟着变（不是写死 {0: 关闭, 1: 开启}）', async () => {
    const { db, read } = await harness()
    await query(db, "UPDATE system_dict_data SET label = '已启用' WHERE dict_type = 'common_status' AND value = '1'")
    const rows = await read.findSimpleList()
    const dp = rows.find((row) => row.id === '155') as RoleView
    expect(dp.status_dictText).toBe('已启用')
    // 菜单侧**不再**复用这份字典：`system_menu.status` 已随迁移
    // `20261124.120000` 删除，`menus` 数组里没有 `status` / `status_dictText`。
    const admin = rows.find((row) => row.id === '1') as RoleView
    const entry = admin.menus.find((menu) => menu.id === '9000000000020') as RoleMenuView
    expect('status_dictText' in entry).toBe(false)
  })

  test('七个 queryFields：code/dataScope 是 EQ，name 是 LIKE(ANYWHERE)，通配符不转义', async () => {
    const { read } = await harness()
    const ids = async (conditions: Record<string, readonly string[]>): Promise<string[]> =>
      (await read.findSimpleList(conditions)).map((row) => row.id)

    // `code` EQ：`super` 不是完整编码，回 0 行（`page` 上同一个参数是 ilike）。
    expect(await ids({ code: ['super_admin'] })).toEqual(['1'])
    expect(await ids({ code: ['super'] })).toEqual([])
    // `name` LIKE(ANYWHERE)：「管理」命中两行（`超级管理员`、`CRM 管理员`）。
    expect(await ids({ name: ['管理'] })).toEqual(['1', '3'])
    // `%` / `_` **不转义**：`%` 命中全部 4 行、`_` 也命中全部（每个名字都至少一个字符）。
    expect(await ids({ name: ['%'] })).toEqual(['1', '2', '3', '155'])
    expect(await ids({ name: ['_'] })).toEqual(['1', '2', '3', '155'])
    // `type` / `dataScope` / `sort` 都是 EQ。
    expect(await ids({ type: ['2'] })).toEqual(['155'])
    expect(await ids({ dataScope: ['1'] })).toEqual(['1', '3'])
    expect(await ids({ sort: ['1'] })).toEqual(['1'])
    // `remark` 是 EQ：`CRM 专属角色` 精确命中一行。
    expect(await ids({ remark: ['CRM 专属角色'] })).toEqual(['3'])
    // 空串与全空白等于没给（这是 `values()` 的 trim + 丢空段）。
    expect(await ids({ status: [''] })).toEqual(['1', '2', '3', '155'])
    expect(await ids({ status: [' '] })).toEqual(['1', '2', '3', '155'])
    // 逗号切分后只取第一个：`0,1` 按 `0` 过滤 → 0 行（四行都是 status=1）。
    expect(await ids({ status: ['0,1'] })).toEqual([])
    // `name[]` 是第二候选。
    expect(await ids({ 'name[]': ['管理'] })).toEqual(['1', '3'])
  })

  test('错误优先级按 queryFields 顺序：sort 在 status 之前、code 最先', async () => {
    const { read } = await harness()
    // 契约顺序是 `code → dataScope → name → remark → sort → status → type`。
    await expectValidationError(read.findSimpleList({ status: ['abc'], sort: ['abc'] }), '请求参数 sort 格式错误')
    await expectValidationError(read.findSimpleList({ sort: ['abc'], status: ['abc'] }), '请求参数 sort 格式错误')
    await expectValidationError(read.findSimpleList({ code: ['x'], sort: ['abc'] }), '请求参数 sort 格式错误')
    // `dataScope` 在 `sort` 前面。
    await expectValidationError(read.findSimpleList({ sort: ['abc'], dataScope: ['abc'] }), '请求参数 dataScope 格式错误')
    // 小数不是整数（`convertTo` 不认 `1.0`）—— 与请求体那条 Jackson 路径相反。
    await expectValidationError(read.findSimpleList({ sort: ['1.0'] }), '请求参数 sort 格式错误')
    // 前导 `+` 合法（`String.toInt()` 收它）。
    expect((await read.findSimpleList({ sort: ['+1'] })).map((row) => row.id)).toEqual(['1'])
  })

  test('租户过滤：visitTenantId 为 null 看全部，非 null 且不匹配回空', async () => {
    const { read } = await harness()
    expect(await read.findSimpleList({}, null)).toHaveLength(4)
    expect(await read.findSimpleList({}, 2002)).toHaveLength(4)
    // 真库实测 `visit-tenant-id: 2001` 三个端点都回空 —— 数据都在 2002 下。
    expect(await read.findSimpleList({}, 2001)).toEqual([])
  })
})

describe('page（RoleServiceImpl.findPage）', () => {
  test('排序是 sort ASC, id ASC（与部门的 id DESC 相反）', async () => {
    const { read } = await harness()
    const page = await read.findPage(1, 10, EMPTY_PAGE_QUERY)
    // `sort` 有并列（`2` 与 `3` 都是 2）→ 第二键 `id ASC` 决定 `3` 在 `155` 前面。
    // 若照部门写 `id DESC`，这里会是 `155,3,2,1`。
    expect(page.list.map((row) => row.id)).toEqual(['1', '2', '3', '155'])
    expect(page.total).toBe('4')
  })

  test('四分支：pageSize ∈ {-1,0,MAX} 全量且无视 pageNo；pageNo<=0 空页；pageSize<=-2 报错；offset 越界回空但 total 真实', async () => {
    const { read } = await harness()
    // 1) 三个「不限」值都回全量，且 `pageNo` 被完全无视（含 0 与负数）。
    for (const pageSize of [-1, 0, 2147483647]) {
      for (const pageNo of [1, 2, 0, -5]) {
        const page = await read.findPage(pageNo, pageSize, EMPTY_PAGE_QUERY)
        expect(page.list).toHaveLength(4)
        expect(page.total).toBe('4')
      }
    }
    // 2) 其余且 `pageNo <= 0` → 空页，`total` 就是 0（不是全表数）。
    expect(await read.findPage(0, 10, EMPTY_PAGE_QUERY)).toEqual({ list: [], total: '0' })
    // 顺序在这里才看得出来：`pageSize=-2&pageNo=0` 命中第 2 支（不报错）。
    expect(await read.findPage(0, -2, EMPTY_PAGE_QUERY)).toEqual({ list: [], total: '0' })
    // 3) `pageSize <= -2` → 400。文案是**有意偏离**（JVM 回英文 `offset is too big`）。
    await expectValidationError(read.findPage(1, -2, EMPTY_PAGE_QUERY), '分页范围非法')
    await expectValidationError(read.findPage(1, -5, EMPTY_PAGE_QUERY), '分页范围非法')
    await expectValidationError(read.findPage(1, -2147483648, EMPTY_PAGE_QUERY), '分页范围非法')
    // 4) offset 越界 → 空页 + 真实 total。
    expect(await read.findPage(999, 10, EMPTY_PAGE_QUERY)).toEqual({ list: [], total: '4' })
    expect(await read.findPage(2, 2147483646, EMPTY_PAGE_QUERY)).toEqual({ list: [], total: '4' })
    expect(await read.findPage(2147483647, 1, EMPTY_PAGE_QUERY)).toEqual({ list: [], total: '4' })
  })

  test('分页切片：size=3 回 1,2,3；pageNo=2&size=2 回 3,155', async () => {
    const { read } = await harness()
    const first = await read.findPage(1, 3, EMPTY_PAGE_QUERY)
    expect(first.list.map((row) => row.id)).toEqual(['1', '2', '3'])
    expect(first.total).toBe('4')
    const second = await read.findPage(2, 2, EMPTY_PAGE_QUERY)
    expect(second.list.map((row) => row.id)).toEqual(['3', '155'])
    expect(second.total).toBe('4')
  })

  test('只认 name/code(ilike)/status/createTime；queryFields 其余四个被忽略', async () => {
    const { read } = await harness()
    const page = (query: Partial<typeof EMPTY_PAGE_QUERY>): Promise<RolePage> =>
      read.findPage(1, 10, { ...EMPTY_PAGE_QUERY, ...query })

    // `name` 是 ilike 且**先 trim**：`%管理%` 命中两行。
    expect((await page({ name: '管理' })).list.map((row) => row.id)).toEqual(['1', '3'])
    expect((await page({ name: ' 管理 ' })).list.map((row) => row.id)).toEqual(['1', '3'])
    // `code` 在 page 上是 **ilike**，不是 EQ —— 与 `/list` 相反的实测结论。
    expect((await page({ code: 'super' })).list.map((row) => row.id)).toEqual(['1'])
    expect((await page({ code: 'SUPER' })).list.map((row) => row.id)).toEqual(['1'])
    expect((await page({ code: 'SUPER_ADMIN' })).list.map((row) => row.id)).toEqual(['1'])
    // 空串 / 全空白等于没给（`optionalTrim()?.let`）。
    expect((await page({ name: '' })).total).toBe('4')
    expect((await page({ name: ' ' })).total).toBe('4')
    expect((await page({ code: '' })).total).toBe('4')
    // `status` 是 `Int?`：0 无行、9 无行（**不**报错，与菜单的「只能是 0 或 1」不同）。
    expect((await page({ status: 0 })).total).toBe('0')
    expect((await page({ status: 9 })).total).toBe('0')
    expect((await page({ status: 1 })).total).toBe('4')
  })

  test('createTime 是闭区间，两侧各自可选；小数秒参与比较', async () => {
    const { read } = await harness()
    const page = (query: Partial<typeof EMPTY_PAGE_QUERY>): Promise<RolePage> =>
      read.findPage(1, 10, { ...EMPTY_PAGE_QUERY, ...query })

    // 起点 = `1`/`2` 的 create_time，`ge` 把四行都收进来（`1`、`2` 恰好相等）。
    expect((await page({ createTimeStart: '2021-01-05 17:03:48' })).total).toBe('4')
    // 区间收窄到 `2021-01-05` → `2024-02-24 10:51:13`：`3` 的 create_time 恰好等于终点。
    const ranged = await page({
      createTimeStart: '2021-01-05 17:03:48',
      createTimeEnd: '2024-02-24 10:51:13',
    })
    expect(ranged.list.map((row) => row.id)).toEqual(['1', '2', '3'])
    // 带小数秒的起点：`…48.004693` 比 `1`/`2` 的 `…48` 大 → 只剩 `3`、`155`。
    // 这一条专门挡「截掉小数再比」的写法（那样会回 4 行）。
    expect((await page({ createTimeStart: '2021-01-05 17:03:48.004693' })).list.map((row) => row.id))
      .toEqual(['3', '155'])
    // 只给终点：`<= 2022-02-22` 收 `1`、`2`。
    expect((await page({ createTimeEnd: '2022-02-22 05:08:21' })).list.map((row) => row.id))
      .toEqual(['1', '2'])
  })

  test('pageSize=3 不给 pageNo 时按第 1 页', async () => {
    const { read } = await harness()
    const page = await read.findPage(1, 3, EMPTY_PAGE_QUERY)
    expect(page.list.map((row) => row.id)).toEqual(['1', '2', '3'])
    expect(page.total).toBe('4')
  })
})

describe('get', () => {
  test('命中回与 list 相同的行形状；编号是字符串', async () => {
    const { read } = await harness()
    const view = await read.findOne('155')
    expect(view).not.toBeNull()
    const record = asRecord(view ?? undefined)
    expect(record.id).toBe('155')
    expect(record.dataScopeDeptIds).toEqual(['112', '100', '102', '103', '104', '105', '107', '108'])
    // `menus` / `menuIds` 恒在。
    expect(record.menus).toEqual([])
    expect(record.menuIds).toEqual([])
  })

  test('不存在回 null（不是抛 404）；租户不匹配也回 null', async () => {
    const { read } = await harness()
    // 182 实测这几个 id 都是 `data: null`（含 bigint 上界与 19 位雪花）。
    for (const id of ['999999', '0', '-1', '9223372036854775807', '2080523674778288146']) {
      expect(await read.findOne(id)).toBeNull()
    }
    expect(await read.findOne('1', 2002)).not.toBeNull()
    expect(await read.findOne('1', 2001)).toBeNull()
  })
})

describe('POST list-by-condition（buildCondition）', () => {
  test('ORDER BY id DESC；字符串条件一律 ilike 且不 trim', async () => {
    const { read } = await harness()
    // 无条件（空体 / 空对象）也是 id DESC —— 与 `page` 的 sort ASC 相反。
    expect((await read.findListByCondition({})).map((row) => row.id)).toEqual(['155', '3', '2', '1'])
    expect((await read.findListByCondition({ name: '管理' })).map((row) => row.id)).toEqual(['3', '1'])
    // 字符串不 trim：带尾随空格回 0 行（`name` 是 ilike，空格是内容的一部分）。
    expect(await read.findListByCondition({ name: '管理 ' })).toEqual([])
    // 空串等于没提交（`value.isBlank()` → 不参与）。
    expect((await read.findListByCondition({ name: '' })).map((row) => row.id))
      .toEqual(['155', '3', '2', '1'])
    expect((await read.findListByCondition({ code: '' })).map((row) => row.id))
      .toEqual(['155', '3', '2', '1'])
    // `code` 在请求体里也是 ilike（`super` 命中 `super_admin`）。
    expect((await read.findListByCondition({ code: 'super' })).map((row) => row.id)).toEqual(['1'])
    expect((await read.findListByCondition({ code: 'SUPER' })).map((row) => row.id)).toEqual(['1'])
  })

  test('非字符串条件 eq；createTime/updateTime 参与过滤（不看 queryFields）', async () => {
    const { read } = await harness()
    const ids = async (condition: Record<string, unknown>): Promise<string[]> =>
      (await read.findListByCondition(condition)).map((row) => row.id)

    expect(await ids({ id: 1 })).toEqual(['1'])
    expect(await ids({ status: 1 })).toEqual(['155', '3', '2', '1'])
    expect(await ids({ status: 0 })).toEqual([])
    expect(await ids({ dataScope: 1 })).toEqual(['3', '1'])
    expect(await ids({ sort: 1 })).toEqual(['1'])
    expect(await ids({ type: 1 })).toEqual(['3', '2', '1'])
    expect(await ids({ remark: '普通角色' })).toEqual(['2'])
    // `createTime` 精确到秒 → 只命中 `1`/`2`（都是 `…17:03:48`），id DESC。
    expect(await ids({ createTime: '2021-01-05 17:03:48' })).toEqual(['2', '1'])
    expect(await ids({ updateTime: '2022-02-22 05:08:21' })).toEqual(['1'])
  })

  test('Jackson 强转：浮点截断、字符串数字收、`"null"` 等于没提交', async () => {
    const { read } = await harness()
    const ids = async (condition: Record<string, unknown>): Promise<string[]> =>
      (await read.findListByCondition(condition)).map((row) => row.id)

    // `ACCEPT_FLOAT_AS_INT`：1.9 截成 1。
    expect(await ids({ id: 1.9 })).toEqual(['1'])
    expect(await ids({ dataScope: 1.9 })).toEqual(['3', '1'])
    // 字符串元素也收。
    expect(await ids({ id: '1' })).toEqual(['1'])
    expect(await ids({ dataScope: '1' })).toEqual(['3', '1'])
    // 前后空白也被 trim（`text.trim()` 之后仍是合法整数）。
    expect(await ids({ sort: ' 1 ' })).toEqual(['1'])
    // `"null"` 字面量在**标量**上等于没提交。
    for (const condition of [
      { id: 'null' },
      { status: 'null' },
      { sort: 'null' },
      { sort: '' },
      { id: null },
      { code: null },
      { createTime: null },
      { dataScopeDeptIds: null },
      { updater: null },
      { updater: {} },
    ]) {
      expect(await ids(condition)).toEqual(['155', '3', '2', '1'])
    }
    // 未知属性不参与过滤（也不报错）。
    expect(await ids({ unknownX: 1 })).toEqual(['155', '3', '2', '1'])
    // `menuIds` / `menus` / `tenantId` 都不参与过滤，但形状要合法。
    expect(await ids({ menuIds: [1] })).toEqual(['155', '3', '2', '1'])
    expect(await ids({ menus: [] })).toEqual(['155', '3', '2', '1'])
    expect(await ids({ menus: [{}] })).toEqual(['155', '3', '2', '1'])
    expect(await ids({ menus: [null] })).toEqual(['155', '3', '2', '1'])
    // `tenantId` 是标量、参与过滤：2002 命中全部，2001 回 0 行。
    expect(await ids({ tenantId: 2002 })).toEqual(['155', '3', '2', '1'])
    expect(await ids({ tenantId: 2001 })).toEqual([])
    // `tenantId: 2002.9` 截成 2002 → 仍命中（实测就是这么回）。
    expect(await ids({ tenantId: 2002.9 })).toEqual(['155', '3', '2', '1'])
  })

  test('dataScopeDeptIds 是**集合相等**：换序/重复/字符串元素都命中，多一个少一个都不行', async () => {
    const { read } = await harness()
    const ids = async (value: unknown): Promise<string[]> =>
      (await read.findListByCondition({ dataScopeDeptIds: value })).map((row) => row.id)

    const full = [112, 100, 102, 103, 104, 105, 107, 108]
    expect(await ids(full)).toEqual(['155'])
    // 换序 → 同一集合，命中（PG 原生 `jsonb =` 做不到这一点）。
    expect(await ids([100, 112, 102, 103, 104, 105, 107, 108])).toEqual(['155'])
    expect(await ids([...full].reverse())).toEqual(['155'])
    // 重复元素折叠。
    expect(await ids([112, 112, ...full.slice(1)])).toEqual(['155'])
    // 元素是字符串 → 强转。
    expect(await ids(full.map(String))).toEqual(['155'])
    // 浮点 → **截断**（112.9 → 112），不是四舍五入。
    expect(await ids([112.9, ...full.slice(1)])).toEqual(['155'])
    // 多一个 / 少一个 / 子集 / 空集 → 都不命中。
    expect(await ids([...full, 999])).toEqual([])
    expect(await ids(full.slice(0, -1))).toEqual([])
    expect(await ids([100])).toEqual([])
    expect(await ids([])).toEqual([])
    // `-0` 与 `0` 在集合语义里是同一个值（`Long` 没有负零），所以它等价于多一个 `0`。
    // 这一条同时证明「不是用 `@>` + `<@` 互含」——那样会被误判命中。
    expect(await ids([112, -0, ...full.slice(1)])).toEqual([])
  })

  test('形状错误一律 400，文案按字段名走既有口径', async () => {
    const { read } = await harness()
    // 标量给了布尔 → Jackson 起不了 Integer。
    await expectValidationError(read.findListByCondition({ status: true }), '请求参数 status 格式错误')
    await expectValidationError(read.findListByCondition({ dataScope: true }), '请求参数 dataScope 格式错误')
    await expectValidationError(read.findListByCondition({ status: 'abc' }), '请求参数 status 格式错误')
    await expectValidationError(read.findListByCondition({ type: 'abc' }), '请求参数 type 格式错误')
    // `"NULL"` 是非法（大小写敏感的 `"null"` 才算没提交）。
    await expectValidationError(read.findListByCondition({ id: 'NULL' }), '请求参数 id 格式错误')
    await expectValidationError(read.findListByCondition({ status: 'NULL' }), '请求参数 status 格式错误')
    // 关联与集合的形状。
    await expectValidationError(read.findListByCondition({ menus: [1] }), '请求参数 menus 格式错误')
    await expectValidationError(read.findListByCondition({ menus: {} }), '请求参数 menus 格式错误')
    await expectValidationError(read.findListByCondition({ menus: 'x' }), '请求参数 menus 格式错误')
    await expectValidationError(read.findListByCondition({ menuIds: 1 }), '请求参数 menuIds 格式错误')
    await expectValidationError(read.findListByCondition({ menuIds: 'null' }), '请求参数 menuIds 格式错误')
    await expectValidationError(read.findListByCondition({ menuIds: {} }), '请求参数 menuIds 格式错误')
    await expectValidationError(read.findListByCondition({ menuIds: [{}] }), '请求参数 menuIds 格式错误')
    await expectValidationError(read.findListByCondition({ menuIds: ['abc'] }), '请求参数 menuIds 格式错误')
    await expectValidationError(read.findListByCondition({ creator: [] }), '请求参数 creator 格式错误')
    // `Set<Long>` 整体给标量 / 字符串 / 对象 → 400。
    await expectValidationError(
      read.findListByCondition({ dataScopeDeptIds: '[112,100]' }),
      '请求参数 dataScopeDeptIds 格式错误',
    )
    await expectValidationError(
      read.findListByCondition({ dataScopeDeptIds: 1 }),
      '请求参数 dataScopeDeptIds 格式错误',
    )
    await expectValidationError(
      read.findListByCondition({ dataScopeDeptIds: 'null' }),
      '请求参数 dataScopeDeptIds 格式错误',
    )
    await expectValidationError(
      read.findListByCondition({ dataScopeDeptIds: {} }),
      '请求参数 dataScopeDeptIds 格式错误',
    )
    await expectValidationError(
      read.findListByCondition({ dataScopeDeptIds: ['abc'] }),
      '请求参数 dataScopeDeptIds 格式错误',
    )
    // 时间：平台格式带小数是 400（`DateTimeFormatter` 不带小数）。
    await expectValidationError(read.findListByCondition({ createTime: '' }), '请求参数 createTime 格式错误')
    await expectValidationError(read.findListByCondition({ createTime: 12345 }), '请求参数 createTime 格式错误')
    await expectValidationError(read.findListByCondition({ createTime: 'nope' }), '请求参数 createTime 格式错误')
    await expectValidationError(read.findListByCondition({ createTime: '2021-01-05' }), '请求参数 createTime 格式错误')
    await expectValidationError(
      read.findListByCondition({ createTime: '2021-01-05 17:03:48.0' }),
      '请求参数 createTime 格式错误',
    )
    // ISO 带小数是**合法**的（与平台格式带小数相反）。
    expect((await read.findListByCondition({ createTime: '2021-01-05T17:03:48' })).map((row) => row.id))
      .toEqual(['2', '1'])
    // int32 越界。
    await expectValidationError(read.findListByCondition({ sort: 2147483648 }), '请求参数 sort 格式错误')
  })

  test('错误优先级是请求体键序（先出现的先报错）', async () => {
    const { read } = await harness()
    // 两个都非法：`status` 写在前面就报 `status`。
    await expectValidationError(read.findListByCondition({ status: 'abc', sort: 'abc' }), '请求参数 status 格式错误')
    await expectValidationError(read.findListByCondition({ sort: 'abc', status: 'abc' }), '请求参数 sort 格式错误')
  })
})

describe('menus 数组的顺序是**物理堆顺序**', () => {
  test('按 system_menu 的查询顺序过滤，而不是按 role_menu_mapping 的插入顺序', async () => {
    const { db, read } = await harness()
    // 再造两条菜单，并**逆序**插入授权对：如果实现按授权表顺序出数组，
    // 结果会是 `[901, 900]`；Jimmer 是按菜单查询（堆）顺序，所以是 `[900, 901]`。
    await insertRoleMenu(db, roleMenuOf(900, '甲'))
    await insertRoleMenu(db, roleMenuOf(901, '乙'))
    // role 3 原本零授权。
    await insertRoleMenuMapping(db, 3, 901)
    await insertRoleMenuMapping(db, 3, 900)
    const rows = await read.findSimpleList()
    const crm = rows.find((row) => row.id === '3') as RoleView
    expect(crm.menus.map((menu) => menu.id)).toEqual(['900', '901'])
    expect(crm.menuIds).toEqual(['900', '901'])
  })

  test('指向不存在菜单的授权行被忽略（FAKE 外键，库里可以有孤儿行）', async () => {
    const { db, read } = await harness()
    await insertRoleMenuMapping(db, 3, 987654)
    const rows = await read.findSimpleList()
    const crm = rows.find((row) => row.id === '3') as RoleView
    expect(crm.menus).toEqual([])
    expect(crm.menuIds).toEqual([])
  })

  test('多个角色一次取回，互不串台', async () => {
    const { db, read } = await harness()
    // 给 role 2 授权一条只属于它自己的菜单。
    await insertRoleMenu(db, roleMenuOf(700, '仅普通角色'))
    await insertRoleMenuMapping(db, 2, 700)
    const rows = await read.findSimpleList()
    const admin = rows.find((row) => row.id === '1') as RoleView
    const common = rows.find((row) => row.id === '2') as RoleView
    expect(common.menuIds).toEqual(['700'])
    expect(admin.menuIds).not.toContain('700')
    expect(admin.menuIds).toHaveLength(ROLE_1_MENUS.length)
  })
})
