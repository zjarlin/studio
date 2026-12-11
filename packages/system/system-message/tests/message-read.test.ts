import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  MessageReadService,
  type MessageConditions,
  type MessageTabView,
  type NoticeView,
  type UserMessageDetailView,
  type UserMessageEntityView,
  type UserMessagePage,
} from '../backend/index.ts'
import { openMessageSqlite, seedMessageDatabase, type MessageDatabase } from './support/database.ts'

/**
 * `/system/message` **读侧**的真 sql.js 库测试（四个基址的读端点）。
 *
 * 为什么不用「记录 SQL 的假库」：这一层的可观测行为全在**形状**上 ——
 *
 * 1. `/page`（17 键、可空键给 `null`、嵌套 `user.depts[]` 无 dict）
 *    与 `/list`（可空键**整键缺席**、三个 `*_dictText` 都在、嵌套 `user` 带 dict）
 *    是**两套视图**，不是同一份的两个字段开关；
 * 2. `/get` 与 `/get-unread-list` 是第三套（`/page` 的键 + 三个 `*_dictText`）；
 * 3. `readStatus` 读**列**而不从 `readTime` 推（种子 `1002` 就是 `false` + 有 `read_time`）；
 * 4. `notice` 的 `publishStatus` 是 **`STATE_SWITCH` 绑 `publishedTime`**，不是 `publishStatus = ?`；
 * 5. `/tabs` 的「已配置类型」来自 `system_dict_data`，而那一类字典**一行都没有**，
 *    所以超管与非超管都只剩 `all`。
 *
 * 记录式假库只能把 SQL 文本抄一遍再断言它等于自己，上面五条一条都拦不住。
 *
 * 分工：宿主 `backend-ts/tests/contracts/message.test.ts` 证明**协议**
 * （信封、401/404/405 次序、`?ids=a,b` 是 400、`/page` 的九参数报错序），
 * 这一份证明「库里的行怎么变成响应体」。
 */

const opened: MessageDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

async function harness(): Promise<{ readonly db: Db; readonly read: MessageReadService }> {
  const database = await openMessageSqlite()
  opened.push(database)
  const { db } = database
  await seedMessageDatabase(db)
  return { db, read: new MessageReadService(db) }
}

/** 把视图当成「任意键的字典」看：本组用例断言的正是键**存不存在**与**什么序**。 */
function asRecord(view: object | null | undefined): Record<string, unknown> {
  return view as unknown as Record<string, unknown>
}

/** 只比文案的校验类错误断言；入参是**已经调用**的 Promise。 */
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

/** `/page` 的九参数查询（面向前端的默认形状）。 */
function pageQuery(overrides: Partial<Parameters<MessageReadService['page']>[0]> = {}) {
  return {
    userId: '1',
    tenantId: '2002',
    types: null,
    keyword: null,
    readStatus: null,
    createTimeStart: null,
    createTimeEnd: null,
    pageNo: 1,
    pageSize: 10,
    ...overrides,
  }
}

/** 一页里各行的 `id`（比排序用）。 */
function idsOf(page: UserMessagePage): readonly string[] {
  return page.list.map((view) => view.id)
}

// ── /system/user-message：三套视图 ─────────────────────────────────────────

