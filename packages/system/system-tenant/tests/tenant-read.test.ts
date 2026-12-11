import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  TenantPackageReadService,
  TenantReadService,
} from '../backend/index.ts'
import type { TenantPackageView, TenantView } from '../shared/index.ts'
import {
  query,
  type TenantDatabase,
  insertDictData,
  insertPackage,
  insertTenant,
  openTenantSqlite,
  seedTenantDatabase,
} from './support/database.ts'

/**
 * `/system/tenant` 与 `/system/tenant-package` 读侧的**真 sql.js 库**测试。
 *
 * 为什么不用「记录 SQL 的假库」：这一层的可观测行为全在**形状**上 —— 键序、
 * `null` 即缺键、`status=9` 时字典键整个消失、`websites` 是 `[]` 时键还在、
 * `menuIds` 是**字符串**数组、`contactUserId` 取关联 id 而条件走原列。
 * 记录式假库只会把 SQL 文本抄一遍再断言它等于自己，上面五条一条都拦不住。
 *
 * 每条断言都对应 182 上一条探针输出（`/tmp/probe/tenant-probe*.py`），
 * 注释里写明是哪一条 —— 「这个数字为什么是 2001」不写下来，
 * 下一次有人重排夹具就会把断言改成「和实现一致」。
 *
 * 分工：宿主 `backend-ts/tests/contracts/tenant.test.ts` 证明**协议**
 * （信封、401/404/405 次序、`get-by-website` 的匿名边界），这一份证明
 * 「库里的行怎么变成响应体」。
 */

const opened: TenantDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

interface Harness {
  readonly db: Db
  readonly read: TenantReadService
  readonly packages: TenantPackageReadService
}

async function harness(): Promise<Harness> {
  const opened0 = await openTenantSqlite()
  opened.push(opened0)
  const db = opened0.db
  await seedTenantDatabase(db)
  return { db, read: new TenantReadService(db), packages: new TenantPackageReadService(db) }
}

/** 把视图当成「任意键的字典」看：本组用例断言的正是键**存不存在**。 */
function asRecord(view: object | undefined): Record<string, unknown> {
  return view as unknown as Record<string, unknown>
}

/** 一组租户的编号。 */
function idsOf(views: readonly TenantView[]): readonly string[] {
  return views.map((view) => view.id)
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
  test('无条件时**没有 ORDER BY**（物理序 = 插入序 2001,2002,2003）', async () => {
    const { read } = await harness()
    // `PersistentCrudOperations.simpleList` 不下发 ORDER BY，182 实测六条逐字节相同、
    // 行序就是物理序。加 ORDER BY 会让「与 JVM 逐字节相同」在别的库上立刻不成立。
    const expected = ['2001', '2002', '2003']
    expect(idsOf(await read.findSimpleList())).toEqual(expected)
    // 空串条件等于没给（`values()` 丢空段），未知键被忽略。
    for (const conditions of [{}, { name: [''] }, { zzz: ['1'] }]) {
      expect(idsOf(await read.findSimpleList(conditions))).toEqual(expected)
    }
  })

  test('`name` / `contactName` / `contactMobile` 是 LIKE ANYWHERE（不 trim、不转义）', async () => {
    const { read } = await harness()
    expect(idsOf(await read.findSimpleList({ name: ['北玻'] }))).toEqual(['2001'])
    // `?name=%` 在 182 上是全量（`likeClause` 不转义 `%`）—— 三个租户都命中。
    expect(idsOf(await read.findSimpleList({ name: ['%'] }))).toEqual(['2001', '2002', '2003'])
    // `?name=_` 同理：`_` 是 SQL 的单字符通配。
    expect(idsOf(await read.findSimpleList({ name: ['_'] }))).toEqual(['2001', '2002', '2003'])
    expect(idsOf(await read.findSimpleList({ contactMobile: ['1560169'] }))).toEqual(['2001'])
  })

  test('`status` / `accountCount` 是相等，`status=1,0` 按逗号切分后的第一个值过滤', async () => {
    const { read } = await harness()
    expect(idsOf(await read.findSimpleList({ status: ['1'] }))).toEqual(['2001', '2003'])
    // 逗号切分后取第一个（`1`），不是「任一」。
    expect(idsOf(await read.findSimpleList({ status: ['1,0'] }))).toEqual(['2001', '2003'])
    expect(idsOf(await read.findSimpleList({ accountCount: ['30'] }))).toEqual(['2001'])
    // `name[]` 回退：`parameters` 的 `name[]` 形式同样生效。
    expect(idsOf(await read.findSimpleList({ 'status[]': ['9'] }))).toEqual(['2002'])
  })

  test('条件报错顺序由契约 `queryFields` 决定：`accountCount` 在最前', async () => {
    const { read } = await harness()
    // 契约顺序是 `accountCount, contactMobile, contactName, contactUserId, expireTime,
    // name, status, tenantPackageId`，与请求串顺序无关。
    await expectValidationError(
      read.findSimpleList({ status: ['abc'], accountCount: ['abc'] }),
      '请求参数 accountCount 格式错误',
    )
    // `?status=1.0` 是 400：`convertTo` 不认小数（与请求体那条 Jackson 路径相反）。
    await expectValidationError(read.findSimpleList({ status: ['1.0'] }), '请求参数 status 格式错误')
  })

  test('`contactUserId` / `tenantPackageId` 的文案报**目标主键名** `id`（不是参数名）', async () => {
    const { read } = await harness()
    // id 视图别名在 JVM 上是 `请求参数 id 格式错误`（`tenant-probe43.py`）。
    await expectValidationError(
      read.findSimpleList({ contactUserId: ['abc'] }),
      '请求参数 id 格式错误',
    )
    await expectValidationError(
      read.findSimpleList({ tenantPackageId: ['abc'] }),
      '请求参数 id 格式错误',
    )
  })

  test('`contactUserId` 条件走**原列**（不是关联对象）', async () => {
    const { read } = await harness()
    // 2001 与 2002 的 `contact_user_id` 都是 2；2003 是悬空的 999999。
    // 182 实测 `?contactUserId=2` 回 2 行（`tenant-probe17/43.py`）。
    expect(idsOf(await read.findSimpleList({ contactUserId: ['2'] }))).toEqual(['2001', '2002'])
    expect(idsOf(await read.findSimpleList({ contactUserId: ['999999'] }))).toEqual(['2003'])
  })
})

