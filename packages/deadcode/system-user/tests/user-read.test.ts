import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import { query, type DatabaseHandle } from './support/grm.ts'
import type { UserPage, UserView } from '../backend/model/user-model.ts'
import { UserReadService } from '../backend/service/user-read.ts'
import { openUserSqlite, seedUserDatabase } from './support/user.ts'

/**
 * `/system/user` 读侧的**真 sql.js 库**测试。
 *
 * 为什么不记录 SQL：这一层的价值全在**形状**上 —— 五个形状（全量行 / 精简行 /
 * 内联部门 / 内联角色 / 内联地区）、`null` 即缺键、`currentAreaId` 恒在、
 * `deptName` 的 `", "` 分隔符、字典查不到时缺键、以及 `depts` 的顺序**不是**
 * 契约这件事。记录式假库只会把 SQL 文本抄一遍再断言它等于自己。
 *
 * ## 判定「顺序不是契约」的方式
 *
 * `depts` / `roles` / `posts` 的顺序是「一条不带 `ORDER BY` 的 `IN` 查询」的
 * 返回顺序（见 `user-read.ts` 文件头的对照表）。sql.js 与 PG 的计划不同，
 * 所以断言一律按**行多重集**比：先按 id 排序再比内容，同时另有一条单独的
 * 用例断言「同一用户在两处的顺序可以不同」这件事本身不被代码固定住。
 */
const opened: DatabaseHandle[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

async function harness(): Promise<{ readonly db: Db; readonly read: UserReadService }> {
  const handle = await openUserSqlite()
  opened.push(handle)
  const db = handle.db
  await seedUserDatabase(db)
  return { db, read: new UserReadService(db) }
}

/** 把视图当成「任意键的字典」看：本组用例断言的正是键**存不存在**。 */
function asRecord(view: object | null | undefined): Record<string, unknown> {
  return view as unknown as Record<string, unknown>
}

/** 只比 `kind` 与文案的校验类错误断言；入参是**已经调用**的 Promise。 */
async function expectValidationError(
  pending: Promise<unknown>,
  message: string,
): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as Error).message).toBe(message)
}

/** 关联数组按 id 排序后的 id 列表：**顺序不是契约**，所以比较前归一。 */
function idsOf(items: readonly { readonly id: string }[]): readonly string[] {
  return items.map((item) => item.id).sort()
}

/** 一行 `page` 的便捷包装（只要 id 列表）。 */
function idsOfPage(page: UserPage): readonly string[] {
  return page.list.map((row) => row.id)
}