describe('/system/user-message 的 `/page`：17 键、`null` 保留、无任何 dict', () => {
  test('行键序逐字：无 dict、`null` 即 `null`（不是缺键）', async () => {
    const { read } = await harness()
    const page = await read.page(pageQuery())

    // `createTime DESC, id DESC`：19 位编号最大、`1006`（01-06）其次。
    expect(idsOf(page)).toEqual(['2125645925904969728', '1006', '1003', '1002', '1001'])
    // `total` 是**字符串**：19 位计数在 JS 里会丢精度，前端直接渲染它。
    expect(page.total).toBe('5')

    // 五行的键序完全一致：`/page` 的视图是「固定 17 键 + 可空键给 null」，
    // 不像 `/list` 那样按行变。这一条是它与通用 CRUD 视图最大的分野。
    for (const row of page.list) {
      expect(Object.keys(asRecord(row))).toEqual([
        'id', 'createTime', 'updateTime', 'updater', 'creator', 'tenantId', 'user',
        'type', 'sourceId', 'urgentStatus', 'title', 'content', 'params', 'readTime',
        'publisherDeptNames', 'recipientDeptNames', 'readStatus',
      ])
    }
  })

  test('嵌套 `user` 是 12 键无 dict（与 `/list`、`/get` 的 14 键带 dict 不同）', async () => {
    const { read } = await harness()
    const [row] = (await read.page(pageQuery())).list

    expect(Object.keys(asRecord(row?.user ?? {}))).toEqual([
      'id', 'createTime', 'updateTime', 'email', 'mobile', 'nickname', 'sex', 'status',
      'tenantId', 'userType', 'username', 'depts', 'deptIds', 'currentAreaId',
    ])
    // `depts[]` 也**没有** `status_dictText`：整棵树不翻译。
    expect(Object.keys(asRecord(row?.user?.depts[0]))).toEqual([
      'id', 'createTime', 'updateTime', 'email', 'leafFlag', 'name', 'phone', 'sort',
      'status', 'tenantId',
    ])
  })

  test('`updater` / `creator` 各读**自己的列**（`NULL` 仍是 `null`，不是空串）', async () => {
    const { db, read } = await harness()
    // 真库 `995000000000000002` 是 `updater = 1` 而 `creator IS NULL`：
    // 把 `updater` 也填成 `creator` 会让那一行的 `updater` 变成 `null`（少一个 `1`）。
    // 造三条覆盖「两空 / 只 updater / 只 creator」。
    await db.connection().query(
      `INSERT INTO system_user_message
        (id, content, title, create_time, tenant_id, user_id, type, read_status, updater, creator)
       VALUES
        ('7001', 'c', 'BOTHNULL', '2026-06-01 10:00:00', '2002', 1, 'notice', 0, NULL, NULL),
        ('7002', 'c', 'UPONLY',   '2026-06-02 10:00:00', '2002', 1, 'notice', 0, 1,    NULL),
        ('7003', 'c', 'CRONLY',   '2026-06-03 10:00:00', '2002', 1, 'notice', 0, NULL, 1)`,
    )
    const byId = new Map((await read.page(pageQuery({ pageSize: 50 }))).list.map((row) => [row.id, row]))

    expect([byId.get('7001')?.updater, byId.get('7001')?.creator]).toEqual([null, null])
    expect([byId.get('7002')?.updater, byId.get('7002')?.creator]).toEqual(['1', null])
    expect([byId.get('7003')?.updater, byId.get('7003')?.creator]).toEqual([null, '1'])

    // `publisherDeptNames` 按 **`creator`** 展开（Jimmer 的 `publisher` 关联走创建人），
    // 所以 `7002`（只有 `updater`）是空数组、`7003`（只有 `creator`）有两个部门。
    expect(byId.get('7002')?.publisherDeptNames).toEqual([])
    expect(byId.get('7003')?.publisherDeptNames).toEqual(['水处理厂', '研发部门'])

    // 种子 `1006` 两个都是 `'1'`。
    expect([byId.get('1006')?.updater, byId.get('1006')?.creator]).toEqual(['1', '1'])
  })

  test('`publisherDeptNames` / `recipientDeptNames` 按 `creator` / `userId` 展开部门名', async () => {
    const { read } = await harness()
    const byId = new Map((await read.page(pageQuery())).list.map((row) => [row.id, row]))

    // `1006` 的 `creator = 1` ⇒ 发布部门 = admin 的两个部门（按 `deptIds` 序）。
    expect(byId.get('1006')?.publisherDeptNames).toEqual(['水处理厂', '研发部门'])
    // `1001` 没有 `creator` ⇒ 空数组（不是缺键）。
    expect(byId.get('1001')?.publisherDeptNames).toEqual([])
    // 接收部门恒有：`userId = 1`。
    expect(byId.get('1001')?.recipientDeptNames).toEqual(['水处理厂', '研发部门'])
  })
})

describe('/system/user-message 的六个 SIMPLE_LIST 别名：整键缺席 + dict', () => {
  test('可空键整键缺席（不是 `null`），键序按契约声明序', async () => {
    const { read } = await harness()
    const rows = await read.findSimpleList({}, '2002')
    const byId = new Map(rows.map((view) => [view.id, view]))

    // `1001`：没有 `readTime` / `sourceId` / `urgentStatus` / `params` 四个键。
    expect(Object.keys(asRecord(byId.get('1001')))).toEqual([
      'id', 'createTime', 'updateTime', 'content', 'readStatus', 'tenantId', 'title',
      'type', 'user', 'userId', 'readStatus_dictText', 'type_dictText',
    ])
    // `1003` 是最全的一行（15 键）：`urgentStatus` + `params` + `urgentStatus_dictText`。
    expect(Object.keys(asRecord(byId.get('1003')))).toEqual([
      'id', 'createTime', 'updateTime', 'content', 'readStatus', 'tenantId', 'title',
      'type', 'urgentStatus', 'params', 'user', 'userId', 'readStatus_dictText',
      'type_dictText', 'urgentStatus_dictText',
    ])
    // `1006` 只多一个 `sourceId`（在 `type` 之后、`tenantId` 之前）。
    expect(Object.keys(asRecord(byId.get('1006')))).toEqual([
      'id', 'createTime', 'updateTime', 'content', 'readStatus', 'sourceId', 'tenantId',
      'title', 'type', 'user', 'userId', 'readStatus_dictText', 'type_dictText',
    ])
  })

  test('`userId` 恒出现（`@IdView`），`updater` / `creator` **从不**出现', async () => {
    const { read } = await harness()
    for (const row of await read.findSimpleList({}, '2002')) {
      const record = asRecord(row)
      expect(Object.hasOwn(record, 'userId')).toBe(true)
      // 通用 CRUD 的投影**不含**两个审计关联（它们不在契约属性里）。
      expect(Object.hasOwn(record, 'updater')).toBe(false)
      expect(Object.hasOwn(record, 'creator')).toBe(false)
    }
  })

  test('嵌套 `user` 是 14 键**带** dict（与 `/page` 的 12 键不同）', async () => {
    const { read } = await harness()
    const [row] = await read.findSimpleList({}, '2002')

    expect(Object.keys(asRecord(row?.user))).toEqual([
      'id', 'createTime', 'updateTime', 'email', 'mobile', 'nickname', 'sex', 'status',
      'tenantId', 'userType', 'username', 'depts', 'deptIds', 'currentAreaId',
      'sex_dictText', 'status_dictText',
    ])
    expect(Object.keys(asRecord(row?.user?.depts[0]))).toContain('status_dictText')
    expect(row?.user?.sex_dictText).toBe('男')
  })

  test('`simple-list` 能读到**别的用户**的行（通用 CRUD 只叠 `tenantId`，不按用户筛）', async () => {
    const { read } = await harness()
    const rows = await read.findSimpleList({}, '2002')
    // `1004` 的 `user_id = 2` —— 手写 `/page` `/get` 读不到它，六个别名能。
    expect(rows.map((view) => view.id)).toEqual([
      '1001', '1002', '1003', '1004', '1006', '2125645925904969728',
    ])
    expect(rows.find((view) => view.id === '1004')?.userId).toBe('2')
    // 别的租户的行 `1005` 不在。
    expect(rows.map((view) => view.id)).not.toContain('1005')
  })
})