describe('page：排序、total 与四种分页分支', () => {
  test('默认分页按 id DESC（2003,2002,2001），total 是**字符串**', async () => {
    const { read } = await harness()
    const page = await read.findPage(1, 10)
    expect(idsOf(page.list)).toEqual(['2003', '2002', '2001'])
    expect(page.total).toBe('3')
    expect(typeof page.total).toBe('string')
  })

  test('翻页：1/2 与 2/2', async () => {
    const { read } = await harness()
    expect(idsOf((await read.findPage(1, 2)).list)).toEqual(['2003', '2002'])
    expect(idsOf((await read.findPage(2, 2)).list)).toEqual(['2001'])
    expect((await read.findPage(2, 2)).total).toBe('3')
  })

  test('pageSize 的三种「不限」（-1 / 0 / 2147483647）都回全量，total 是真实行数', async () => {
    const { read } = await harness()
    for (const pageSize of [-1, 0, 2147483647]) {
      const page = await read.findPage(1, pageSize)
      expect(idsOf(page.list)).toEqual(['2003', '2002', '2001'])
      expect(page.total).toBe('3')
    }
  })

  test('`pageNo < 1` **先于** `pageSize < -1`：`{-2, 0}` 是空页而不是 400', async () => {
    const { read } = await harness()
    // 182 实测 `?pageNo=0&pageSize=-2` → `{list: [], total: "0"}`；
    // 而 `?pageSize=-2` 单独是 400。分支顺序写反就会把前者变成 400
    // （`tenant-probe21/46.py`）。
    expect(await read.findPage(0, -2)).toEqual({ list: [], total: '0' })
    expect(await read.findPage(-1, 10)).toEqual({ list: [], total: '0' })
  })

  test('`pageSize < -1`（其余分支）是 400；文案是唯一的有意偏离', async () => {
    const { read } = await harness()
    // JVM 回 Jimmer 内部的英文 `offset is too big`，TS 统一成中文 400，
    // 与角色、部门、字典、岗位、runtime CRUD 的既有口径一致（台账已记账）。
    await expectValidationError(read.findPage(1, -2), '分页范围非法')
  })

  test('越界页回空列表但 total 仍要真实（前端拿它算总页数）', async () => {
    const { read } = await harness()
    expect(await read.findPage(99, 10)).toEqual({ list: [], total: '3' })
  })

  test('page 与六个别名共用条件：`?status=1` 两边都是两行', async () => {
    const { read } = await harness()
    expect(idsOf((await read.findPage(1, 10, { status: ['1'] })).list)).toEqual(['2003', '2001'])
    expect(idsOf(await read.findSimpleList({ status: ['1'] }))).toEqual(['2001', '2003'])
  })
})