describe('findPage：分页四分支的顺序是契约', () => {
  test('`pageSize ∈ {-1, 0, 2147483647}` 回全量、`id DESC`、无视 `pageNo`', async () => {
    const { read } = await harness()
    for (const pageSize of [-1, 0, 2147483647]) {
      const page = await read.findPage(1, pageSize, emptyQuery(), '2002')
      // 7 行全部（含 `status = 0` 的 `wt10`、`sex = 'zzz'` 的 `zz910`），
      // `admin` 的 id 是 1 所以在最后；`888001` 属 tenant 2001，看不见。
      expect(page.list).toHaveLength(7)
      expect(page.total).toBe('7')
      expect(page.list.at(-1)?.id).toBe('1')
    }
    // `pageNo` 被无视：`pageNo = 0` / 负数 / 99 都回同一份。
    for (const pageNo of [0, -5, 99]) {
      const page = await read.findPage(pageNo, 0, emptyQuery(), '2002')
      expect(page.list).toHaveLength(7)
    }
  })

  test('其余且 `pageNo < 1` → `{list: [], total: "0"}`（先于 `pageSize < -1`）', async () => {
    const { read } = await harness()
    expect(await read.findPage(0, 2, emptyQuery(), '2002')).toEqual({ list: [], total: '0' })
    // 顺序证据：`pageSize = -2 & pageNo = 0` 回空页而**不是** 400。
    expect(await read.findPage(0, -2, emptyQuery(), '2002')).toEqual({ list: [], total: '0' })
  })

  test('`pageSize < -1` 且 `pageNo >= 1` → 400 `分页范围非法`（JVM 是英文 `offset is too big`）', async () => {
    const { read } = await harness()
    await expectValidationError(read.findPage(1, -2, emptyQuery(), '2002'), '分页范围非法')
    await expectValidationError(read.findPage(1, -2147483648, emptyQuery(), '2002'), '分页范围非法')
  })

  test('`offset >= total` → 空列表但 `total` 真实', async () => {
    const { read } = await harness()
    const page = await read.findPage(99, 2, emptyQuery(), '2002')
    expect(page.list).toEqual([])
    expect(page.total).toBe('7')
  })

  test('正常分页：第 2 页拿第 3、4 行（`id DESC`）', async () => {
    const { read } = await harness()
    const first = await read.findPage(1, 2, emptyQuery(), '2002')
    const second = await read.findPage(2, 2, emptyQuery(), '2002')
    expect(first.total).toBe('7')
    expect(first.list).toHaveLength(2)
    expect(second.list).toHaveLength(2)
    // `id DESC`：第一页是最大的两个 id。
    expect(Number(first.list[0]?.id)).toBeGreaterThan(Number(first.list[1]?.id))
    expect(Number(first.list[1]?.id)).toBeGreaterThan(Number(second.list[0]?.id))
    // 两页不重叠。
    expect(idsOfPage(first).filter((id) => idsOfPage(second).includes(id))).toEqual([])
  })
})