describe('/system/user-message 的 `/get` 与 `/get-unread-list`：`/page` 的键 + 三个 dict', () => {
  test('`/get` 的行键序：17 键 + type → urgentStatus → readStatus 三个 dict', async () => {
    const { read } = await harness()
    const view = await read.findMessage('1002', '1', '2002', null)

    expect(Object.keys(asRecord(view))).toEqual([
      'id', 'createTime', 'updateTime', 'updater', 'creator', 'tenantId', 'user', 'type',
      'sourceId', 'urgentStatus', 'title', 'content', 'params', 'readTime',
      'publisherDeptNames', 'recipientDeptNames', 'readStatus',
      'type_dictText', 'readStatus_dictText',
    ])
    // `1002` 没有 `urgentStatus` ⇒ 那一个 dict **整键缺席**（其余两个都在）。
    expect(Object.hasOwn(asRecord(view), 'urgentStatus_dictText')).toBe(false)
    expect(view?.type_dictText).toBe('通知')
    expect(view?.readStatus_dictText).toBe('未读')
  })

  test('`updater` / `creator` 在 `/get` 上同 `/page`：各读自己的列、空值是 `null`', async () => {
    const { db, read } = await harness()
    // 与 `/page` **同一条判据**（`optionalAuditIdOf`），与 `/list` 的「整键缺席」
    // 不同 —— 这三处不能统一：`/list` 是通用 CRUD 的契约投影，本来就不含审计关联。
    await db.connection().query(
      `INSERT INTO system_user_message
        (id, content, title, create_time, tenant_id, user_id, type, read_status, updater, creator)
       VALUES ('7004', 'c', 'UPONLY2', '2026-06-04 10:00:00', '2002', 1, 'notice', 0, 1, NULL)`,
    )
    const up = await read.findMessage('7004', '1', '2002', null)
    expect([up?.updater, up?.creator]).toEqual(['1', null])
    expect(up?.publisherDeptNames).toEqual([])

    // 种子 `1002` 两个都是 `NULL`。
    const both = await read.findMessage('1002', '1', '2002', null)
    expect([both?.updater, both?.creator]).toEqual([null, null])
    // `1006` 两个都是 `'1'`。
    expect((await read.findMessage('1006', '1', '2002', null))?.creator).toBe('1')
  })

  test('`/get` 按 `source_id = id OR id = id` 命中：查 `2001`（公告编号）返回 `1006`', async () => {
    const { read } = await harness()
    const view = await read.findMessage('2001', '1', '2002', null)
    // 只写 `id = ?` 会让「点公告跳消息」这条路 404。
    expect(view?.id).toBe('1006')
    expect(view?.sourceId).toBe('2001')
    expect(view?.type).toBe('announcement')
    expect(view?.type_dictText).toBe('公告')
  })

  test('越权边界：别的用户 / 别的租户读不到（回 `null`，不是 404）', async () => {
    const { read } = await harness()
    expect(await read.findMessage('1004', '1', '2002', null)).toBeNull() // 别的用户
    expect(await read.findMessage('1005', '1', '2002', null)).toBeNull() // 别的租户
    // 同一个 id 换对主体就通：证明 null 是**条件**的结果，不是行不存在。
    expect((await read.findMessage('1005', '1', '9999', null))?.id).toBe('1005')
    expect((await read.findMessage('1004', '2', '2002', null))?.id).toBe('1004')
  })

  test('`types` 过滤与 `?type=` 同源：`/get?type=notice` 读不到 `repair` 的行', async () => {
    const { read } = await harness()
    expect(await read.findMessage('1003', '1', '2002', ['notice'])).toBeNull()
    expect((await read.findMessage('1003', '1', '2002', ['repair']))?.id).toBe('1003')
    // `null` 表示「全部类型」（`?type=` 缺省时 Controller 折成 `null`）。
    expect((await read.findMessage('1003', '1', '2002', null))?.id).toBe('1003')
  })

  test('`get-unread-list` 与 `/page` 同一批行、不同视图（按 `createTime DESC, id DESC`）', async () => {
    const { read } = await harness()
    const unread = await read.findUnreadList('1', '2002', null)

    expect(unread.map((view) => view.id)).toEqual([
      '2125645925904969728', '1006', '1003', '1001',
    ])
    // 行是 `/get` 那一套（带 dict），不是 `/page` 那一套。
    expect(Object.keys(asRecord(unread[0]))).toContain('type_dictText')
    expect(Object.keys(asRecord(unread[0]))).not.toContain('user_dictText')
    // `1003` 多一个 `urgentStatus_dictText`（在 `type_dictText` 之后、`readStatus_dictText` 之前）。
    const repair = unread.find((view) => view.id === '1003')
    expect(Object.keys(asRecord(repair)).slice(-3)).toEqual([
      'type_dictText', 'urgentStatus_dictText', 'readStatus_dictText',
    ])
  })

  test('`get-unread-list?size=` 直接当 `pageSize`（缺省 10）', async () => {
    const { read } = await harness()
    expect((await read.findUnreadList('1', '2002', 2)).map((view) => view.id))
      .toEqual(['2125645925904969728', '1006'])
    // 缺省：4 行全出（种子只有 4 条未读，所以「10」与「全量」在这里同形）。
    expect(await read.findUnreadList('1', '2002', null)).toHaveLength(4)
  })
})