describe('响应形状：键序、null 即缺键、字典翻译', () => {
  test('正常行键序 = `id, createTime, updateTime, accountCount, contactMobile, contactName, expireTime, name, status, websites, contactUser, tenantPackage, contactUserId, tenantPackageId, status_dictText`', async () => {
    const { read } = await harness()
    const [view] = await read.findSimpleList({ name: ['北玻'] })
    // 顺序来自「`allScalarFields()` 按属性名字母序 + 关联按名字字母序 +
    // `<name>Id` + 字典翻译收尾」，182 逐字节（`tenant-probe20/21.py`）。
    expect(Object.keys(asRecord(view))).toEqual([
      'id', 'createTime', 'updateTime', 'accountCount', 'contactMobile', 'contactName',
      'expireTime', 'name', 'status', 'websites', 'contactUser', 'tenantPackage',
      'contactUserId', 'tenantPackageId', 'status_dictText',
    ])
    expect(view).toEqual({
      id: '2001',
      createTime: '2021-01-05 17:03:47',
      updateTime: '2025-08-19 05:18:41',
      accountCount: 30,
      contactMobile: '15601691311',
      contactName: '探针联系人',
      expireTime: '2099-02-19 17:14:16',
      name: '天津北玻',
      status: 1,
      websites: ['conflict.test', 'shared.test', 'probe.example.test'],
      contactUser: {
        id: '2',
        createTime: '2026-11-21 21:08:11',
        updateTime: '2026-11-20 09:08:07',
        avatar: 'https://a.test/a.png',
        detailAddress: '天津北玻 3 号',
        email: 'leaf105@example.test',
        entryDate: '2024-03-04',
        idCard: '110101199001011234',
        loginDate: '2026-11-20 09:08:07',
        loginIp: '10.0.0.9',
        mobile: '15601691300',
        nation: '汉族',
        nativePlace: '天津',
        nickname: '测试部门用户',
        realname: '张三',
        remark: '备注',
        sex: '1',
        status: 1,
        tenantId: '2002',
        userType: 2,
        username: 'leaf105',
        workNo: 'W0001',
        sex_dictText: '男',
        status_dictText: '开启',
      },
      tenantPackage: {
        id: '111',
        createTime: '2022-02-22 00:54:00',
        updateTime: '2025-09-06 20:52:25',
        name: '普通套餐',
        remark: '小功能',
        status: 0,
        menuIds: expect.any(Array),
        status_dictText: '关闭',
      },
      contactUserId: '2',
      tenantPackageId: '111',
      status_dictText: '开启',
    } satisfies TenantView)
  })

  test('可空标量全 NULL 的行只有 8 个键；`status_dictText` 查不到取值时**整个键消失**', async () => {
    const { read } = await harness()
    const [view] = await read.findSimpleList({ name: ['水处理厂'] })
    // `status = 9` 在 `common_status` 里没有这个值 → JVM 不写 `status_dictText`
    // （不是空串，与 `/system/post` 相反）。`expire_time` / `account_count` /
    // `contact_*` 全 NULL → 各自键缺失（`tenant-probe20.py`）。
    expect(Object.keys(asRecord(view))).toEqual([
      'id', 'createTime', 'updateTime', 'name', 'status', 'websites',
      'contactUser', 'tenantPackage', 'contactUserId', 'tenantPackageId',
    ])
    expect(Object.hasOwn(asRecord(view), 'status_dictText')).toBe(false)
  })

  test('`websites` 是 `[]` 时键**在**、值是空数组；坏 JSON 时键消失', async () => {
    const { db, read } = await harness()
    const [empty] = await read.findSimpleList({ name: ['空站点租户'] })
    expect(Object.hasOwn(asRecord(empty), 'websites')).toBe(true)
    expect(empty?.websites).toEqual([])

    // 坏 JSON 折成「键消失」，不折成 `[]`：两者在前端是两种故障
    // （「没配站点」vs「这行数据坏了」）。
    await query(db, "UPDATE system_tenant SET websites = 'not-json' WHERE id = 2003")
    const [broken] = await read.findSimpleList({ name: ['空站点租户'] })
    expect(Object.hasOwn(asRecord(broken), 'websites')).toBe(false)

    // 库里有存量 `[1]`（数字）时读成 `["1"]`（JVM 的 `List<String>` 同样强转）。
    await query(db, 'UPDATE system_tenant SET websites = \'[1]\' WHERE id = 2003')
    const [numeric] = await read.findSimpleList({ name: ['空站点租户'] })
    expect(numeric?.websites).toEqual(['1'])
  })

  test('外键悬空：`contactUser` 键消失、`contactUserId` 是 `null`（不是缺失）', async () => {
    const { read } = await harness()
    const [view] = await read.findSimpleList({ name: ['空站点租户'] })
    expect(Object.hasOwn(asRecord(view), 'contactUser')).toBe(false)
    expect(Object.hasOwn(asRecord(view), 'tenantPackage')).toBe(false)
    // `contactUserId` / `tenantPackageId` **恒在**、可为 `null`：它们是
    // `AssociationIdPropertyWriter` 的出口，取的是关联对象的 id。
    expect(Object.hasOwn(asRecord(view), 'contactUserId')).toBe(true)
    expect(view?.contactUserId).toBeNull()
    expect(Object.hasOwn(asRecord(view), 'tenantPackageId')).toBe(true)
    expect(view?.tenantPackageId).toBeNull()
  })

  test('`updater` / `creator` 从不出现（契约 `fetchPaths` 是空数组）', async () => {
    const { read } = await harness()
    const [view] = await read.findSimpleList()
    for (const key of ['updater', 'creator', 'updaterId', 'creatorId']) {
      expect(Object.hasOwn(asRecord(view), key)).toBe(false)
    }
  })

  test('`entryDate` 是纯日期 `2024-03-04`（不补 `00:00:00`）', async () => {
    const { read } = await harness()
    const [view] = await read.findSimpleList({ name: ['北玻'] })
    expect(view?.contactUser?.entryDate).toBe('2024-03-04')
  })

  test('联系人两个字典键：`sex` 来自**静态目录**（库里 0 行 `system_user_sex`）', async () => {
    const { db, read } = await harness()
    // 夹具照抄真库状态：`system_dict_data` 里 `system_user_sex` **一行都没有**
    // （`tenant-probe16.py`）。`男` 只能来自 `DictionaryCatalog.kt` 的硬编码，
    // 静态兜底一旦被删这一条立刻变红。
    const count = await query<{ n: unknown }>(
      db,
      "SELECT count(*) AS n FROM system_dict_data WHERE dict_type = 'system_user_sex'",
    )
    expect(Number(count.rows[0]?.n)).toBe(0)
    const [view] = await read.findSimpleList({ name: ['北玻'] })
    expect(view?.contactUser?.sex_dictText).toBe('男')
  })

  test('字典是「库覆盖静态」：改了库里的中文立刻反映', async () => {
    const { db, read } = await harness()
    await query(db, "UPDATE system_dict_data SET label = '停用' WHERE value = '0'")
    const [view] = await read.findSimpleList({ name: ['北玻'] })
    expect(view?.tenantPackage?.status_dictText).toBe('停用')
  })

  test('字典的 `deleted = 1` 行不参与翻译', async () => {
    const { db, read } = await harness()
    // 逻辑删除的判据是**精确等于 0**（`deleted = 0`），不是 `<> 1`：
    // 照抄 Kotlin 侧既有条件。
    await query(db, "UPDATE system_dict_data SET deleted = 1 WHERE value = '1'")
    const [view] = await read.findSimpleList({ name: ['北玻'] })
    // `common_status` 的 `1` 被删掉之后只剩静态目录兜底 —— 仍然是「开启」。
    expect(view?.status_dictText).toBe('开启')
    // 但业务里对 `common_status` 真的删干净时（静态目录仍给值），这条行为不变；
    // 删除只在库里生效，静态目录兜住。用一个静态目录里**没有**的字典验证 deleted：
    await query(db, "DELETE FROM system_dict_data WHERE dict_type = 'system_user_sex'")
    await insertDictData(db, 8100000000028, 'system_user_sex', '雄性', '1')
    await query(db, "UPDATE system_dict_data SET deleted = 1 WHERE id = 8100000000028")
    const [after] = await read.findSimpleList({ name: ['北玻'] })
    // 库里被逻辑删除 → 回退到静态目录的「男」，不是「雄性」。
    expect(after?.contactUser?.sex_dictText).toBe('男')
  })

  test('`tenantPackage.menuIds` 是**字符串数组**（`Long → String` 序列化器）', async () => {
    const { read } = await harness()
    const [view] = await read.findSimpleList({ name: ['北玻'] })
    const menuIds = view?.tenantPackage?.menuIds
    expect(menuIds?.[0]).toBe('1')
    expect(typeof menuIds?.[0]).toBe('string')
    // 真种子那串是 257 个编号，首尾照抄迁移。
    expect(menuIds).toHaveLength(257)
    expect(menuIds?.slice(0, 3)).toEqual(['1', '2', '5'])
    expect(menuIds?.slice(-1)).toEqual(['2559'])
  })
})