describe('findPage：六个条件的语义（全部手写，不走 queryFields）', () => {
  test('`username` / `mobile` 是 `ilike`（大小写不敏感、任意位置、trim）', async () => {
    const { read } = await harness()
    // `usernames` 全部小写；`ILike` 让它对大小写不敏感（sql.js 走 `LOWER(x) LIKE LOWER(?)`）。
    // `id DESC`：两行里 `2125191568…` 大于 `2125187632…`。
    expect(idsOfPage(await read.findPage(1, -1, { ...emptyQuery(), username: 'MULTI' }, '2002')))
      .toEqual(['2125191568940552192', '2125187632598831104'])
    // **任意位置**：`lat02` 命中 `flat02`（不是左锚定；`flat02` 里没有 `fl` 之外的
    // 连续 `lt02`，写成 `lt02` 就成了一条必然为空的断言）。
    expect(idsOfPage(await read.findPage(1, -1, { ...emptyQuery(), username: 'lat02' }, '2002')))
      .toEqual(['2125184658887626752'])
    // trim：两侧空白等于没有。
    expect(idsOfPage(await read.findPage(1, -1, { ...emptyQuery(), username: '  flat02  ' }, '2002')))
      .toEqual(['2125184658887626752'])
    // 空串 / 全空白 = 不参与（`optionalTrim`）。
    expect((await read.findPage(1, -1, { ...emptyQuery(), username: '   ' }, '2002')).list)
      .toHaveLength(7)
    expect(idsOfPage(await read.findPage(1, -1, { ...emptyQuery(), mobile: '00002222' }, '2002')))
      .toEqual(['2125184658887626752'])
  })

  test('`status` 是精确相等（`9` 是合法值，只是回 0 行）', async () => {
    const { read } = await harness()
    expect(idsOfPage(await read.findPage(1, -1, { ...emptyQuery(), status: 0 }, '2002')))
      .toEqual(['2125210967978233856'])
    expect((await read.findPage(1, -1, { ...emptyQuery(), status: 9 }, '2002')).list).toEqual([])
  })

  test('`createTime` 是闭区间；只给起点等于 `>=`', async () => {
    const { db, read } = await harness()
    // 把一行的时间改到很早，两条边界都能被观察到。
    await query(db, "UPDATE system_users SET create_time = '2020-01-01 00:00:00' WHERE id = 1")
    const fromOnly = await read.findPage(1, -1, {
      ...emptyQuery(), createTimeRange: ['2026-01-01 00:00:00'],
    }, '2002')
    expect(fromOnly.list.map((row) => row.id)).not.toContain('1')
    expect(fromOnly.list).toHaveLength(6)
    const both = await read.findPage(1, -1, {
      ...emptyQuery(), createTimeRange: ['2019-01-01 00:00:00', '2021-01-01 00:00:00'],
    }, '2002')
    expect(both.list.map((row) => row.id)).toEqual(['1'])
  })

  test('`deptId` 展开整棵子树（BFS），不存在的根回 0 行而不是全表', async () => {
    const { read } = await harness()
    // `101` 的子树是 {101, 103, 104, 105}：命中有 101/103（flat01、flat02）、
    // 101/103（multi01 有 101+105+103）、104+105（multi02）、101（flat02）。
    const bySubtree = await read.findPage(1, -1, { ...emptyQuery(), deptId: '101' }, '2002')
    expect([...idsOf(bySubtree.list.map((row) => ({ id: row.id })))].sort()).toEqual([
      '2125184657297985536', '2125184658887626752', '2125187632598831104', '2125191568940552192',
    ])
    // 从 `100` 出发的子树更大（含 101 一整棵）。
    expect((await read.findPage(1, -1, { ...emptyQuery(), deptId: '100' }, '2002')).list)
      .toHaveLength(4)
    // 不存在的根：`oneOf` 空集合渲染成恒假 —— **不是**「不过滤」。
    expect((await read.findPage(1, -1, { ...emptyQuery(), deptId: '999999' }, '2002')).list).toEqual([])
    expect((await read.findPage(1, -1, { ...emptyQuery(), deptId: '-1' }, '2002')).list).toEqual([])
  })

  test('`roleId` 是 int64 精确相等', async () => {
    const { read } = await harness()
    expect(idsOfPage(await read.findPage(1, -1, { ...emptyQuery(), roleId: '1' }, '2002')))
      .toEqual(['2125187632598831104', '2125184658887626752'])
    expect((await read.findPage(1, -1, { ...emptyQuery(), roleId: '999999' }, '2002')).list).toEqual([])
  })

  test('所有查询都带租户过滤：另一个租户的行看不见', async () => {
    const { read } = await harness()
    expect(idsOfPage(await read.findPage(1, -1, emptyQuery(), '2002'))).not.toContain('888001')
    expect(idsOfPage(await read.findPage(1, -1, emptyQuery(), '2001'))).toEqual(['888001'])
    // `null`（匿名 / 无租户）= 不过滤：两个租户的 8 行都在。
    expect((await read.findPage(1, -1, emptyQuery(), null)).list).toHaveLength(8)
  })
})

describe('findSimpleList：过滤 `status = 1`、`id ASC`、5 个键', () => {
  test('只回 `status = 1` 的行，严格 `id ASC`', async () => {
    const { read } = await harness()
    const rows = await read.findSimpleList('2002')
    // 6 行：tenant 2002 的 7 行里去掉 `status = 0` 的 `wt10`。
    expect(rows).toHaveLength(6)
    expect(rows.map((row) => row.id)).not.toContain('2125210967978233856')
    const ids = rows.map((row) => row.id)
    expect([...ids].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0)))
      .toEqual(ids)
  })

  test('键集是 5 个：`null` 的 `nickname` / `realname` 整键缺失', async () => {
    const { read } = await harness()
    const rows = await read.findSimpleList('2002')
    const admin = rows.find((row) => row.id === '1')
    expect(admin).toEqual({ id: '1', nickname: '管理员', depts: [], deptIds: [] })
    // `flat01` 两个可空文本列都是 NULL → 两个键都不出现。
    const flat01 = rows.find((row) => row.id === '2125184657297985536')
    expect(Object.keys(asRecord(flat01))).toEqual(['id', 'depts', 'deptIds'])
  })

  test('`depts` 的元素只有 `{id, [name]}` 两个键（不是全量部门形状）', async () => {
    const { read } = await harness()
    const rows = await read.findSimpleList('2002')
    const multi = rows.find((row) => row.id === '2125187632598831104')
    expect(idsOf(multi?.depts ?? [])).toEqual(['101', '103', '105'])
    for (const dept of multi?.depts ?? []) {
      expect(Object.keys(asRecord(dept)).sort()).toEqual(['id', 'name'])
    }
    expect(multi?.deptIds).toEqual(idsOf(multi?.depts ?? []))
  })

  test('租户过滤同样生效', async () => {
    const { read } = await harness()
    expect(await read.findSimpleList('2001')).toHaveLength(1)
    // `null` = 不过滤：8 行里 7 行是 `status = 1`，各租户都在（含 2001 的 `888001`）。
    expect(await read.findSimpleList(null)).toHaveLength(7)
  })
})