// ── `readStatus`：读列、不推时间；`/page` 与 `/list` 不同源 ──────────────────

describe('`readStatus` 的三条判据', () => {
  test('输出形状读 `read_status` **列**：`1002` 是 `false` 且有 `read_time`', async () => {
    const { read } = await harness()
    // 真库 10 行全是这个组合（列在 2026-12-06 由迁移补回、历史行回填成 false）。
    // 从 `readTime` 推会把这一行报成已读 —— 那是本包最容易写错的一处。
    const page = (await read.page(pageQuery())).list.find((view) => view.id === '1002')
    expect(page?.readStatus).toBe(false)
    expect(page?.readTime).toBe('2026-01-02 10:00:00')
    // 三套视图必须一致。
    expect((await read.findMessage('1002', '1', '2002', null))?.readStatus).toBe(false)
    expect((await read.findSimpleList({}, '2002')).find((view) => view.id === '1002')?.readStatus).toBe(false)
  })

  test('`/page` 的筛选用 `read_time IS (NOT) NULL`，不是 `read_status`', async () => {
    const { read } = await harness()
    // `true` ⇒ `read_time IS NOT NULL` ⇒ 只有 `1002`（`1006` 有 `read_time`？没有）。
    expect(idsOf(await read.page(pageQuery({ readStatus: true })))).toEqual(['1002'])
    // `false` ⇒ `read_time IS NULL` ⇒ 其余四行。
    expect(idsOf(await read.page(pageQuery({ readStatus: false })))).toEqual([
      '2125645925904969728', '1006', '1003', '1001',
    ])
    // 两者加起来正好是全量 → 判据是互补的、没有漏行。
    expect((await read.page(pageQuery({ readStatus: true }))).total).toBe('1')
    expect((await read.page(pageQuery({ readStatus: false }))).total).toBe('4')
  })

  test('`/list` 的 `readStatus` 走严格布尔：`TRUE` / `abc` 是 400，`true` 才生效', async () => {
    const { read } = await harness()
    // 与 `/page`（`raw.toLowerCase() === 'true'`、永不 400）**不是**同一条判据。
    await expectValidationError(read.findSimpleList({ readStatus: ['TRUE'] }, '2002'), '请求参数 readStatus 格式错误')
    await expectValidationError(read.findSimpleList({ readStatus: ['abc'] }, '2002'), '请求参数 readStatus 格式错误')
    // 合法值按 `read_status = ?` 过滤 —— 注意这是**列**判据，与 `/page` 的时间判据
    // 在 `1002` 上给出相反结果：`read_status = false` 命中它，`read_time IS NULL` 不命中。
    const falseRows = await read.findSimpleList({ readStatus: ['false'] }, '2002')
    expect(falseRows.map((view) => view.id)).toContain('1002')
    expect(await read.findSimpleList({ readStatus: ['true'] }, '2002')).toEqual([])
  })

  test('未读数按 `read_time IS NULL`：`1002` 不算未读', async () => {
    const { read } = await harness()
    expect(await read.countUnread('1', '2002', null)).toBe(4)
    // 按类型收窄。
    expect(await read.countUnread('1', '2002', ['notice'])).toBe(2) // `1001` + 19 位那条
    expect(await read.countUnread('1', '2002', ['repair'])).toBe(1)
  })
})

// ── 六个别名的条件、`list-by-condition`、分页四支 ───────────────────────────

describe('六个 SIMPLE_LIST 别名的条件', () => {
  test('空条件 / 空串 / 未知键都等价于没给', async () => {
    const { read } = await harness()
    const expected = ['1001', '1002', '1003', '1004', '1006', '2125645925904969728']
    const empty: readonly MessageConditions[] = [{}, { type: [''] }, { zzz: ['1'] }, { type: ['', ''] }]
    for (const conditions of empty) {
      expect((await read.findSimpleList(conditions, '2002')).map((view) => view.id)).toEqual(expected)
    }
  })

  test('`title` 是 LIKE ANYWHERE、`type` / `readTime` 是相等', async () => {
    const { read } = await harness()
    expect((await read.findSimpleList({ title: ['A'] }, '2002')).map((view) => view.id)).toEqual(['1001'])
    expect((await read.findSimpleList({ type: ['repair'] }, '2002')).map((view) => view.id)).toEqual(['1003'])
    expect((await read.findSimpleList({ readTime: ['2026-01-02 10:00:00'] }, '2002')).map((view) => view.id)).toEqual(['1002'])
  })

  test('`sourceId` 是 long：非数字 400', async () => {
    const { read } = await harness()
    await expectValidationError(read.findSimpleList({ sourceId: ['abc'] }, '2002'), '请求参数 sourceId 格式错误')
    expect((await read.findSimpleList({ sourceId: ['2001'] }, '2002')).map((view) => view.id)).toEqual(['1006'])
  })

  test('**没有 ORDER BY**：物理序 = 插入序（与 `/page` 的 `createTime DESC` 相反）', async () => {
    const { read } = await harness()
    // 加 `ORDER BY` 会让「与 JVM 逐字节相同」在别的库上立刻不成立。
    expect((await read.findSimpleList({}, '2002')).map((view) => view.id))
      .toEqual(['1001', '1002', '1003', '1004', '1006', '2125645925904969728'])
  })
})