describe('get 与 POST list-by-condition', () => {
  test('`get?id=` 找不到回 null（不是 404、不是空对象）', async () => {
    const { read } = await harness()
    expect(await read.findOne('999')).toBeNull()
    expect((await read.findOne('2001'))?.name).toBe('天津北玻')
  })

  test('list-by-condition 空条件 = 全量 + id DESC（与 simple-list 的物理序相反）', async () => {
    const { read } = await harness()
    // 182 实测空体 / `{}` / `null` 三种输入逐字节相同，都是 id DESC
    // （`tenant-probe45.py`）。
    expect(idsOf(await read.findListByCondition({}))).toEqual(['2003', '2002', '2001'])
  })

  test('`contactUserId` / `tenantPackageId` 在 list-by-condition 上**不参与过滤**', async () => {
    const { read } = await harness()
    // 这两个是 id 视图，`supportsEntityCondition()` 跳过它们 —— 形状合法就什么都不做。
    // 182 实测 `{"contactUserId":2}` 回全量（`tenant-probe17/45.py`）。
    expect(idsOf(await read.findListByCondition({ contactUserId: 2 }))).toHaveLength(3)
    expect(idsOf(await read.findListByCondition({ contactUserId: 0 }))).toHaveLength(3)
    expect(idsOf(await read.findListByCondition({ contactUserId: null }))).toHaveLength(3)
    expect(idsOf(await read.findListByCondition({ tenantPackageId: 2 }))).toHaveLength(3)
    // 但**形状错了仍然 400**：`""` 走 Jackson 的 `Long` 强转失败。
    await expectValidationError(
      read.findListByCondition({ contactUserId: '' }),
      '请求参数 contactUserId 格式错误',
    )
  })

  test('`websites` 是有序、含重复的等值（不是集合）', async () => {
    const { read } = await harness()
    const original = ['conflict.test', 'shared.test', 'probe.example.test']
    expect(idsOf(await read.findListByCondition({ websites: original }))).toEqual(['2001'])
    // 顺序打乱 → 0 行（`List` 不是 `Set`）。
    expect(await read.findListByCondition({
      websites: ['shared.test', 'conflict.test', 'probe.example.test'],
    })).toEqual([])
    // 多一个 / 少一个 / 重复一个 → 0 行。
    expect(await read.findListByCondition({ websites: [...original, 'x'] })).toEqual([])
    expect(await read.findListByCondition({ websites: original.slice(1) })).toEqual([])
    expect(await read.findListByCondition({
      websites: ['conflict.test', 'conflict.test', 'shared.test', 'probe.example.test'],
    })).toEqual([])
    // `[]` 命中库里 `[]` 那一行；`null` 不过滤。
    expect(idsOf(await read.findListByCondition({ websites: [] }))).toEqual(['2003'])
    expect(idsOf(await read.findListByCondition({ websites: null }))).toHaveLength(3)
  })

  test('`websites` 的元素强转：数字取 token 原文、布尔取 `true`/`false`、`null` 保留', async () => {
    const { db, read } = await harness()
    await query(db, "UPDATE system_tenant SET websites = '[\"1\",\"true\",\"a\"]' WHERE id = 2003")
    // 数字 `1` → token 原文 `"1"`，命中库里 `["1",…]`。
    expect(idsOf(await read.findListByCondition({ websites: [1, 'true', 'a'] }))).toEqual(['2003'])
    // 布尔 `true` → `"true"`。
    expect(idsOf(await read.findListByCondition({ websites: ['1', true, 'a'] }))).toEqual(['2003'])
    // `null` 元素：库里 `[null]` 能被 `[null]` 命中。
    await query(db, "UPDATE system_tenant SET websites = '[null]' WHERE id = 2003")
    expect(idsOf(await read.findListByCondition({ websites: [null] }))).toEqual(['2003'])
    // 对象 / 嵌套数组 → 400（`ArrayList<String>` 起不了）。
    await expectValidationError(
      read.findListByCondition({ websites: [{ a: 1 }] }),
      '请求参数 websites 格式错误',
    )
    await expectValidationError(
      read.findListByCondition({ websites: [['a']] }),
      '请求参数 websites 格式错误',
    )
  })

  test('字符串条件在 list-by-condition 上是 ilike（不 trim）', async () => {
    const { read } = await harness()
    expect(idsOf(await read.findListByCondition({ name: '北玻' }))).toEqual(['2001'])
    expect(idsOf(await read.findListByCondition({ name: '水处' }))).toEqual(['2002'])
    // 不 trim：`"北玻 "` 里有尾随空格 → 0 行。
    expect(await read.findListByCondition({ name: '北玻 ' })).toEqual([])
  })

  test('`expireTime` 的 SMART 钳位与 ISO 严格两条分支**不是**同一套判据', async () => {
    const { db, read } = await harness()
    // 三行钳位用例（`tenant-probe27/29/49.py` 的夹具）：
    //   2023-02-28 10:00:00 / 2023-03-01 10:00:00 / 2023-03-01 00:00:00
    await insertTenant(db, { id: 2111, name: '钳-0228', status: 1, websites: '[]', expireTime: '2023-02-28 10:00:00' })
    await insertTenant(db, { id: 2112, name: '钳-0301', status: 1, websites: '[]', expireTime: '2023-03-01 10:00:00' })
    await insertTenant(db, { id: 2113, name: '钳-零点', status: 1, websites: '[]', expireTime: '2023-03-01 00:00:00' })

    // 平台格式（空格分隔）：SMART，越界日钳到月末。
    expect(idsOf(await read.findSimpleList({ expireTime: ['2023-02-31 10:00:00'] }))).toEqual(['2111'])
    expect(idsOf(await read.findSimpleList({ expireTime: ['2023-02-29 10:00:00'] }))).toEqual(['2111'])
    // `24:00:00` 进次日 0 点，且**先钳位再进位**（`02-31` → `02-28` → `03-01`）。
    expect(idsOf(await read.findSimpleList({ expireTime: ['2023-02-28 24:00:00'] }))).toEqual(['2113'])
    expect(idsOf(await read.findSimpleList({ expireTime: ['2023-02-31 24:00:00'] }))).toEqual(['2113'])
    // ISO 分支（`T` / `t`）走 strict：越界日期与 24 时都是 400。
    await expectValidationError(
      read.findSimpleList({ expireTime: ['2023-02-29T10:00:00'] }),
      '请求参数 expireTime 格式错误',
    )
    await expectValidationError(
      read.findSimpleList({ expireTime: ['2023-02-28T24:00:00'] }),
      '请求参数 expireTime 格式错误',
    )
    // 越界到「不可能」的输入也是 400。
    for (const invalid of [
      '2023-02-28 25:00:00', '2023-02-28 23:60:00', '2023-02-28 24:00:01',
      '2023-12-32 10:00:00', '2023-00-01 10:00:00', '2023-13-01 10:00:00',
      '0000-01-01 10:00:00', '2023-02-28 10:00', '2023-02-28 10:00:00.0',
      '2023-02-28T10:00:00.0000000000',
    ]) {
      await expectValidationError(
        read.findSimpleList({ expireTime: [invalid] }),
        '请求参数 expireTime 格式错误',
      )
    }
    // ISO 省秒按 0；尾点等于不带小数；9 位小数**截断到微秒**后等于整秒。
    expect(idsOf(await read.findSimpleList({ expireTime: ['2023-02-28T10:00'] }))).toEqual(['2111'])
    expect(idsOf(await read.findSimpleList({ expireTime: ['2023-02-28T10:00:00.'] }))).toEqual(['2111'])
    expect(idsOf(await read.findSimpleList({ expireTime: ['2023-02-28T10:00:00.000000001'] }))).toEqual(['2111'])
  })
})