describe('findOne：32 键全量形状与键序', () => {
  test('`flat02` 的键集与键序逐字对齐 JVM', async () => {
    const { read } = await harness()
    const view = await read.findOne('2125184658887626752', '2002')
    expect(Object.keys(asRecord(view))).toEqual([
      'id', 'createTime', 'updateTime', 'avatar', 'detailAddress', 'email', 'entryDate',
      'idCard', 'loginDate', 'loginIp', 'mobile', 'nation', 'nativePlace', 'nickname',
      'realname', 'remark', 'sex', 'status', 'tenantId', 'userType', 'username', 'workNo',
      'deptName', 'depts', 'currentArea', 'roles', 'posts',
      'deptIds', 'currentAreaId', 'roleIds', 'postIds', 'sex_dictText', 'status_dictText',
    ])
    expect(view?.username).toBe('flat02')
    expect(view?.sex).toBe('1')
    expect(view?.sex_dictText).toBe('男')
    expect(view?.status_dictText).toBe('开启')
    expect(view?.currentAreaId).toBe('1')
    expect(view?.currentArea).toEqual({
      id: '1',
      createTime: '2021-01-01 00:00:00',
      updateTime: '2021-01-01 00:00:00',
      name: '中国',
      type: 1,
    })
  })

  test('`admin`：三个关联为空、`deptName` 是**空串**（键在）、`currentAreaId: null`', async () => {
    const { read } = await harness()
    const view = await read.findOne('1', '2002')
    expect(view?.deptName).toBe('')
    expect(view?.depts).toEqual([])
    expect(view?.posts).toEqual([])
    expect(view?.deptIds).toEqual([])
    expect(view?.currentAreaId).toBeNull()
    expect('currentArea' in asRecord(view)).toBe(false)
    // `sex = '0'` 在字典里没有 → `sex_dictText` 整键缺失。
    expect(view?.sex).toBe('0')
    expect('sex_dictText' in asRecord(view)).toBe(false)
  })

  test('`deptName` 用 `", "` 连接（Kotlin `joinToString()` 的默认分隔符）', async () => {
    const { read } = await harness()
    const view = await read.findOne('2125187632598831104', '2002')
    // 顺序不是契约，但**内容与分隔符**是：三个部门名用逗号 + 空格连起来。
    expect((view?.deptName ?? '').split(', ').sort()).toEqual(['测试部门', '深圳总公司', '研发部门'])
  })

  test('`currentAreaId` 取**关联对象的 id**：悬挂外键（99999）回 `null`', async () => {
    const { read } = await harness()
    const view = await read.findOne('2125184657297985536', '2002')
    // 库里 `current_area_id = 99999`，但 `system_area` 没有这一行 —— JVM 回 `null`。
    expect(view?.currentAreaId).toBeNull()
    expect('currentArea' in asRecord(view)).toBe(false)
  })

  test('`sex = "zzz"` 时 `sex` 键在、`sex_dictText` 缺键', async () => {
    const { read } = await harness()
    const view = await read.findOne('2125190299664470016', '2002')
    expect(view?.sex).toBe('zzz')
    expect('sex_dictText' in asRecord(view)).toBe(false)
  })

  test('另一个租户的行查不到（回 `null`，不是 404）', async () => {
    const { read } = await harness()
    expect(await read.findOne('888001', '2002')).toBeNull()
    expect(await read.findOne('1', '2001')).toBeNull()
    // 不存在的 id 也是 `null`。
    expect(await read.findOne('999999', '2002')).toBeNull()
  })
})