describe('`POST list-by-condition`（站内信）：`params` 在内存里整表比', () => {
  test('无条件是全量、按 `id DESC`', async () => {
    const { read } = await harness()
    expect((await read.findListByCondition({}, '2002')).map((view) => view.id)).toEqual([
      '2125645925904969728', '1006', '1004', '1003', '1002', '1001',
    ])
    // 形状是 `/list` 那一套（整键缺席 + dict），不是 `/page`。
    const [first] = await read.findListByCondition({}, '2002')
    expect(Object.keys(asRecord(first))).toContain('type_dictText')
    expect(Object.hasOwn(asRecord(first), 'publisherDeptNames')).toBe(false)
  })

  test('`params` 是对象整表相等（值按 String 强转、大小写敏感）', async () => {
    const { read } = await harness()
    expect((await read.findListByCondition({ params: { orderNo: 'R-1' } }, '2002')).map((view) => view.id))
      .toEqual(['1003'])
    // 大小写敏感：`r-1` 不命中。
    expect(await read.findListByCondition({ params: { orderNo: 'r-1' } }, '2002')).toEqual([])
    // `null` 等于「不带条件」（与 `{params: undefined}` 同处置）。
    expect((await read.findListByCondition({ params: null }, '2002'))).toHaveLength(6)
  })

  test('`params` 给非对象是 400；`user` 给标量也是 400', async () => {
    const { read } = await harness()
    await expectValidationError(read.findListByCondition({ params: 'x' }, '2002'), '请求参数 params 格式错误')
    await expectValidationError(read.findListByCondition({ user: 1 }, '2002'), '请求参数 user 格式错误')
  })

  test('`userId` 是 `ignored: long`：给了也不影响结果，但形状错仍 400', async () => {
    const { read } = await harness()
    // 实测：`{"userId":1}` 与不带条件结果完全相同（`@IdView`，`supportsEntityCondition()` 跳过）。
    expect((await read.findListByCondition({ userId: 1 }, '2002')).map((view) => view.id)).toEqual([
      '2125645925904969728', '1006', '1004', '1003', '1002', '1001',
    ])
  })

  test('文本标量是 `contains`（`title` / `content` 都不 trim）', async () => {
    const { read } = await harness()
    expect((await read.findListByCondition({ title: 'A' }, '2002')).map((view) => view.id)).toEqual(['1001'])
    expect((await read.findListByCondition({ content: 'pump' }, '2002')).map((view) => view.id)).toEqual(['1003'])
  })
})

describe('`/page` 的分页四支', () => {
  test('`pageSize ∈ {-1, 0, 2147483647}` 三个「不限」都给全量 + 真实 total', async () => {
    const { read } = await harness()
    for (const pageSize of [-1, 0, 2147483647]) {
      const page = await read.page(pageQuery({ pageSize }))
      expect(page.total).toBe('5')
      expect(page.list).toHaveLength(5)
    }
  })

  test('`pageNo < 1` 给空页 **且 `total` 为 `0`**（不是真实总数）', async () => {
    const { read } = await harness()
    const page = await read.page(pageQuery({ pageNo: 0 }))
    expect(page.list).toEqual([])
    // 这一条与「越界页」不同：越界页仍给真实 `total`（前端拿它算总页数），
    // 而 `pageNo < 1` 是参数非法、JVM 直接返回空页对象。
    expect(page.total).toBe('0')
  })

  test('`pageSize < -1` 是 400 `分页范围非法`（先于越界判断）', async () => {
    const { read } = await harness()
    await expectValidationError(read.page(pageQuery({ pageSize: -2 })), '分页范围非法')
    // `pageNo=0` 排在 `pageSize<-1` **之前**：实测 `pageSize=-2&pageNo=0` 是 200 空页。
    // 这条顺序与 `system-post` 相反，写反了只会在这一格上错。
    const page = await read.page(pageQuery({ pageNo: 0, pageSize: -2 }))
    expect(page).toEqual({ list: [], total: '0' })
  })

  test('越界页给空 `list` + **真实** `total`', async () => {
    const { read } = await harness()
    const page = await read.page(pageQuery({ pageNo: 9, pageSize: 10 }))
    expect(page.list).toEqual([])
    expect(page.total).toBe('5')
  })

  test('第二页按 `createTime DESC, id DESC` 续上', async () => {
    const { read } = await harness()
    const page = await read.page(pageQuery({ pageNo: 2, pageSize: 2 }))
    expect(idsOf(page)).toEqual(['1003', '1002'])
    expect(page.total).toBe('5')
  })
})

