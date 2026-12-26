import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { query, type DatabaseHandle } from './support/grm.ts'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  DeptReadService,
  type DeptBreadcrumb,
  type DeptPage,
  type DeptTreeNode,
  type DeptView,
} from '../backend/index.ts'
import { openDeptSqlite, seedDeptDatabase } from './support/dept.ts'

/**
 * `/system/dept` 读侧的**真 sql.js 库**测试。
 *
 * 为什么不记录 SQL：这一层的价值全在**形状**上 —— 三份不同的 `parent` 形状、
 * `null` 即缺键、`parentId` 与 `personInChargeId` 恒在、`status_dictText` 有没有
 * 真的查字典表、`leafFlag` 在 `tree` 上被覆写成什么。记录式假库只会把 SQL 文本
 * 抄一遍再断言它等于自己，上面五条一条都拦不住。
 *
 * 夹具直接照抄 182 真库的 12 行部门 + 1 行 admin（见 `support/dept.ts`），
 * 所以用例里出现的「10 行 / 9 行 / 3 行」与 JVM 探针上的数字是同一个口径。
 *
 * 分工：`route.test.ts` 证明「协议怎么翻成语义」，`dept-hierarchy.test.ts` 证明
 * 纯逻辑（分组、剪枝、成环），这一份证明「库里的行怎么变成响应体」。
 */