describe('findOne：三份关联的形状', () => {
  test('内联部门是 `allScalarFields()` 十列 + 字典翻译（不是 simple 的两列）', async () => {
    const { read } = await harness()
    const view = await read.findOne('2125187632598831104', '2002')
    const dept = view?.depts[0]
    expect(Object.keys(asRecord(dept)).sort()).toEqual([
      'createTime', 'email', 'id', 'leafFlag', 'name', 'phone', 'sort', 'status',
      'status_dictText', 'tenantId', 'updateTime',
    ])
    // `105` 的 `email` 是空串 → **键在、值为 `""`**（与 NULL 缺键相反）。
    const emptyEmail = view?.depts.find((item) => item.id === '105')
    expect(emptyEmail?.email).toBe('')
  })

  test('内联角色的 `dataScopeDeptIds` 是十进制字符串数组，`NULL` 时缺键', async () => {
    const { read } = await harness()
    const view = await read.findOne('2125187632598831104', '2002')
    const superAdmin = view?.roles.find((role) => role.id === '1')
    expect(superAdmin?.dataScopeDeptIds).toEqual([
      '100', '101', '103', '104', '105', '106', '107', '108',
    ])
    const common = view?.roles.find((role) => role.id === '2')
    expect('dataScopeDeptIds' in asRecord(common)).toBe(false)
    expect(common?.status_dictText).toBe('开启')
  })

  test('内联岗位的键集与 `post-read` 的行一致（多一个 `status_dictText`）', async () => {
    const { read } = await harness()
    const view = await read.findOne('2125187632598831104', '2002')
    expect(view?.posts).toHaveLength(1)
    expect(asRecord(view?.posts[0])).toEqual({
      id: '2',
      createTime: '2021-01-05 17:03:48',
      updateTime: '2023-11-15 09:18:20',
      code: 'se',
      name: '项目经理',
      remark: 'PM2',
      sort: 2,
      status: 0,
      status_dictText: '关闭',
    })
  })

  test('关联数组按**行多重集**比：顺序不是契约（两处路径可以不同）', async () => {
    const { read } = await harness()
    const view = await read.findOne('2125187632598831104', '2002')
    const simple = (await read.findSimpleList('2002')).find((row) => row.id === '2125187632598831104')
    // 同一用户的三个部门：两条路径都要给出**同样的三个**，但顺序各自听 DB 的。
    expect(idsOf(view?.depts ?? [])).toEqual(['101', '103', '105'])
    expect(idsOf(simple?.depts ?? [])).toEqual(['101', '103', '105'])
    // `roleIds` 与 `roles` 同序（同一份数组 map 出来的）。
    expect(view?.roleIds).toEqual((view?.roles ?? []).map((role) => role.id))
    expect(view?.postIds).toEqual((view?.posts ?? []).map((post) => post.id))
  })
})