describe('`/page` 的其余条件', () => {
  test('`keyword` 是 `type OR title OR content` 三列同一份关键词', async () => {
    const { read } = await harness()
    // `beta` 只在 `1002` 的 `content` 里。
    expect(idsOf(await read.page(pageQuery({ keyword: 'beta' })))).toEqual(['1002'])
    // `repair` 是 `1003` 的 `type`。
    expect(idsOf(await read.page(pageQuery({ keyword: 'repair' })))).toEqual(['1003'])
    // `F6` 是 `1006` 的 `title`。
    expect(idsOf(await read.page(pageQuery({ keyword: 'F6' })))).toEqual(['1006'])
    // 大小写：`ilike` 忽略大小写。
    expect(idsOf(await read.page(pageQuery({ keyword: 'BETA' })))).toEqual(['1002'])
  })

  test('`types` 与 `createTime` 区间', async () => {
    const { read } = await harness()
    expect(idsOf(await read.page(pageQuery({ types: ['repair'] })))).toEqual(['1003'])
    expect(idsOf(await read.page(pageQuery({ types: ['notice', 'announcement'] })))).toEqual([
      '2125645925904969728', '1006', '1002', '1001',
    ])
    expect(idsOf(await read.page(pageQuery({ createTimeStart: '2026-01-03 00:00:00' })))).toEqual([
      '2125645925904969728', '1006', '1003',
    ])
    expect(idsOf(await read.page(pageQuery({ createTimeEnd: '2026-01-02 23:59:59' })))).toEqual(['1002', '1001'])
  })

  test('`tenantId` 来自调用方（越权边界在 Controller 层，Service 只照用）', async () => {
    const { read } = await harness()
    expect(idsOf(await read.page(pageQuery({ tenantId: '9999' })))).toEqual(['1005'])
    expect(idsOf(await read.page(pageQuery({ tenantId: null })))).toHaveLength(6) // 不叠租户条件
  })
})

// ── `/tabs` ────────────────────────────────────────────────────────────────

describe('`GET /tabs`：字典为空 ⇒ 只剩 `all` 一条', () => {
  test('超管与非超管都是 `[all]`（`system_user_message_type` 一行都没有）', async () => {
    const { read } = await harness()
    // 「已配置类型」来自 `system_dict_data`；那一类字典**一行都没有** ⇒ 已配置列表为空
    // ⇒ 超管看不到七个空页签。**不要**顺着静态目录补上它们。
    expect((await read.findTabs('1', '2002', true)).map((tab) => tab.type)).toEqual(['all'])
    expect((await read.findTabs('1', '2002', false)).map((tab) => tab.type)).toEqual(['all'])
  })

  test('`all` 的 `unreadCount` 是各类型未读之和，`type_dictText` 来自静态目录', async () => {
    const { read } = await harness()
    expect(await read.findTabs('1', '2002', true)).toEqual([
      { type: 'all', unreadCount: '4', type_dictText: '全部' },
    ] satisfies readonly MessageTabView[])
    // `all` 的「全部」只存在于 `DictionaryCatalog`（静态目录），纯库查询翻不出来 ——
    // 所以 `type_dictText` 必须用「静态 + 库」合成的那一份。
  })

  test('别的租户只数自己的：`1005` 一条未读', async () => {
    const { read } = await harness()
    expect(await read.findTabs('1', '9999', true)).toEqual([
      { type: 'all', unreadCount: '1', type_dictText: '全部' },
    ])
  })

  test('别的用户 `2` 只有 `1004` 一条未读', async () => {
    const { read } = await harness()
    expect(await read.findTabs('2', '2002', false)).toEqual([
      { type: 'all', unreadCount: '1', type_dictText: '全部' },
    ])
  })
})

// ── /system/notify-template ────────────────────────────────────────────────

describe('/system/notify-template 读侧', () => {
  test('六个别名：2 行、无 ORDER BY、可空键整键缺席', async () => {
    const { read } = await harness()
    const rows = await read.findTemplateSimpleList({}, null)
    expect(rows.map((view) => view.id)).toEqual(['3001', '3002'])

    const full = rows.find((view) => view.id === '3001')
    expect(Object.keys(asRecord(full))).toEqual([
      'id', 'createTime', 'updateTime', 'code', 'content', 'name', 'remark', 'status',
      'params', 'code_dictText', 'status_dictText',
    ])
    // `3002` 的 `name` / `remark` / `params` 是 NULL ⇒ 三个键整键缺席；
    // `code_dictText` 也缺席（`zzTpl` 在静态目录里翻不出来）。
    expect(Object.keys(asRecord(rows.find((view) => view.id === '3002')))).toEqual([
      'id', 'createTime', 'updateTime', 'code', 'content', 'status', 'status_dictText',
    ])
  })

  test('`params` 是**字符串数组**（与站内信同名不同型）', async () => {
    const { read } = await harness()
    const view = await read.findTemplate('3001', null)
    expect(view?.params).toEqual(['name'])
    // 读侧是数组；`findTemplateByCode` 回**原始行**，那边是 JSON 原文串。
    expect((await read.findTemplateByCode('notice'))?.params).toBe('["name"]')
  })

  test('六个别名的条件全部是相等（`code` 不是 LIKE）', async () => {
    const { read } = await harness()
    // 与 `system-post` 的 `code` 相反：契约里模板的 `code` 是 `EQ`。
    expect(await read.findTemplateSimpleList({ code: ['not'] }, null)).toEqual([])
    expect((await read.findTemplateSimpleList({ code: ['notice'] }, null)).map((view) => view.id)).toEqual(['3001'])
    expect((await read.findTemplateSimpleList({ status: ['0'] }, null)).map((view) => view.id)).toEqual(['3002'])
  })

  test('`page` 按 `id DESC`、`get` 不存在回 `null`', async () => {
    const { read } = await harness()
    const page = await read.findTemplatePage(1, 10, {}, null)
    expect(page.list.map((view) => view.id)).toEqual(['3002', '3001'])
    expect(page.total).toBe('2')
    expect(await read.findTemplate('nope', null)).toBeNull()
  })

  test('`list-by-condition`：`params` 是有序数组等值', async () => {
    const { read } = await harness()
    // `{"params":["name"]}` 命中 1 行；`{"params":[]}` 命中 0 行。
    expect((await read.findTemplateListByCondition({ params: ['name'] }, null)).map((view) => view.id))
      .toEqual(['3001'])
    expect(await read.findTemplateListByCondition({ params: [] }, null)).toEqual([])
    expect((await read.findTemplateListByCondition({ code: 'notice' }, null)).map((view) => view.id))
      .toEqual(['3001'])
  })

  test('模板是平台级（无 `tenant_id` 列）：四个读端点都不叠租户条件', async () => {
    const { read } = await harness()
    // `system_notify_template` 连 `tenant_id` 列都没有（Kotlin `NotifyTemplate` 只
    // extends `BaseEntity, BaseAudit`）。套 `withTenant` 会让 `tgm-ext` 抛
    // `模型没有属性 "tenantId"` —— 一个**英文 500**，而 JVM 上同参数是放行（2 行）。
    // 租户边界在鉴权层（`buildHttpContextFromTenant`），不在这里。
    for (const tenantId of ['2002', '9999', null]) {
      expect(await read.findTemplateSimpleList({}, tenantId)).toHaveLength(2)
      expect(await read.findTemplatePage(1, 10, {}, tenantId)).toMatchObject({ total: '2' })
      expect(await read.findTemplateListByCondition({}, tenantId)).toHaveLength(2)
    }
    // `get` 同理：换租户也是同一行。
    expect((await read.findTemplate('3001', '9999'))?.id).toBe('3001')
  })
})

