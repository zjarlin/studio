import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  PostReadService,
  type PostPage,
  type PostView,
} from '../backend/index.ts'
import { openPostSqlite, seedPostDatabase, type PostDatabase } from './support/database.ts'

/**
 * `/system/post` 读侧的**真 sql.js 库**测试。
 *
 * 为什么不用「记录 SQL 的假库」：这一层的可观测行为全在**形状**上 —— 键序、
 * `null` 即缺键与空串保留的差别、`page` 与六个别名两套排序、`pageSize` 的三种
 * 「不限」、以及「条件两个都非法时先报哪一个」。记录式假库只会把 SQL 文本抄一遍
 * 再断言它等于自己，上面五条一条都拦不住。
 *
 * 夹具逐字照抄 `V20260702_170500__system_post_initial_data.sql` 的四行
 * （`2 / 4 / 5 / 7`），所以断言里的 `7,5,4,2`、`2,4,5,7`、`?code=e` 回两行
 * 与 182 上 `probe-post-jvm.ts` 的输出同一个口径。
 *
 * 分工：宿主 `backend-ts/tests/contracts/post.test.ts` 证明**协议**（信封、
 * 401/404/405 次序、`?ids=a,b` 是 400），这一份证明「库里的行怎么变成响应体」。
 */

const opened: PostDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

async function harness(): Promise<{ readonly db: Db; readonly read: PostReadService }> {
  const database = await openPostSqlite()
  opened.push(database)
  const { db } = database
  await seedPostDatabase(db)
  return { db, read: new PostReadService(db) }
}

/** 把视图当成「任意键的字典」看：本组用例断言的正是键**存不存在**。 */
function asRecord(view: object | undefined): Record<string, unknown> {
  return view as unknown as Record<string, unknown>
}