describe('findListByCondition：`buildCondition` 路径', () => {
  test('空条件 → 全量、`id DESC`', async () => {
    const { read } = await harness()
    const rows = await read.findListByCondition({}, '2002')
    expect(rows).toHaveLength(7)
    expect(rows.at(-1)?.id).toBe('1')
  })

  test('字符串一律 `ilike`（不 trim）：`"MULTI"` 命中两行', async () => {
    const { read } = await harness()
    const rows = await read.findListByCondition({ username: 'MULTI' }, '2002')
    expect(idsOf(rows.map((row) => ({ id: row.id })))).toEqual([
      '2125187632598831104', '2125191568940552192',
    ])
  })

  test('`id` / `createTime` / `status` 参与过滤（不看 `queryFields`）', async () => {
    const { read } = await harness()
    expect((await read.findListByCondition({ id: 1 }, '2002')).map((row) => row.id)).toEqual(['1'])
    expect((await read.findListByCondition({ status: 0 }, '2002')).map((row) => row.id))
      .toEqual(['2125210967978233856'])
    expect(await read.findListByCondition({ tenantId: 2001 }, '2002')).toEqual([])
  })

  test('`entryDate` 走 `localdate` 判据：数字是 epochDay、`[y,m,d]` 也行', async () => {
    const { read } = await harness()
    // `flat02` 的 `entry_date` 是 `2020-03-04`（epochDay 18325）。
    expect((await read.findListByCondition({ entryDate: '2020-03-04' }, '2002')).map((row) => row.id))
      .toEqual(['2125184658887626752'])
    expect((await read.findListByCondition({ entryDate: 18325 }, '2002')).map((row) => row.id))
      .toEqual(['2125184658887626752'])
    expect((await read.findListByCondition({ entryDate: [2020, 3, 4] }, '2002')).map((row) => row.id))
      .toEqual(['2125184658887626752'])
    // 空串 / 全空白 / 空数组 / `null` = 没提交。
    for (const absent of ['', '   ', [], null]) {
      expect(await read.findListByCondition({ entryDate: absent }, '2002')).toHaveLength(7)
    }
    // 形状错 = 400。
    for (const invalid of ['abc', '2020-03', 1.5, true, {}]) {
      await expectValidationError(
        read.findListByCondition({ entryDate: invalid }, '2002'),
        '请求参数 entryDate 格式错误',
      )
    }
  })

  test('`password` 参与过滤（实测口径，看起来像漏洞但它是 JVM 行为）', async () => {
    const db = (await harness())
    await query(db.db, "UPDATE system_users SET password = 'xhash' WHERE id = 1")
    expect((await db.read.findListByCondition({ password: 'xhash' }, '2002')).map((row) => row.id))
      .toEqual(['1'])
    expect(await db.read.findListByCondition({ password: 'nope' }, '2002')).toEqual([])
  })

  test('关联键的形状校验：`deptIds: null` 是 400、`depts: 101` 是 400', async () => {
    const { read } = await harness()
    await expectValidationError(
      read.findListByCondition({ deptIds: null }, '2002'),
      '请求参数 deptIds 格式错误',
    )
    await expectValidationError(
      read.findListByCondition({ depts: 101 }, '2002'),
      '请求参数 depts 格式错误',
    )
    // 形状对的 `longlist` / `associationlist` 什么都不产出。
    expect(await read.findListByCondition({ deptIds: [101, 103] }, '2002')).toHaveLength(7)
    expect(await read.findListByCondition({ depts: [{ id: 101 }] }, '2002')).toHaveLength(7)
  })
})

/** 六个条件全缺省的 `UserPageQuery`。 */
function emptyQuery(): {
  readonly createTimeRange: readonly string[]
  readonly username: null
  readonly mobile: null
  readonly status: null
  readonly deptId: null
  readonly roleId: null
} {
  return {
    createTimeRange: [],
    username: null,
    mobile: null,
    status: null,
    deptId: null,
    roleId: null,
  }
}

describe('findResponseRequired：写侧事务内回读', () => {
  test('传 session 时走 *In 端口，能读到本事务里的行', async () => {
    const { db, read } = await harness()
    // `create` / `upsert` 的响应回读发生在事务里。池上连接在 PostgreSQL 上看不到
    // 未提交行，所以这条路径必须把 `session` 一路传到行 / 边表 / 字典 / 区域查询。
    const view = await db.transaction(async (session) =>
      await read.findResponseRequired('1', '2002', session))
    expect(view.username).toBe('admin')
    expect(view.tenantId).toBe('2002')
  })
})