// ── /system/notice ─────────────────────────────────────────────────────────

describe('/system/notice 读侧', () => {
  test('六个别名：2 行（别的租户不在）、无 ORDER BY、键序逐字', async () => {
    const { read } = await harness()
    const rows = await read.findNoticeSimpleList({}, '2002')
    expect(rows.map((view) => view.id)).toEqual(['2001', '2002'])

    // `2001` 有 `level` / `publisherDept` / 三组范围；`2002` 这些全是空。
    const full = rows.find((view) => view.id === '2001')
    expect(Object.keys(asRecord(full))).toEqual([
      'id', 'createTime', 'updateTime', 'content', 'level', 'messageType', 'publishStatus',
      'publisherDept', 'tenantId', 'title', 'users', 'depts', 'roles',
      'userIds', 'deptIds', 'roleIds', 'messageType_dictText', 'publishStatus_dictText',
    ])
    // `2002` 唯一少的是 `level`（`level_dictText` 也整键缺席 —— 那一类字典是空的）。
    expect(Object.keys(asRecord(rows.find((view) => view.id === '2002')))).toEqual([
      'id', 'createTime', 'updateTime', 'messageType', 'publishStatus', 'tenantId', 'title',
      'users', 'depts', 'roles', 'userIds', 'deptIds', 'roleIds',
      'messageType_dictText', 'publishStatus_dictText',
    ])
  })

  test('三组关联是**完整对象数组**，`*Ids` 是平铺字符串数组（两组都在、空数组不缺）', async () => {
    const { read } = await harness()
    const view = await read.findNotice('2001', '2002')

    expect(view?.users).toHaveLength(1)
    expect(view?.userIds).toEqual(['1'])
    expect(Object.keys(asRecord(view?.users[0]))).toEqual([
      'id', 'createTime', 'updateTime', 'email', 'mobile', 'nickname', 'sex', 'status',
      'tenantId', 'userType', 'username', 'sex_dictText', 'status_dictText',
    ])
    expect(view?.deptIds).toEqual(['103'])
    expect(view?.roleIds).toEqual(['2'])

    // 空范围的行：两组都是空数组（**不是**缺键）。
    const empty = await read.findNotice('2002', '2002')
    expect(empty?.users).toEqual([])
    expect(empty?.userIds).toEqual([])
    expect(empty?.roles).toEqual([])
    expect(empty?.roleIds).toEqual([])
  })

  test('`publishStatus` 在六个别名上是 **STATE_SWITCH 绑 `publishedTime`**', async () => {
    const { read } = await harness()
    // `stateCases = [{0, IS_NULL}, {1, IS_NOT_NULL}]`，绑的是 **`publishedTime` 列**
    // 而不是 `publishStatus` 自己。种子里三条公告的 `published_time` 都是 NULL，
    // 所以 `=0` 命中两条、`=1` **一条都不命中** —— 尽管 `2001` 的 `publish_status` 是 `'0'`。
    expect((await read.findNoticeSimpleList({ publishStatus: ['0'] }, '2002')).map((view) => view.id))
      .toEqual(['2001', '2002'])
    expect(await read.findNoticeSimpleList({ publishStatus: ['1'] }, '2002')).toEqual([])
  })

  test('`publishStatus` 只接受 `0` / `1`，其余 400', async () => {
    const { read } = await harness()
    await expectValidationError(
      read.findNoticeSimpleList({ publishStatus: ['9'] }, '2002'),
      '请求参数 publishStatus 取值无效',
    )
  })

  test('`title` / `messageType` / `content` 是 LIKE ANYWHERE（不分大小写）', async () => {
    const { read } = await harness()
    expect((await read.findNoticeSimpleList({ title: ['pub'] }, '2002')).map((view) => view.id)).toEqual(['2001'])
    expect((await read.findNoticeSimpleList({ title: ['PUB'] }, '2002')).map((view) => view.id)).toEqual(['2001'])
    // `messageType=ann` 在租户 2002 里没有公告（`2003` 是别的租户）。
    expect(await read.findNoticeSimpleList({ messageType: ['ann'] }, '2002')).toEqual([])
  })

  test('`page` 按 `id DESC`，`get` 越权回 `null`', async () => {
    const { read } = await harness()
    const page = await read.findNoticePage(1, 10, {}, '2002')
    expect(page.list.map((view) => view.id)).toEqual(['2002', '2001'])
    expect(page.total).toBe('2')
    expect(await read.findNotice('2003', '2002')).toBeNull()
    expect((await read.findNotice('2003', '9999'))?.id).toBe('2003')
  })

  test('`list-by-condition`：`publishStatus` 是**普通 EQ**（与别名上的 STATE_SWITCH 不同源）', async () => {
    const { read } = await harness()
    // `{"publishStatus":"9"}` 回 0 行、**不报错** —— 别名上同一个值会 400。
    expect(await read.findNoticeListByCondition({ publishStatus: '9' }, '2002')).toEqual([])
    expect((await read.findNoticeListByCondition({ publishStatus: '0' }, '2002')).map((view) => view.id))
      .toEqual(['2002', '2001'])
    expect((await read.findNoticeListByCondition({ title: 'pub' }, '2002')).map((view) => view.id))
      .toEqual(['2001'])
  })

  test('`list-by-condition` 的三个 `*Ids` 给 `null` → 400 `请求体格式错误`', async () => {
    const { read } = await harness()
    // Jackson 对 `List<Long>` 位置给 `null` 抛的异常 `message` 是 null，落到
    // `receiveCrudJson` 的兜底句 —— 与判据层的 `请求参数 userIds 格式错误` 不同。
    for (const name of ['userIds', 'deptIds', 'roleIds'] as const) {
      await expectValidationError(read.findNoticeListByCondition({ [name]: null }, '2002'), '请求体格式错误')
    }
  })

  test('`list-by-condition` 的六个关联集合不参与过滤（给了也是全量）', async () => {
    const { read } = await harness()
    for (const condition of [{ userIds: [1] }, { deptIds: [100] }, { roles: [{ id: 2 }] }, { users: [{ id: 1 }] }]) {
      expect((await read.findNoticeListByCondition(condition, '2002')).map((view) => view.id))
        .toEqual(['2002', '2001'])
    }
  })

  test('`level_dictText` 恒缺席（`system_notice_level` 字典一行都没有）', async () => {
    const { read } = await harness()
    const view: NoticeView | null = await read.findNotice('2001', '2002')
    // `2001` 的 `level = 'normal'`，但字典里没有 `system_notice_level` 的行 ⇒ 不翻译。
    expect(view?.level).toBe('normal')
    expect(Object.hasOwn(asRecord(view), 'level_dictText')).toBe(false)
  })
})