/** 一页里各行的 `code`，用来比排序。 */
function codesOf(page: PostPage): readonly string[] {
  return page.list.map((view) => view.code)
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

describe('六个 SIMPLE_LIST 别名与 page 用同一套条件', () => {
  test('无条件时六个别名逐字节相同，且**没有 ORDER BY**（物理序 2,4,5,7）', async () => {
    const { read } = await harness()
    // `SIMPLE_LIST_PATHS` 六条都落到 `operations.simpleList(conditions)`，与 `page`
    // 共用同一份 `queryFields` —— 岗位**没有** `PostServiceImpl.findPage` 覆盖，
    // 这是它与角色（`findPage` 手写四组条件）最大的不同。
    const expected = ['se', 'user', 'HR', 'test']
    expect((await read.findSimpleList()).map((view) => view.code)).toEqual(expected)
    // 空串条件等于没给（`values()` 丢空段），未知键被忽略（`queryFields` 之外的参数不参与）。
    const empty: readonly Record<string, readonly string[]>[] = [{}, { code: [''] }, { zzz: ['1'] }]
    for (const conditions of empty) {
      expect((await read.findSimpleList(conditions)).map((view) => view.code)).toEqual(expected)
    }
  })

  test('`code` / `name` 是 LIKE ANYWHERE（不 trim、不转义）', async () => {
    const { read } = await harness()
    // `?code=e` 命中 `se` 与 `user` 与 `test`？不：`test` 含 `e`，`se` 含 `e`，`user` 含 `e` —— 3 行。
    // 182 实测 `?code=e` 回三行（`se / user / test`，`HR` 没有 `e`）。
    expect((await read.findSimpleList({ code: ['e'] })).map((view) => view.code))
      .toEqual(['se', 'user', 'test'])
    // `name` 是中文：`经` 只命中 `项目经理`。
    expect((await read.findSimpleList({ name: ['经'] })).map((view) => view.code)).toEqual(['se'])
  })

  test('`remark` / `sort` / `status` 是相等，`status=0,1` 按第一个值过滤', async () => {
    const { read } = await harness()
    expect((await read.findSimpleList({ remark: ['111222'] })).map((view) => view.code))
      .toEqual(['user'])
    expect((await read.findSimpleList({ sort: ['4'] })).map((view) => view.code)).toEqual(['user'])
    // 四行 `status` 全是 0；`status=0,1` 走 `values()` 的逗号切分 + 取第一个 → 仍按 0。
    expect((await read.findSimpleList({ status: ['0,1'] })).map((view) => view.code))
      .toEqual(['se', 'user', 'HR', 'test'])
    expect((await read.findSimpleList({ status: ['1'] })).map((view) => view.code)).toEqual([])
  })

  test('条件报错顺序由契约 `queryFields` 决定：`sort` 在 `status` 之前', async () => {
    const { read } = await harness()
    // 182 实测 `?sort=abc&status=abc` 与 `?status=abc&sort=abc` **都**报 `sort`：
    // 遍历顺序是契约里的 `code, name, remark, sort, status`，与请求串里的顺序无关。
    await expectValidationError(read.findSimpleList({ status: ['abc'], sort: ['abc'] }), '请求参数 sort 格式错误')
    await expectValidationError(read.findSimpleList({ sort: ['abc'], status: ['abc'] }), '请求参数 sort 格式错误')
    // `?sort=1.0` 是 400：`convertTo` 不认小数（与请求体那条 Jackson 路径相反）。
    await expectValidationError(read.findSimpleList({ sort: ['1.0'] }), '请求参数 sort 格式错误')
  })
})

describe('page：排序、total 与四种分页分支', () => {
  test('默认分页按 id DESC（7,5,4,2），total 是**字符串**', async () => {
    const { read } = await harness()
    const page = await read.findPage(1, 10)
    expect(codesOf(page)).toEqual(['test', 'HR', 'user', 'se'])
    // Kotlin `PageResult.total: Long` → JSON 里是字符串，不是 number。
    expect(page.total).toBe('4')
    expect(typeof page.total).toBe('string')
  })

  test('翻页：1/2 与 2/2', async () => {
    const { read } = await harness()
    expect(codesOf(await read.findPage(1, 2))).toEqual(['test', 'HR'])
    expect(codesOf(await read.findPage(2, 2))).toEqual(['user', 'se'])
    expect((await read.findPage(2, 2)).total).toBe('4')
  })

  test('pageSize 的三种「不限」（-1 / 0 / 2147483647）都回全量，total 是真实行数', async () => {
    const { read } = await harness()
    for (const pageSize of [-1, 0, 2147483647]) {
      const page = await read.findPage(1, pageSize)
      expect(codesOf(page)).toEqual(['test', 'HR', 'user', 'se'])
      expect(page.total).toBe('4')
    }
  })

  test('`pageNo < 1` **先于** `pageSize < -1`：`{-2, 0}` 是空页而不是 400', async () => {
    const { read } = await harness()
    // 182 实测 `?pageSize=-2&pageNo=0` → `{list: [], total: "0"}`，而 `pageSize=-2`
    // 单独是 400。分支顺序写反就会把前者变成 400。
    expect(await read.findPage(0, -2)).toEqual({ list: [], total: '0' })
    // `pageNo = -1` / `0` 且 pageSize 正常时也是这一支；total 是 `"0"` 而不是真实行数。
    expect(await read.findPage(-1, 10)).toEqual({ list: [], total: '0' })
    expect(await read.findPage(0, 10)).toEqual({ list: [], total: '0' })
  })

  test('`pageSize < -1`（其余分支）是 400；文案是唯一的有意偏离', async () => {
    const { read } = await harness()
    // JVM 回 Jimmer 内部的英文 `offset is too big`，TS 统一成中文 400，
    // 与角色、部门、字典、runtime CRUD 的既有口径一致（台账已记账）。
    await expectValidationError(read.findPage(1, -2), '分页范围非法')
    await expectValidationError(read.findPage(1, -5), '分页范围非法')
  })

  test('越界页回空列表但 total 仍要真实（前端拿它算总页数）', async () => {
    const { read } = await harness()
    expect(await read.findPage(99, 10)).toEqual({ list: [], total: '4' })
  })

  test('page 与六个别名共用条件：`?status=0` 两边都是四行', async () => {
    const { read } = await harness()
    expect((await read.findPage(1, 10, { status: ['0'] })).list).toHaveLength(4)
    expect((await read.findSimpleList({ status: ['0'] })).length).toBe(4)
  })
})

describe('响应形状：键序、null 即缺键、字典翻译', () => {
  test('键序 = `id, createTime, updateTime, code, name, remark, sort, status, status_dictText`', async () => {
    const { read } = await harness()
    const [view] = await read.findSimpleList({ code: ['user'] })
    expect(Object.keys(asRecord(view))).toEqual([
      'id', 'createTime', 'updateTime', 'code', 'name', 'remark', 'sort', 'status', 'status_dictText',
    ])
    expect(view).toEqual({
      id: '4',
      createTime: '2021-01-05 17:03:48',
      updateTime: '2025-03-24 21:32:40',
      code: 'user',
      name: '普通员工',
      remark: '111222',
      sort: 4,
      status: 0,
      status_dictText: '关闭',
    } satisfies PostView)
  })

  test('库里的 NULL → 整个键不出现；空串 → 键在、值空', async () => {
    const { read } = await harness()
    // `id = 7` 的 `remark` 是 NULL：键缺失。
    const [nullRemark] = await read.findSimpleList({ code: ['test'] })
    expect(Object.hasOwn(asRecord(nullRemark), 'remark')).toBe(false)
    // `id = 2` 的 `remark` 是空串：键在。把空串当 null 过滤掉会让前端
    // `remark === ''` 的分支永远走不到。
    const [emptyRemark] = await read.findSimpleList({ code: ['se'] })
    expect(Object.hasOwn(asRecord(emptyRemark), 'remark')).toBe(true)
    expect(emptyRemark?.remark).toBe('')
  })

  test('`status_dictText` 从 `system_dict_data` 真查，改字典立刻反映', async () => {
    const { db, read } = await harness()
    await db.connection().query("UPDATE system_dict_data SET label = '停用' WHERE value = '0'")
    const [view] = await read.findSimpleList({ code: ['se'] })
    expect(view?.status_dictText).toBe('停用')
  })

  test('字典查不到时 `status_dictText` 是**空串**（与写侧的「键缺失」相反）', async () => {
    const { db, read } = await harness()
    await db.connection().query('DELETE FROM system_dict_data')
    const [view] = await read.findSimpleList({ code: ['se'] })
    expect(view?.status_dictText).toBe('')
    expect(Object.hasOwn(asRecord(view), 'status_dictText')).toBe(true)
  })

  test('`updater` / `creator` 从不出现（契约 `fetchPaths` 是空数组）', async () => {
    const { read } = await harness()
    const [view] = await read.findSimpleList()
    expect(Object.hasOwn(asRecord(view), 'updater')).toBe(false)
    expect(Object.hasOwn(asRecord(view), 'creator')).toBe(false)
    expect(Object.hasOwn(asRecord(view), 'updaterId')).toBe(false)
    expect(Object.hasOwn(asRecord(view), 'creatorId')).toBe(false)
  })
})

describe('get 与 POST list-by-condition', () => {
  test('`get?id=` 找不到回 null（不是 404、不是空对象）', async () => {
    const { read } = await harness()
    expect(await read.findOne('999')).toBeNull()
    const found = await read.findOne('2')
    expect(found?.code).toBe('se')
    expect(found?.id).toBe('2')
  })

  test('list-by-condition 空条件 = 全量 + id DESC（与 simple-list 的物理序相反）', async () => {
    const { read } = await harness()
    // 182 实测空体 / `{}` / `null` 三种输入逐字节相同，都是 `7,5,4,2`。
    expect((await read.findListByCondition({})).map((view) => view.code))
      .toEqual(['test', 'HR', 'user', 'se'])
  })

  test('list-by-condition 参与过滤的是**全部标量**（含 id / createTime / updateTime）', async () => {
    const { read } = await harness()
    // `{"createTime":"2021-01-05 17:03:48"}` 实测回 2 行（`se` 与 `user`）。
    expect((await read.findListByCondition({ createTime: '2021-01-05 17:03:48' })).map((view) => view.code))
      .toEqual(['user', 'se'])
    expect((await read.findListByCondition({ id: 2 })).map((view) => view.code)).toEqual(['se'])
  })

  test('请求体里的整型按 Jackson 截断：`1.9` 当 1（与查询串的 400 相反）', async () => {
    const { read } = await harness()
    // 库里没有 `sort = 1` 的行，所以是空数组 —— 但**不是** 400。
    expect(await read.findListByCondition({ sort: 1.9 })).toEqual([])
    expect((await read.findListByCondition({ sort: 2.0 })).map((view) => view.code)).toEqual(['se'])
  })

  test('未知键被忽略；字符串条件是 ilike（两侧加 `%`）', async () => {
    const { read } = await harness()
    expect(await read.findListByCondition({ zzz: 1 })).toHaveLength(4)
    expect((await read.findListByCondition({ name: '经' })).map((view) => view.code)).toEqual(['se'])
  })

  test('`updater` / `creator` 是关联：合法形状被跳过，形状不对是 400', async () => {
    const { read } = await harness()
    expect(await read.findListByCondition({ updater: { id: 1 } })).toHaveLength(4)
    expect(await read.findListByCondition({ updater: null })).toHaveLength(4)
    await expectValidationError(read.findListByCondition({ updater: 1 }), '请求参数 updater 格式错误')
  })
})