describe('tenant-package：page 的 remark 是 EQ，list-by-condition 是 ilike', () => {
  test('`page?remark=` 精确相等；`list-by-condition` 是两侧加 `%`', async () => {
    const { packages } = await harness()
    // 契约 `queryFields` 里 `remark` 是 `EQ`（`{"propertyName":"remark","operator":"EQ"}`）。
    // 182 实测 `page?remark=小功` → 0 行、`page?remark=小功能` → 1 行；
    // 而 `{"remark":"小功"}` → 1 行（`tenant-probe12/22/46.py`）。
    expect((await packages.findPage(1, 10, { remark: ['小功'] })).list).toEqual([])
    expect((await packages.findPage(1, 10, { remark: ['小功能'] })).list.map((v) => v.id)).toEqual(['111'])
    expect((await packages.findListByCondition({ remark: '小功' })).map((v) => v.id))
      .toEqual(['113', '111'])
  })

  test('套餐键序 = `id, createTime, updateTime, name, remark, status, menuIds, status_dictText`', async () => {
    const { packages } = await harness()
    const [view] = await packages.findSimpleList({ name: ['普通套餐'] })
    // `menuIds` **排在 `status` 之后**，不是字母序位置（`@Serialized` 属性在 Jimmer
    // 里排在普通标量之后；`tenant-probe21.py`）。
    expect(Object.keys(asRecord(view))).toEqual([
      'id', 'createTime', 'updateTime', 'name', 'remark', 'status', 'menuIds', 'status_dictText',
    ])
    expect(view?.menuIds?.[0]).toBe('1')
  })

  test('`menuIds` 在 list-by-condition 上是有序、含重复的等值', async () => {
    const { packages } = await harness()
    expect((await packages.findListByCondition({ menuIds: [1, 2] })).map((v) => v.id)).toEqual(['113'])
    // 字符串元素按 `Long` 强转：`["1","2"]` 同样命中。
    expect((await packages.findListByCondition({ menuIds: ['1', '2'] })).map((v) => v.id)).toEqual(['113'])
    // 顺序打乱 → 0 行（`List` 不是 `Set`），这是「集合 vs 有序列表」的分水岭。
    expect(await packages.findListByCondition({ menuIds: [2, 1] })).toEqual([])
    // `[1.0, 2]` 与 `[1, 2]` 同值（sql.js 侧数字按 sqlite 的 `CAST` 归一）。
    expect((await packages.findListByCondition({ menuIds: [1.0, 2] })).map((v) => v.id)).toEqual(['113'])
    // `[]` 命中库里 `[]` 那一行。
    expect((await packages.findListByCondition({ menuIds: [] })).map((v) => v.id)).toEqual(['112'])
    // `null` 元素不是 400：Jackson 把 `null` 塞进 `List<Long>`，于是与任何真实行都不等
    // —— 回 0 行而不是报错（182 实测 `{"menuIds":[null]}` → 0 行）。
    expect(await packages.findListByCondition({ menuIds: [null] })).toEqual([]);
    // 其余非法元素一律 400。
    for (const element of ['', true, { a: 1 }, [], 9223372036854776000]) {
      await expectValidationError(
        packages.findListByCondition({ menuIds: [element] }),
        '请求参数 menuIds 格式错误',
      )
    }
  })

  test('`get` / `page` / 六别名共用同一份套餐投影', async () => {
    const { packages } = await harness()
    expect((await packages.findOne('111'))?.name).toBe('普通套餐')
    expect(await packages.findOne('999')).toBeNull()
    expect((await packages.findPage(1, 10)).total).toBe('3')
    expect((await packages.findPage(1, 10)).list.map((v) => v.id)).toEqual(['113', '112', '111'])
    // 六别名**没有 ORDER BY**：物理序。
    expect((await packages.findSimpleList()).map((v) => v.id)).toEqual(['111', '112', '113'])
  })

  test('`menuIds` 为 `null` 时键消失；`[]` 时键在', async () => {
    const { db, packages } = await harness()
    await insertPackage(db, {
      id: 114, name: '无菜单', status: 1, remark: null, menuIds: null,
    })
    const [view] = await packages.findSimpleList({ name: ['无菜单'] })
    expect(Object.hasOwn(asRecord(view), 'menuIds')).toBe(false)
    const [empty] = await packages.findSimpleList({ name: ['空菜单套餐'] })
    expect(Object.hasOwn(asRecord(empty), 'menuIds')).toBe(true)
    expect((empty as TenantPackageView).menuIds).toEqual([])
  })
})