// ── 19 位编号 ──────────────────────────────────────────────────────────────

describe('19 位编号不丢精度', () => {
  test('`2125645925904969728` 在三套视图里都是**逐字字符串**', async () => {
    const { read } = await harness()
    const id = '2125645925904969728'
    expect((await read.page(pageQuery())).list[0]?.id).toBe(id)
    expect((await read.findSimpleList({}, '2002')).at(-1)?.id).toBe(id)
    expect((await read.findMessage(id, '1', '2002', null))?.id).toBe(id)
    // `Number(id)` 会变成 `2125645925904969700` —— 那正是不能用 number 的理由。
    expect(String(Number(id))).not.toBe(id)
  })
})

// ── `UserMessageDetailView` / `UserMessageEntityView` 的形状守卫 ─────────────

describe('视图类型的形状守卫', () => {
  test('`/get` 与 `/list` 的行**不能**互换（两套键集没有子集关系）', async () => {
    const { read } = await harness()
    const detail: UserMessageDetailView | null = await read.findMessage('1001', '1', '2002', null)
    const [entity] = await read.findSimpleList({}, '2002')
    expect(entity).toBeDefined()

    const detailKeys = Object.keys(asRecord(detail ?? {}))
    const entityKeys = Object.keys(asRecord(entity))
    // `/get` 独有：`publisherDeptNames` / `recipientDeptNames`。
    expect(detailKeys).toContain('publisherDeptNames')
    expect(entityKeys).not.toContain('publisherDeptNames')
    // `/list` 独有：`userId`。
    expect(entityKeys).toContain('userId')
    expect(detailKeys).not.toContain('userId')
    // 两边都有 dict，但 `/page` 一个都没有。
    expect(detailKeys).toContain('type_dictText')
    expect(entityKeys).toContain('type_dictText')
  })

  test('`UserMessageEntityView` 的 `userId` 可空（`@IdView` 无关联时给 `null`）', async () => {
    const { db, read } = await harness()
    // 造一行 `user_id` 为 NULL 的站内信：形状上 `userId` 必须是 `null` 而**不是**缺键。
    await db.connection().query(
      `INSERT INTO system_user_message
        (id, content, title, create_time, tenant_id, user_id, type, read_status)
       VALUES ('7777', 'c', 'no-user', '2026-01-08 10:00:00', '2002', NULL, 'notice', 0)`,
    )
    const rows: readonly UserMessageEntityView[] = await read.findSimpleList({}, '2002')
    const row = rows.find((view) => view.id === '7777')
    expect(Object.hasOwn(asRecord(row), 'userId')).toBe(true)
    // `@IdView` 在关联为空时给 `null`（真库 `995000000000000001` 实测），不是空串。
    expect(row?.userId).toBeNull()
    // `user` 关联为空 ⇒ 整键缺席（与 `userId: null` 是两件事）。
    expect(Object.hasOwn(asRecord(row), 'user')).toBe(false)
  })
})