const opened: DatabaseHandle[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

async function harness(): Promise<{ readonly db: Db; readonly read: DeptReadService }> {
  const handle = await openDeptSqlite()
  opened.push(handle)
  const db = handle.db
  await seedDeptDatabase(db)
  return { db, read: new DeptReadService(db) }
}

/** 把视图当成「任意键的字典」看：本组用例断言的正是键**存不存在**。 */
function asRecord(view: object | undefined): Record<string, unknown> {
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

describe('list 一族（六个 SIMPLE_LIST 别名共用）', () => {
  test('键序与 JVM 逐字节一致，且 parent 是内联对象', async () => {
    const { read } = await harness()
    const rows = await read.findSimpleList()
    expect(rows).toHaveLength(12)
    // 六个别名在 Kotlin 上是同一份实现（`SIMPLE_LIST_PATHS` → `simpleList`），
    // 这里断言的是它**没有** ORDER BY 之外的任何分支：物理顺序就是插入顺序。
    expect(rows.map((row) => row.id)).toEqual([
      '100', '101', '102', '103', '104', '105', '106', '107', '108', '109', '112', '113',
    ])

    // 103 行：父级与负责人都在，是唯一能把三个关联出口一次摆出来的行。
    const node = rows.find((row) => row.id === '103') as DeptView
    expect(Object.keys(node)).toEqual([
      'id', 'createTime', 'updateTime', 'email', 'leafFlag', 'name', 'phone', 'sort',
      'status', 'tenantId',
      'parent', 'personInCharge', 'parentId', 'personInChargeId', 'status_dictText',
    ])
    // `parentId` / `personInChargeId` **恒在**（`AssociationIdPropertyWriter` 总写），
    // 值可以是 `null` —— 与其它可空列「null 即缺键」是两条规则。
    expect(node.parentId).toBe('101')
    expect(node.personInChargeId).toBe('1')
    expect(node.status_dictText).toBe('开启')
    // 父级是内联对象，且**不含**它自己的 parent / personInCharge。
    expect(node.parent).toEqual({
      id: '101',
      createTime: '2021-01-05 17:03:47',
      updateTime: '2026-11-13 19:54:00',
      email: 'ry@qq.com',
      leafFlag: false,
      name: '深圳总公司',
      phone: '15888888888',
      sort: 1,
      status: 1,
      tenantId: '2002',
      status_dictText: '开启',
    })
    expect('parent' in (node.parent as object)).toBe(false)
    // 负责人是 `SystemUser` 全标量减 `password`，null 即缺键。
    // 真库的 admin 只有 7 个键：其余列都是 null。
    expect(node.personInCharge).toEqual({
      id: '1',
      createTime: '2026-10-30 07:44:55',
      updateTime: '2026-11-11 06:00:45',
      nickname: '管理员',
      status: 1,
      tenantId: '2002',
      userType: 2,
      username: 'admin',
      status_dictText: '开启',
    })
  })

  test('parent_id=0 的根行：parent 键缺失、parentId 是 null', async () => {
    const { read } = await harness()
    const rows = await read.findSimpleList()
    const root = rows.find((row) => row.id === '100') as DeptView
    // 库里**没有** id = 0 的行，关联解析不到 → `parent` 整个键不出现。
    // 这与菜单读侧不同（那边 `parent_id = 0` 回 `"parent": "0"`），
    // 因为菜单的 `parent` 判据是「外键列有没有值」而不是「父级在不在表里」。
    expect('parent' in (root as object)).toBe(false)
    expect(root.parentId).toBeNull()
    // 但它的负责人存在，说明两个关联是各自独立判定的。
    expect(root.personInChargeId).toBe('1')
  })

  test('null 列整个不出现（email / phone / updateTime / tenantId / name / sort）', async () => {
    const { db, read } = await harness()
    // 造一行「除必填列全 null」的部门，覆盖所有可空列同时为空。
    await query(db, 
      `INSERT INTO system_dept
        (create_time, update_time, id, updater, creator, name, tenant_id, sort,
         parent_id, status, leader_user_id, phone, email, leaf_flag)
        VALUES ('2026-01-01 00:00:00', NULL, 999, NULL, NULL, NULL, NULL, NULL,
                NULL, 1, NULL, NULL, NULL, 1)`,
    )
    // `findSimpleList` 无 ORDER BY，物理顺序里 999 排在最后 —— 取这一行而不是第一行。
    const rows = await read.findSimpleList()
    const record = asRecord(rows.find((row) => row.id === '999'))
    for (const absent of ['updateTime', 'email', 'phone', 'name', 'sort', 'tenantId', 'parent', 'personInCharge']) {
      expect(absent in record).toBe(false)
    }
    // 必填列仍然在；两个 id 视图别名恒在且是 null。
    expect(Object.keys(record)).toEqual([
      'id', 'createTime', 'leafFlag', 'status', 'parentId', 'personInChargeId', 'status_dictText',
    ])
    expect(record.parentId).toBeNull()
    expect(record.personInChargeId).toBeNull()
  })

  test('status_dictText 查库翻译，不是写死常量', async () => {
    const { db, read } = await harness()
    // 112 / 113 是真库里 status=0 的两行，其余 10 行都是 1。
    const labelOf = async (id: string): Promise<string | undefined> =>
      (await read.findSimpleList()).find((row) => row.id === id)?.status_dictText
    expect(await labelOf('113')).toBe('关闭')
    expect(await labelOf('100')).toBe('开启')

    // 改了字典行的文案，列表标签要跟着变；写死 `{0: '关闭'}` 就会在这里红。
    await query(db, 
      `UPDATE system_dict_data SET label = ? WHERE dict_type = 'common_status' AND value = '0'`,
      ['停用'],
    )
    expect(await labelOf('113')).toBe('停用')
    expect(await labelOf('100')).toBe('开启')
  })

  test('字典里查不到的状态：status_dictText **整键消失**（不是空串）', async () => {
    // 252 实测：`status = 7` / `9` 的部门行在 `get` / `page` / `simple-list` /
    // `tree` / `breadcrumb` 五个形状里**都没有** `status_dictText` 这个键。
    // 写成 `?? ''` 会让这些行多出一个 `"status_dictText": ""` —— 前端
    // `v-if="row.status_dictText"` 的两条分支会走错（「查到了但文案为空」≠「不存在」）。
    const { db, read } = await harness()
    // 把 113 的 status 改成字典里没有的值（`common_status` 只有 0 / 1）。
    await query(db, `UPDATE system_dept SET status = 9 WHERE id = 113`)

    const simple = (await read.findSimpleList()).find((row) => row.id === '113') as DeptView
    expect('status_dictText' in (simple as object)).toBe(false)
    // 对照组：同一行仍带 `status`，说明消失的只是翻译那一位。
    expect(simple.status).toBe(9)

    const page = await read.findPage(1, 20)
    const paged = page.list.find((row) => row.id === '113') as DeptView
    expect('status_dictText' in (paged as object)).toBe(false)

    const one = (await read.findOne('113')) as DeptView
    expect('status_dictText' in (one as object)).toBe(false)

    // `tree` / `breadcrumb` 走另一条搬运路径（`withDeptChildren`），也要同判据。
    const flatten = (nodes: readonly DeptTreeNode[]): DeptTreeNode[] =>
      nodes.flatMap((node) => [node, ...flatten(node.children)])
    const treeNode = flatten(await read.findTree(null)).find((node) => node.id === '113')
    expect(treeNode).toBeDefined()
    expect('status_dictText' in (treeNode as object)).toBe(false)

    const crumb = await read.findBreadcrumb('113')
    const crumbNode = crumb.nodes.find((node) => node.id === '113')
    expect(crumbNode).toBeDefined()
    expect('status_dictText' in (crumbNode as object)).toBe(false)
  })

  test('personInCharge 里的 status_dictText 同一条判据：查不到就整键消失', async () => {
    // 负责人的形状是「`SystemUser` 全标量减 `password` + 字典翻译」，判据与部门行一致。
    const { db, read } = await harness()
    await query(db, `UPDATE system_users SET status = 9 WHERE id = 1`)
    const rows = await read.findSimpleList()
    const node = rows.find((row) => row.id === '103') as DeptView
    expect(node.personInCharge).toBeDefined()
    expect('status_dictText' in (node.personInCharge as object)).toBe(false)
    // 部门行自己的翻译还在（它俩各查各的 status，不是同一个值）。
    expect(node.status_dictText).toBe('开启')
  })

  test('租户过滤生效，且不影响其它租户的行', async () => {
    const { db, read } = await harness()
    await query(db, 
      `INSERT INTO system_dept
        (create_time, update_time, id, updater, creator, name, tenant_id, sort,
         parent_id, status, leader_user_id, phone, email, leaf_flag)
        VALUES ('2026-01-01 00:00:00', NULL, 900, 1, 1, '别的租户', 2001, 1,
                0, 1, NULL, NULL, NULL, 1)`,
    )
    expect((await read.findSimpleList({}, '2002')).map((row) => row.id)).toHaveLength(12)
    expect((await read.findSimpleList({}, '2001')).map((row) => row.id)).toEqual(['900'])
    expect(await read.findSimpleList({}, '9999')).toEqual([])
    // `null` 租户**不加**条件 —— 与 Kotlin `tenantCondition()` 的 `?: return null` 一致。
    expect((await read.findSimpleList({}, null)).map((row) => row.id)).toHaveLength(13)
  })
})

describe('page', () => {
  test('默认 pageNo=1 / pageSize=10，ORDER BY id DESC，total 是字符串', async () => {
    const { read } = await harness()
    const page = await read.findPage(1, 10)
    expect(page.total).toBe('12')
    expect(page.list).toHaveLength(10)
    expect(page.list.map((row) => row.id)).toEqual([
      '113', '112', '109', '108', '107', '106', '105', '104', '103', '102',
    ])
    expect(Object.keys(page)).toEqual(['list', 'total'])
  })

  test('pageSize ∈ {-1, 0, 2147483647} 都回全量且无视 pageNo', async () => {
    const { read } = await harness()
    for (const pageSize of [-1, 0, 2147483647]) {
      for (const pageNo of [-5, 0, 1, 2]) {
        const page = await read.findPage(pageNo, pageSize)
        expect(page.list).toHaveLength(12)
        expect(page.total).toBe('12')
      }
    }
    // `2147483646` 不是「不限」，就是普通分页 —— 差一才证明这判据是真的。
    const almost = await read.findPage(2, 2147483646)
    expect(almost.list).toEqual([])
    expect(almost.total).toBe('12')
  })

  test('pageNo<1（其余 pageSize）回空页且 total 是 "0"', async () => {
    const { read } = await harness()
    for (const pageNo of [0, -1, -3]) {
      const page = await read.findPage(pageNo, 2)
      expect(page.list).toEqual([])
      // Jimmer 的 `fetchPage(负索引, …)` 返回的总数就是 0，不是全表数。
      expect(page.total).toBe('0')
    }
  })

  test('pageSize<-1 且 pageNo>=1 是 400 分页范围非法（有意偏离 JVM 的 offset is too big）', async () => {
    const { read } = await harness()
    for (const pageSize of [-2, -5]) {
      await expectValidationError(read.findPage(1, pageSize), '分页范围非法')
    }
    // **顺序是契约**：`pageNo<1` 先于 `pageSize<-1` 判。真库实测
    // `pageSize=-2&pageNo=0` 回 `{list: [], total: "0"}` 不报错。
    const empty = await read.findPage(0, -2)
    expect(empty).toEqual({ list: [], total: '0' })
  })

  test('offset 越过总行数回空页，但 total 仍是真实总数', async () => {
    const { read } = await harness()
    const page = await read.findPage(13, 1)
    expect(page.list).toEqual([])
    // 前端拿 total 算总页数，回 "0" 会让翻页器显示 0 页。
    expect(page.total).toBe('12')
  })

  test('条件与分页同时生效', async () => {
    const { read } = await harness()
    const page = await read.findPage(2, 1, { status: ['0'] })
    expect(page.total).toBe('2')
    expect(page.list.map((row) => row.id)).toEqual(['112'])
  })

  test('行形状与 list 完全相同（含 parent 对象与 personInChargeId:null）', async () => {
    const { read } = await harness()
    // 第一页按 id DESC 取 10 行 = 102..113，所以拿 102：它有 parent 对象、
    // 没有负责人，正好覆盖「两种关联出口都参与形状对比」。
    const page = await read.findPage(1, 10)
    const list = await read.findSimpleList()
    const fromPage = page.list.find((row) => row.id === '102') as DeptView
    const fromList = list.find((row) => row.id === '102') as DeptView
    expect(fromPage).toEqual(fromList)
  })
})

describe('get', () => {
  test('有三条关联出口的行', async () => {
    const { read } = await harness()
    const view = (await read.findOne('103')) as DeptView
    expect(view.name).toBe('研发部门')
    expect(view.parentId).toBe('101')
    expect(view.personInChargeId).toBe('1')
  })

  test('不存在回 null（不是 404，也不是抛错）', async () => {
    const { read } = await harness()
    expect(await read.findOne('999999')).toBeNull()
    expect(await read.findOne('0')).toBeNull()
    expect(await read.findOne('1')).toBeNull()
  })

  test('租户不匹配同样回 null', async () => {
    const { read } = await harness()
    expect(await read.findOne('103', '2001')).toBeNull()
    expect(await read.findOne('103', '2002')).not.toBeNull()
  })
})

describe('条件参数（page / 六个别名共用 queryFields）', () => {
  test('email / phone 是 EQ 不是 LIKE', async () => {
    const { read } = await harness()
    expect(await read.findSimpleList({ email: ['ry@qq.com'] })).toHaveLength(10)
    // 部分串回 0 —— 这条把 EQ 与 LIKE 分开；写错运算符时『搜索框能搜到』会静默变宽。
    expect(await read.findSimpleList({ email: ['ry@qq'] })).toEqual([])
    expect(await read.findSimpleList({ email: ['RY@QQ.COM'] })).toEqual([])
    expect(await read.findSimpleList({ phone: ['15888888888'] })).toHaveLength(10)
    expect(await read.findSimpleList({ phone: ['1588888888'] })).toEqual([])
  })

  test('name 是 LIKE(ANYWHERE)，大小写不敏感且 % 与 _ 不转义', async () => {
    const { read } = await harness()
    expect(await read.findSimpleList({ name: ['部'] })).toHaveLength(9)
    // 通配符不转义：这两个都回全 12 行。转义等于换语义（用户搜 `_` 会突然搜不到）。
    expect(await read.findSimpleList({ name: ['%'] })).toHaveLength(12)
    expect(await read.findSimpleList({ name: ['_'] })).toHaveLength(12)
    // `部_` 命中 9 行：`_` 当通配符吃掉了后面那个字。
    expect(await read.findSimpleList({ name: ['部_'] })).toHaveLength(9)
  })

  test('parentId / personInChargeId 报的错误名是 id', async () => {
    const { read } = await harness()
    expect(await read.findSimpleList({ parentId: ['101'] })).toHaveLength(6)
    expect(await read.findSimpleList({ personInChargeId: ['1'] })).toHaveLength(4)
    // 文案是 `id` 而不是 `parentId`：Kotlin 的 `convertTo(prop)` 用目标属性名。
    // 抄错成 `parentId` 会让前端那条「按字段名高亮输入框」的逻辑失效。
    await expectValidationError(read.findSimpleList({ parentId: ['abc'] }), '请求参数 id 格式错误')
    await expectValidationError(
      read.findSimpleList({ personInChargeId: ['abc'] }),
      '请求参数 id 格式错误',
    )
  })

  test('status / sort / leafFlag 的类型与边界', async () => {
    const { read } = await harness()
    expect(await read.findSimpleList({ status: ['0'] })).toHaveLength(2)
    // `9` 回 0 行且不报错 —— 部门侧没有「只能是 0 或 1」那条业务校验。
    expect(await read.findSimpleList({ status: ['9'] })).toEqual([])
    expect(await read.findSimpleList({ sort: ['1'] })).toHaveLength(3)
    expect(await read.findSimpleList({ leafFlag: ['true'] })).toHaveLength(9)
    expect(await read.findSimpleList({ leafFlag: ['false'] })).toHaveLength(3)
    await expectValidationError(read.findSimpleList({ leafFlag: ['1'] }), '请求参数 leafFlag 格式错误')
    await expectValidationError(read.findSimpleList({ leafFlag: ['TRUE'] }), '请求参数 leafFlag 格式错误')
    await expectValidationError(read.findSimpleList({ status: ['abc'] }), '请求参数 status 格式错误')
  })

  test('values() 先 name 再 name[]，逗号切分、trim、丢空段、取第一个', async () => {
    const { read } = await harness()
    // 逗号切完只取第一个：`0,1` 等于 `0`。
    expect(await read.findSimpleList({ status: ['0,1'] })).toHaveLength(2)
    // 全空段 → 等于没给。
    expect(await read.findSimpleList({ status: [''] })).toHaveLength(12)
    expect(await read.findSimpleList({ status: [' '] })).toHaveLength(12)
    expect(await read.findSimpleList({ status: [','] })).toHaveLength(12)
    // 有值段参与：`,0` 与 `0,,` 都按 0。
    expect(await read.findSimpleList({ status: [',0'] })).toHaveLength(2)
    expect(await read.findSimpleList({ status: ['0,,'] })).toHaveLength(2)
    // `name[]` 是第二候选，`name` 存在时优先。
    expect(await read.findSimpleList({ 'status[]': ['0'] })).toHaveLength(2)
    expect(await read.findSimpleList({ status: ['1'], 'status[]': ['0'] })).toHaveLength(10)
    // trim 之后才转换：`%201%20` 合法。
    expect(await read.findSimpleList({ sort: [' 1 '] })).toHaveLength(3)
  })

  test('数值转换：+1 / 01 合法，1.0 与越 int32 是 400', async () => {
    const { read } = await harness()
    expect(await read.findSimpleList({ sort: ['+1'] })).toHaveLength(3)
    expect(await read.findSimpleList({ sort: ['01'] })).toHaveLength(3)
    await expectValidationError(read.findSimpleList({ sort: ['1.0'] }), '请求参数 sort 格式错误')
    await expectValidationError(
      read.findSimpleList({ sort: ['2147483648'] }),
      '请求参数 sort 格式错误',
    )
    // long 走 64 位：`9223372036854775807` 合法（回 0 行），多一位是格式错误。
    expect(await read.findSimpleList({ parentId: ['9223372036854775807'] })).toEqual([])
    await expectValidationError(
      read.findSimpleList({ parentId: ['9223372036854775808'] }),
      '请求参数 id 格式错误',
    )
  })

  test('错误优先级来自 queryFields 的顺序：sort 先于 status', async () => {
    const { read } = await harness()
    // 两个都非法时先报 `sort` —— 与参数的书写顺序无关，只与 `queryFields` 顺序有关。
    await expectValidationError(
      read.findSimpleList({ sort: ['abc'], status: ['abc'] }),
      '请求参数 sort 格式错误',
    )
    // `leafFlag` 在 `sort` 之前。
    await expectValidationError(
      read.findSimpleList({ leafFlag: ['x'], sort: ['abc'] }),
      '请求参数 leafFlag 格式错误',
    )
  })
})

describe('POST list-by-condition（buildCondition 路径）', () => {
  test('空条件回全表，ORDER BY id DESC', async () => {
    const { read } = await harness()
    expect((await read.findListByCondition({})).map((row) => row.id)).toEqual([
      '113', '112', '109', '108', '107', '106', '105', '104', '103', '102', '101', '100',
    ])
  })

  test('字符串属性一律 ilike（大小写不敏感），非字符串 eq', async () => {
    const { read } = await harness()
    // 与 GET 条件的 EQ 相反：`{"email":"RY@QQ"}` 回 10 行。
    expect(await read.findListByCondition({ email: 'RY@QQ' })).toHaveLength(10)
    expect(await read.findListByCondition({ email: '@' })).toHaveLength(10)
    expect(await read.findListByCondition({ name: '圳总' })).toHaveLength(1)
    expect(await read.findListByCondition({ status: 0 })).toHaveLength(2)
  })

  test('字符串条件不 trim：前后带空格就命中不到', async () => {
    const { read } = await harness()
    // 真库实测 `{"name":"部 "}` 回 0 行。`isBlank()` 只拦「全空白」，
    // 不是「trim 之后再匹配」—— trim 掉就变成「用户搜到了别的」。
    expect(await read.findListByCondition({ name: '部 ' })).toEqual([])
    expect(await read.findListByCondition({ name: '  部' })).toEqual([])
    // 全空白等于没提交。
    expect(await read.findListByCondition({ name: '   ' })).toHaveLength(12)
    expect(await read.findListByCondition({ email: '' })).toHaveLength(12)
  })

  test('createTime / updateTime 参与过滤，小数秒必须带上', async () => {
    const { read } = await harness()
    expect(await read.findListByCondition({ createTime: '2021-01-05 17:03:47' })).toHaveLength(10)
    expect(await read.findListByCondition({ createTime: '2021-01-05T17:03:47' })).toHaveLength(10)
    // 真库 `update_time` 是 `…19:54:00.004693`；秒级比不上。
    expect(await read.findListByCondition({ updateTime: '2026-11-13 19:54:00' })).toEqual([])
    // 平台格式（空格分隔）**不接受**小数秒，ISO 接受。
    await expectValidationError(
      read.findListByCondition({ createTime: '2021-01-05 17:03:47.0' }),
      '请求参数 createTime 格式错误',
    )
    expect(
      await read.findListByCondition({ updateTime: '2026-11-13T19:54:00.004693' }),
    ).toHaveLength(3)
    // `…:47.0` 归一成 `…:47`，与不带小数是同一时刻。
    expect(await read.findListByCondition({ createTime: '2021-01-05T17:03:47.0' })).toHaveLength(10)
  })

  test('parentId / personInChargeId 不起作用，但类型错误仍 400', async () => {
    const { read } = await harness()
    expect(await read.findListByCondition({ parentId: 101 })).toHaveLength(12)
    expect(await read.findListByCondition({ personInChargeId: 1 })).toHaveLength(12)
    await expectValidationError(
      read.findListByCondition({ parentId: 'abc' }),
      '请求参数 parentId 格式错误',
    )
  })

  test('关联与集合：对象/null 放行，裸标量交给平台 400', async () => {
    const { read } = await harness()
    for (const body of [
      { parent: { id: 101 } }, { parent: null }, { children: [] }, { children: [{}] },
      { childrenIds: [1] }, { childrenIds: [] }, { updater: { id: 1 } }, { creator: { id: 1 } },
      { depts: [] }, { deptName: 'x' }, { deleted: 0 },
    ]) {
      expect(await read.findListByCondition(body)).toHaveLength(12)
    }
    // 裸标量 / 数组不是合法形状：JVM 那边 Jackson 连构造都失败。
    await expectValidationError(
      read.findListByCondition({ parent: 101 }),
      '请求参数 parent 格式错误',
    )
    await expectValidationError(
      read.findListByCondition({ children: 'x' }),
      '请求参数 children 格式错误',
    )
  })

  test('Jackson 的标量强转：数字/布尔读成字符串、浮点截断、字符串 "null" 当没提交', async () => {
    const { read } = await harness()
    // `{"email":123}` → `%123%` → 0 行；`{"email":true}` → `%true%` → 0 行。
    expect(await read.findListByCondition({ email: 123 })).toEqual([])
    expect(await read.findListByCondition({ email: true })).toEqual([])
    // JSON 数字的浮点按截断：`100.9` → 100。
    expect((await read.findListByCondition({ id: 100.9 })).map((row) => row.id)).toEqual(['100'])
    expect(await read.findListByCondition({ sort: 1.99 })).toHaveLength(3)
    // 整型上的 `"null"`（大小写敏感、可带空白）等于没提交。
    expect(await read.findListByCondition({ status: 'null' })).toHaveLength(12)
    expect(await read.findListByCondition({ status: ' null ' })).toHaveLength(12)
    // 但字符串属性上 `"null"` 是字面量。
    expect(await read.findListByCondition({ email: 'null' })).toEqual([])
  })

  test('布尔强转：只认 true/True/TRUE 与 false/False/FALSE，整数值非零为真', async () => {
    const { read } = await harness()
    for (const value of ['true', 'True', 'TRUE', ' true ']) {
      expect(await read.findListByCondition({ leafFlag: value })).toHaveLength(9)
    }
    for (const value of ['false', 'False', 'FALSE']) {
      expect(await read.findListByCondition({ leafFlag: value })).toHaveLength(3)
    }
    expect(await read.findListByCondition({ leafFlag: 2 })).toHaveLength(9)
    expect(await read.findListByCondition({ leafFlag: -1 })).toHaveLength(9)
    expect(await read.findListByCondition({ leafFlag: 0 })).toHaveLength(3)
    await expectValidationError(
      read.findListByCondition({ leafFlag: 'tRue' }),
      '请求参数 leafFlag 格式错误',
    )
    // 浮点对布尔是 400，而不是像整型那样截断 —— 两者不是同一个 Jackson 开关。
    await expectValidationError(
      read.findListByCondition({ leafFlag: 1.5 }),
      '请求参数 leafFlag 格式错误',
    )
  })

  test('tenantId 参与过滤，但当前租户条件仍叠加', async () => {
    const { read } = await harness()
    expect(await read.findListByCondition({ tenantId: 2002 }, '2002')).toHaveLength(12)
    // 条件说 9999、租户说 2002 → 交集为空。
    expect(await read.findListByCondition({ tenantId: 9999 }, '2002')).toEqual([])
  })
})

describe('tree / breadcrumb（findAllBlocking + withChildren 路径）', () => {
  test('tree 节点键序与 JVM 一致，parent 是裸串', async () => {
    const { read } = await harness()
    const tree = await read.findTree(null)
    expect(tree).toHaveLength(1)
    const root = tree[0] as DeptTreeNode
    expect(Object.keys(root)).toEqual([
      'id', 'createTime', 'updateTime', 'email', 'leafFlag', 'name', 'phone', 'sort',
      'status', 'tenantId',
      'parent', 'children', 'parentId', 'childrenIds', 'status_dictText',
    ])
    // 与 `list` 不同：`parent` 是裸 id 字符串，`parent_id = 0` 也原样输出。
    expect(root.parent).toBe('0')
    expect(root.parentId).toBe('0')
    // `tree` 不带负责人。
    expect('personInCharge' in (root as object)).toBe(false)
    // 状态标签同样是查库翻译 —— 留空会让部门树的状态列显示成空白。
    expect(root.status_dictText).toBe('开启')
  })

  test('leafFlag 被覆写成 children.isEmpty()，不再读库里那一列', async () => {
    const { read } = await harness()
    const tree = await read.findTree(null)
    const root = tree[0] as DeptTreeNode
    // 库里的 100 是 leafFlag=false，这里也是 false —— 但它是因为**有**子节点。
    expect(root.leafFlag).toBe(false)
    const shenzhen = (root.children as readonly DeptTreeNode[])
      .find((node) => node.id === '101') as DeptTreeNode
    expect(shenzhen.leafFlag).toBe(false)
    const research = (shenzhen.children as readonly DeptTreeNode[])
      .find((node) => node.id === '103') as DeptTreeNode
    expect(research.leafFlag).toBe(true)
    expect(research.children).toEqual([])
    // `childrenIds` 是 `children` 的 id 视图，空也是 `[]`。
    expect(research.childrenIds).toEqual([])
    expect(shenzhen.childrenIds).toEqual(['103', '104', '105', '106', '107', '112'])
  })

  test('子节点按 sort ASC, id ASC 排（100 在 101 之前，112 在最后）', async () => {
    const { read } = await harness()
    const tree = await read.findTree(null)
    const shenzhen = (tree[0]?.children as readonly DeptTreeNode[])
      .find((node) => node.id === '101') as DeptTreeNode
    // `sort` 升序：103(1) 104(2) 105(3) 106(4) 107(5) 112(100)。
    expect(shenzhen.children.map((node) => node.id)).toEqual([
      '103', '104', '105', '106', '107', '112',
    ])
  })

  test('keyword 是剪枝不是过滤：命中的节点与它的祖先都保留', async () => {
    const { read } = await harness()
    const pruned = await read.findTree('研发')
    expect(pruned).toHaveLength(1)
    const root = pruned[0] as DeptTreeNode
    expect(root.id).toBe('100')
    const shenzhen = root.children[0] as DeptTreeNode
    expect(shenzhen.id).toBe('101')
    // 剪枝后 101 只剩一个子节点，所以它自己的 `leafFlag` 仍是 false。
    expect(shenzhen.leafFlag).toBe(false)
    expect(shenzhen.children.map((node) => node.id)).toEqual(['103'])
    // 103 是剪枝后唯一的叶子。
    expect((shenzhen.children[0] as DeptTreeNode).leafFlag).toBe(true)
  })

  test('keyword 空白等于没给，大小写不敏感，未命中回空数组', async () => {
    const { read } = await harness()
    expect(await read.findTree('')).toHaveLength(1)
    expect(await read.findTree('   ')).toHaveLength(1)
    expect(await read.findTree('ZZZ')).toEqual([])
    // `_` 是通配符？不 —— tree 的 keyword 走 `String.contains`，不是 SQL LIKE，
    // 所以 `部_` 命中不到任何名字（真库实测 0 个节点）。
    expect(await read.findTree('部_')).toEqual([])
    // 「部门」命中全部 6 个部门 → 三条链，全部 12 个节点都在。
    expect(await read.findTree('部门')).toHaveLength(1)
  })

  test('breadcrumb 的每个节点 leafFlag 都是 true（children 被清空）', async () => {
    const { read } = await harness()
    const crumb = await read.findBreadcrumb('113')
    expect(crumb.nodeId).toBe('113')
    expect(crumb.nodes.map((node) => node.name)).toEqual(['水处理厂', '长沙分公司', '支持部门'])
    // `withChildren(emptyList())` 让每个节点的 leafFlag 都被覆写成 true，
    // 即使 100 / 102 库里的 leaf_flag 都是 false。
    expect(crumb.nodes.map((node) => node.leafFlag)).toEqual([true, true, true])
    expect(crumb.nodes.map((node) => node.children)).toEqual([[], [], []])
    expect(crumb.nodes.map((node) => node.childrenIds)).toEqual([[], [], []])
    expect(crumb.breadcrumbText).toBe('水处理厂 / 长沙分公司 / 支持部门')
    // 根节点的 `parent` 是 `"0"`（不是 null）。
    expect(crumb.nodes[0]?.parent).toBe('0')
    expect(crumb.nodes[0]?.parentId).toBe('0')
    // 关闭状态的节点也要有标签。
    expect(crumb.nodes[2]?.status_dictText).toBe('关闭')
  })

  test('breadcrumb 的根节点只有它自己', async () => {
    const { read } = await harness()
    const crumb: DeptBreadcrumb = await read.findBreadcrumb('100')
    expect(crumb.nodes).toHaveLength(1)
    expect(crumb.nodes[0]?.leafFlag).toBe(true)
    expect(crumb.breadcrumbText).toBe('水处理厂')
  })

  test('breadcrumb 找不到节点抛 `树节点不存在: N`', async () => {
    const { read } = await harness()
    await expectValidationError(read.findBreadcrumb('1'), '树节点不存在: 1')
    await expectValidationError(read.findBreadcrumb('0'), '树节点不存在: 0')
  })

  test('tree / breadcrumb 同样受租户过滤', async () => {
    const { read } = await harness()
    expect(await read.findTree(null, '2001')).toEqual([])
    // 租户下没有这棵树 → 面包屑同样报不存在（不是空数组）。
    await expectValidationError(read.findBreadcrumb('113', '2001'), '树节点不存在: 113')
  })
})
