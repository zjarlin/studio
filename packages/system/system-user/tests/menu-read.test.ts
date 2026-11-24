import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/grm-db/backend'
import { query, type DatabaseHandle } from './support/grm.ts'
import { isPlatformError } from '@zjarlin/platform-http/shared'
import { MenuReadService, type MenuNodeView } from '../backend/index.ts'
import { insertMenu, openSqlite } from './support/database.ts'

/**
 * 菜单读侧的**真 sql.js 库**测试。
 *
 * 为什么不记录 SQL：这一层的价值全在**形状**上 —— 哪些键在 `null` 时整个消失、
 * `parentId` 是否恒在、`visible` 是否被还原成布尔、编号有没有经过
 * `Number` 而丢精度。记录式假库只会把 SQL 文本抄一遍再断言它等于自己，
 * 上面四个缺陷一个都拦不住。
 *
 * `route.test.ts` 证明「协议怎么翻成语义」，`hierarchy.test.ts` 证明纯逻辑，
 * 这一份证明「库里的行怎么变成响应体」。三份的分工是刻意的：
 * 改 SQL 只该让这一份变红。
 */

const opened: DatabaseHandle[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

/** 开一套真库 + 真 service。 */
async function harness(): Promise<{ readonly db: Db; readonly read: MenuReadService }> {
  const handle = await openSqlite()
  opened.push(handle)
  return { db: handle.db, read: new MenuReadService(handle.db) }
}

/**
 * 把视图当成「任意键的字典」看。
 *
 * 需要它是因为本组用例断言的是**键存不存在**（`'path' in row`），而 `MenuView`
 * 是一份显式接口、没有索引签名 —— 直接 `as Record<string, unknown>` 会被 tsc
 * 判成「两侧类型没有足够重叠」。先过 `unknown` 是这类检查唯一诚实的写法：
 * 我们要的正是「丢掉静态形状，按运行时对象看」。
 */
function asRecord(view: object | undefined): Record<string, unknown> {
  return view as unknown as Record<string, unknown>
}

/**
 * 断言校验类错误：只比 `kind` 与文案。
 *
 * 入参是**已经调用的 Promise**，不是 thunk：这里的被测方法都是
 * `async`，调用即开始执行，写 thunk 只会在断言里多一层 `fn is not a function`
 * （第一版就是这么错的 —— 断言函数自己红了，看起来像被测代码的问题）。
 */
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

describe('完整形状', () => {
  test('值为 null 的列整个不出现，但 parentId 恒在', async () => {
    const { db, read } = await harness()
    // 只填必填列：其余八列（component / path / icon / permission / visible /
    // keepAlive / alwaysShow / componentName）在库里都是 null。
    await insertMenu(db, { id: 1, name: '设备', type: 1, sort: 1 })

    const [view] = await read.findList({ name: null })
    expect(view).toBeDefined()
    const record = asRecord(view)
    // 键必须**不存在**，不是 `null`：JVM 的 `NON_NULL` 序列化让键整个消失，
    // 前端 `v-if="row.path"` 依赖这一条。写成 `path: null` 会让
    // `'path' in row` 为真，某些判空写法就此走错分支。
    for (const absent of [
      'component', 'componentName', 'path', 'icon',
      'permission', 'visible', 'keepAlive', 'alwaysShow', 'parent',
      // `list` 的行是纯标量：JVM 侧不回 `children`，也不回 `childrenIds`。
      // 带上 `children: []` 会让「先取 list 再自己拼树」的旧代码以为树已拼好。
      'children', 'childrenIds',
    ]) {
      expect(absent in record).toBe(false)
    }
    // `parentId` 是平铺标量列，恒在，值可以是 null。
    expect('parentId' in record).toBe(true)
    expect(record.parentId).toBeNull()
  })

  test('有值的列照常出现，且布尔列是 boolean 不是 0/1', async () => {
    const { db, read } = await harness()
    await insertMenu(db, {
      id: 1, name: '设备', type: 2, sort: 3,
      path: '/items', component: 'items/index', permission: 'system:items:query',
      visible: false,
    })

    const [view] = await read.findList({ name: null })
    const record = asRecord(view)
    expect(record.path).toBe('/items')
    expect(record.component).toBe('items/index')
    expect(record.permission).toBe('system:items:query')
    // sql.js 把 BOOLEAN 存成整数；读侧必须还原成 boolean，否则前端
    // `row.visible === false` 判不出来（0 与 false 在模板里表现不同）。
    expect(record.visible).toBe(false)
    expect(typeof record.visible).toBe('boolean')
  })

  test('键序与 JVM 逐字节一致：list 无 children，tree 把 children 夹在标量后', async () => {
    const { db, read } = await harness()
    // 两行都填满可选列：这样才能断言**完整**的键序。空列会消失（那是另一条用例），
    // 混在一起就分不清「键序错」和「null 列没省略」。
    await insertMenu(db, {
      id: 1, name: '根', type: 1, sort: 1,
      path: '/root', component: 'root/index', componentName: 'RootPage', icon: 'ep:home',
      permission: 'root:query', visible: true, keepAlive: true, alwaysShow: true,
    })
    await insertMenu(db, {
      id: 2, name: '子', type: 2, parentId: 1, sort: 1,
      path: '/root/child', component: 'root/child', componentName: 'ChildPage', icon: 'ep:list',
      permission: 'child:query', visible: true, keepAlive: false, alwaysShow: false,
    })

    // `list`：标量 + parentId，**没有** children。这套顺序照抄 JVM 的属性名序
    // （`JSON.stringify` 保序），比对脚本按字节比，键序漂了就是一次
    // 「看起来没错」的分叉。`status` / `status_dictText` 已随列一起消失。
    const [root] = await read.findList({ name: null })
    expect(Object.keys(root as object)).toEqual([
      'id', 'createTime', 'updateTime',
      'alwaysShow', 'component', 'componentName', 'icon', 'keepAlive', 'name', 'path', 'permission',
      'sort', 'type', 'visible',
      'parentId',
    ])

    // `tree`：`children` / `parentId` / `childrenIds` 夹在标量之后。
    // 在末尾补 `parentId` 会让它跑到 `children` 前面 —— 那正是这里要挡的写法。
    const tree = await read.findTree(null)
    expect(Object.keys(tree[0] as object)).toEqual([
      'id', 'createTime', 'updateTime',
      'alwaysShow', 'component', 'componentName', 'icon', 'keepAlive', 'name', 'path', 'permission',
      'sort', 'type', 'visible',
      'children', 'parentId', 'childrenIds',
    ])
    // 子节点多一个 `parent`（外键列有值），位置同样在 `children` 之前。
    const child = (tree[0]?.children as readonly MenuNodeView[])[0]
    expect(Object.keys(child as object)).toEqual([
      'id', 'createTime', 'updateTime',
      'alwaysShow', 'component', 'componentName', 'icon', 'keepAlive', 'name', 'path', 'permission',
      'sort', 'type', 'visible',
      'parent', 'children', 'parentId', 'childrenIds',
    ])
  })

  test('parent 看外键列，不校验父级行是否存在', async () => {
    const { db, read } = await harness()
    await insertMenu(db, { id: 1, name: '根', type: 1 })
    await insertMenu(db, { id: 2, name: '真子', parentId: 1 })
    // 父级 404 不存在（历史脏数据）：`parent` **仍然出现**，值是 '404'。
    await insertMenu(db, { id: 3, name: '孤儿', parentId: 404 })
    // `parent_id = 0` 同理回 `'0'` —— 真库里根本没有 id = 0 的行，
    // 但它照样回 `"parent": "0"`（182 上 12 行全是这样）。
    await insertMenu(db, { id: 4, name: '根写法', parentId: 0 })

    const views = await read.findList({ name: null })
    const byId = new Map(views.map((view) => [view.id, asRecord(view)]))
    expect(byId.get('2')?.parent).toBe('1')
    expect(byId.get('2')?.parentId).toBe('1')
    // 判据是「外键列有没有值」，不是「父级在不在表里」。之前的实现要求父级
    // 真实存在，在真库上会少回 12 行 `parent` —— 而这些正是「挂到 0 号根」的菜单。
    expect(byId.get('3')?.parent).toBe('404')
    expect(byId.get('3')?.parentId).toBe('404')
    expect(byId.get('4')?.parent).toBe('0')
    expect(byId.get('4')?.parentId).toBe('0')
    // 反方向：`parent_id IS NULL` 时 `parent` 整个键不出现。
    expect('parent' in (byId.get('1') as object)).toBe(false)
  })

  test('编号是精确的十进制字符串，不经过 Number', async () => {
    const { db, read } = await harness()
    // 真库里既有负的 `-277030977315324`，也有 `9000000000021`。
    // 后者虽在 2^53 以内，但读侧若走 `String(Number(...))` 就只是「碰巧」正确；
    // 真正要保证的是「SQL 里就 CAST 成 TEXT」，所以这里再从 `parent` 关联
    // 反向验证一次：父级编号必须与子行 `parentId` 逐字相等。
    await insertMenu(db, { id: -277030977315324, name: '负号根', type: 1 })
    await insertMenu(db, {
      id: 9000000000021, name: '超长编号子', parentId: -277030977315324,
    })

    const views = await read.findList({ name: null })
    const ids = views.map((view) => view.id)
    expect(ids).toEqual(['-277030977315324', '9000000000021'])
    for (const id of ids) {
      expect(typeof id).toBe('string')
    }
    // `parent` 与父行的 `id` 是同一个字符串，不是「数值相等」。
    expect(views[1]?.parent).toBe(views[0]?.id)
  })
})

describe('list 条件', () => {
  test('name 是模糊匹配，空白等于没给', async () => {
    const { db, read } = await harness()
    await insertMenu(db, { id: 1, name: '设备台账', sort: 1 })
    await insertMenu(db, { id: 2, name: '用户管理', sort: 2 })

    // 子串命中。
    expect((await read.findList({ name: '台账' })).map((v) => v.id)).toEqual(['1'])
    // `optionalTrim()?.let` —— 空白不是「搜空串」，而是没给条件。
    expect(await read.findList({ name: '   ' })).toHaveLength(2)
    expect(await read.findList({ name: '' })).toHaveLength(2)
  })

  test('name 里的 % 与 _ 就是 LIKE 通配符，不转义', async () => {
    const { db, read } = await harness()
    await insertMenu(db, { id: 1, name: '100%完成', sort: 1 })
    await insertMenu(db, { id: 2, name: '100完成', sort: 2 })

    // `%` / `_` **不转义**是既有行为，不是缺陷：`LIKE(ANYWHERE)` 会在两侧再各加
    // 一个 `%`，所以 `name=%` 等价于 `%%%` —— 命中一切。`system-foundation`
    // 的读侧在真库上实测过同一个结论（`keyword=%` 回全部 831 行），两边必须一致；
    // 这里若「顺手」加上转义，TS 就会与 JVM 对同一个搜索词给出不同结果。
    expect((await read.findList({ name: '%' })).map((view) => view.id))
      .toEqual(['1', '2'])
    expect((await read.findList({ name: '_' })).map((view) => view.id))
      .toEqual(['1', '2'])
    // 反斜杠是 `ESCAPE` 指定的转义符，`name=\%` 只命中字面含 `%` 的那行。
    expect((await read.findList({ name: '\\%' })).map((view) => view.id))
      .toEqual(['1'])
  })

  test('同 sort 时按 id 升序，兄弟节点顺序稳定', async () => {
    const { db, read } = await harness()
    // 编号刻意让字典序与数值序相反：CAST 之后 `ORDER BY id` 会按文本排，
    // 若排序子句漏了表限定，这里就会拿到 `['101', '9']`。
    await insertMenu(db, { id: 101, name: '甲', sort: 1 })
    await insertMenu(db, { id: 9, name: '乙', sort: 1 })
    const views = await read.findList({ name: null })
    expect(views.map((view) => view.id)).toEqual(['9', '101'])
    expect(views.map((view) => view.name)).toEqual(['乙', '甲'])
  })
})

describe('simple-list', () => {
  test('形状只有 id/name/parent/parentId，且不按 visible 过滤', async () => {
    const { db, read } = await harness()
    // 隐藏菜单（`visible = false`）也要出现：它是角色授权的数据源，
    // 藏起来就等于不能授权，改回可见时授权已经丢了。
    await insertMenu(db, { id: 1, name: '隐藏的', sort: 1, visible: false })
    await insertMenu(db, { id: 2, name: '子', parentId: 1, sort: 2 })

    const simple = await read.findSimpleList()
    expect(simple.map((view) => view.id)).toEqual(['1', '2'])
    // 形状是**精简**的：没有 createTime / 一堆可选列（菜单也已无 status）。
    expect(Object.keys(simple[0] as object).sort()).toEqual(['id', 'name', 'parentId'])
    // 子行的 parent 出现，值是父级编号。
    expect(Object.keys(simple[1] as object).sort()).toEqual(['id', 'name', 'parent', 'parentId'])
    expect(simple[1]?.parent).toBe('1')
  })

  test('父级是详情页时整支照样出现：授权数据源不剪枝', async () => {
    const { db, read } = await harness()
    // 判据只剩 `visible`（`status` 列已由迁移 `20261124.120000` 删除），而它
    // **只决定侧栏**、不决定授权范围。详情页（`visible = false`）及其子树都必须
    // 出现在授权数据源里：不出现就等于不能授权，用户改回菜单时授权已经丢了。
    //
    // 「父级不进侧栏、子项却挂在侧栏根上」这个顾虑由**侧栏**那一侧负责
    // （前端 `buildNavigation` 与 `system-auth` 的 `hasVisibleAncestors` 逐级往上查），不靠这里剪枝 ——
    // 在这里剪枝等于把两套判据重新揉成一个。
    await insertMenu(db, { id: 1, name: '菜单根', sort: 1 })
    await insertMenu(db, { id: 2, name: '菜单子', parentId: 1, sort: 2 })
    await insertMenu(db, { id: 3, name: '详情中间层', parentId: 1, sort: 3, visible: false })
    await insertMenu(db, { id: 4, name: '详情下的菜单', parentId: 3, sort: 4 })

    expect((await read.findSimpleList()).map((view) => view.id)).toEqual(['1', '2', '3', '4'])
  })
})

describe('tree 与 breadcrumb', () => {
  test('tree 带完整形状的 children，keyword 剪枝保留祖先', async () => {
    const { db, read } = await harness()
    await insertMenu(db, { id: 1, name: '基础设施', type: 1, sort: 1 })
    await insertMenu(db, { id: 2, name: '接口文档', type: 2, parentId: 1, sort: 1 })
    await insertMenu(db, { id: 3, name: '监控告警', type: 2, parentId: 1, sort: 2 })
    await insertMenu(db, { id: 4, name: '系统管理', type: 1, sort: 2 })

    const tree = await read.findTree(null)
    expect(tree.map((node) => node.name)).toEqual(['基础设施', '系统管理'])
    const children = tree[0]?.children as readonly MenuNodeView[]
    expect(children.map((node) => node.name)).toEqual(['接口文档', '监控告警'])
    // 子节点是**完整形状**，不是精简形状（`el-tree` 的 label 之外还要读图标、
    // 缓存位与 `childrenIds`）。
    // `childrenIds` 与 `children` 同时出现、同序，空也是 `[]`。
    // 少了这个键，前端的「展开时按需加载」会一直认为没有子节点。
    expect(tree[0]?.childrenIds).toEqual(['2', '3'])
    expect(children[0]?.childrenIds).toEqual([])
    expect('childrenIds' in (children[0] as object)).toBe(true)

    // 剪枝：只剩命中的那条链，兄弟子树不带上。
    const pruned = await read.findTree('接口')
    expect(pruned.map((node) => node.name)).toEqual(['基础设施'])
    expect((pruned[0]?.children as readonly MenuNodeView[]).map((node) => node.name))
      .toEqual(['接口文档'])
    // 剪枝后 `childrenIds` 也要跟着只剩存活的那一支。
    expect(pruned[0]?.childrenIds).toEqual(['2'])

    // 空白 keyword 等于没给。
    expect(await read.findTree('   ')).toHaveLength(2)
  })

  test('breadcrumb 从根到叶，children 清空，另有拼好的文案', async () => {
    const { db, read } = await harness()
    await insertMenu(db, { id: 1, name: '基础设施', type: 1, sort: 1 })
    await insertMenu(db, { id: 2, name: '接口文档', type: 2, parentId: 1, sort: 1 })
    await insertMenu(db, { id: 3, name: 'Swagger', type: 2, parentId: 2, sort: 1 })

    const breadcrumb = await read.findBreadcrumb('3')
    expect(breadcrumb.nodeId).toBe('3')
    expect(breadcrumb.nodes.map((node) => node.name)).toEqual(['基础设施', '接口文档', 'Swagger'])
    expect(breadcrumb.nodes.map((node) => node.children)).toEqual([[], [], []])
    // 面包屑节点同样带 `childrenIds`，一律空。
    expect(breadcrumb.nodes.map((node) => node.childrenIds)).toEqual([[], [], []])
    expect(breadcrumb.breadcrumbText).toBe('基础设施 / 接口文档 / Swagger')
  })

  test('breadcrumb 找不到节点是 400 文案', async () => {
    const { db, read } = await harness()
    await insertMenu(db, { id: 1, name: '甲' })
    await expectValidationError(read.findBreadcrumb('424242'), '树节点不存在: 424242')
  })
})
