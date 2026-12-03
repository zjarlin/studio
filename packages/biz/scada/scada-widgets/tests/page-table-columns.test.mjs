// 数据表格的列级能力契约。钉住七件事（都只做纯计算，不挂 Vue）：
//   1. `selection` / `expand` 是功能列，不参与「按 key 取行字段」；
//   2. `sortable` 换出来的排序参数是后端认的 `orderBy` / `orderDirection`；
//   3. 取消排序 / 未声明可排序列不发排序参数（否则后端回「排序字段非法」）；
//   4. 内联开关的开关判定与禁用判据；
//   5. 行内动作按权限码过滤，没配权限码的动作一律显示；
//   6. 行内动作折叠阈值有界，且不丢动作；
//   7. 写路径的归一与提升：登记声明的写路径要能进到节点配置（读走登记、写走业务端点）。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  COLUMN_TYPES,
  MAX_INLINE_ACTIONS,
  columnKeyOf,
  descriptorFromResourceOption,
  filterActionsByPermission,
  isColumnSwitchDisabled,
  isColumnSwitchOn,
  nestRowsByParent,
  normalizeColumns,
  normalizeRows,
  normalizeSourceWritePath,
  resolveSortQuery,
  resolveColumns,
  resolvePageSource,
  splitRowActions,
  withMetaConfig
} from '../frontend/plugins/page-widgets/page-widgets.mjs'

test('列类型：只认 data / selection / expand 三种，脏值回落数据列', () => {
  assert.deepEqual([...COLUMN_TYPES], ['text', 'selection', 'expand'])
  const columns = normalizeColumns([
    { key: 'name', label: '名称', type: 'selection' },
    { key: 'detail', label: '详情', type: 'expand' },
    { key: 'state', label: '状态', type: 'switch' }
  ])
  assert.equal(columns[0].type, 'selection')
  assert.equal(columns[1].type, 'expand')
  // 未识别类型不当功能列：功能列没有 key 语义，误判会让整列取不到值。
  assert.equal(columns[2].type, undefined)
})

test('功能列不参与行归一化取值，数据列照旧', () => {
  const columns = normalizeColumns([
    { key: 'pick', label: '选', type: 'selection' },
    { key: 'name', label: '名称' }
  ])
  assert.equal(columnKeyOf(columns[0]), '')
  assert.equal(columnKeyOf(columns[1]), 'name')
  const rows = normalizeRows('device', [{ id: 1, name: '泵' }], columns, {})
  assert.equal(rows[0].name, '泵')
  // 功能列不会凭空写一个 `pick: undefined` 的字段进去。
  assert.equal('pick' in rows[0], false)
})

test('排序参数：只认声明了 sortable 的列，方向翻成人话', () => {
  const columns = normalizeColumns([
    { key: 'createTime', label: '创建时间', sortable: true },
    { key: 'name', label: '名称' }
  ])
  assert.deepEqual(resolveSortQuery('createTime', 'ascending', columns), {
    orderBy: 'createTime',
    orderDirection: 'asc'
  })
  assert.deepEqual(resolveSortQuery('createTime', 'descending', columns), {
    orderBy: 'createTime',
    orderDirection: 'desc'
  })
  // 未声明 sortable 的列：前端先拦住，不发出去换一条 400。
  assert.deepEqual(resolveSortQuery('name', 'ascending', columns), {})
  // 取消排序：后端默认顺序接管，不能发空的 orderBy。
  assert.deepEqual(resolveSortQuery('createTime', null, columns), {})
  assert.deepEqual(resolveSortQuery('', 'ascending', columns), {})
})

test('内联开关：只有等于 switchOn 才算开，脏值按关处理', () => {
  const column = { key: 'enabled', switchOn: '1', switchOff: '0' }
  assert.equal(isColumnSwitchOn(column, { enabled: 1 }), true)
  assert.equal(isColumnSwitchOn(column, { enabled: '1' }), true)
  assert.equal(isColumnSwitchOn(column, { enabled: '0' }), false)
  assert.equal(isColumnSwitchOn(column, { enabled: true }), true)
  // 认不出的值不能算「开」：那会把脏数据展示成已启用，用户点一下就把语义改了。
  assert.equal(isColumnSwitchOn(column, { enabled: 'ONLINE' }), false)
  assert.equal(isColumnSwitchOn(column, { enabled: '' }), false)
  assert.equal(isColumnSwitchOn(column, {}), false)
})

test('内联开关：开关取值可自定义，缺省按 1/0', () => {
  const columns = normalizeColumns([{ key: 'state', label: '状态', switchAction: 'toggle-state', switchOn: 'ON', switchOff: 'OFF' }])
  assert.equal(columns[0].switchAction, 'toggle-state')
  assert.equal(columns[0].switchOn, 'ON')
  assert.equal(columns[0].switchOff, 'OFF')
  assert.equal(isColumnSwitchOn(columns[0], { state: 'ON' }), true)

  const defaults = normalizeColumns([{ key: 'flag', label: '标记', switchAction: 'toggle-flag' }])
  assert.equal(defaults[0].switchOn, '1')
  assert.equal(defaults[0].switchOff, '0')
})

test('内联开关：没声明动作的列不渲染开关', () => {
  const columns = normalizeColumns([{ key: 'flag', label: '标记', switchOn: '1' }])
  // 开关无处提交就不是开关：没有 switchAction 时这三个键都不该出现。
  assert.equal('switchAction' in columns[0], false)
  assert.equal('switchOn' in columns[0], false)
})

test('内联开关：禁用判据字段为真即禁用', () => {
  const column = { key: 'enabled', switchOn: '1', switchOff: '0', switchDisabledFrom: 'archived' }
  assert.equal(isColumnSwitchDisabled(column, { archived: 1 }), true)
  assert.equal(isColumnSwitchDisabled(column, { archived: 'true' }), true)
  assert.equal(isColumnSwitchDisabled(column, { archived: 0 }), false)
  assert.equal(isColumnSwitchDisabled(column, { archived: '' }), false)
  assert.equal(isColumnSwitchDisabled(column, {}), false)
  // 没配判据字段：永远可点。
  assert.equal(isColumnSwitchDisabled({ key: 'enabled' }, { archived: 1 }), false)
})

test('树形行：父在本页则嵌套，父不在本页当根，不成环', () => {
  const rows = [
    { id: 1, parentId: null, name: '总公司' },
    { id: 2, parentId: 1, name: '分公司' },
    { id: 3, parentId: 2, name: '班组' },
    // 父在别的分页里：这一行必须仍然可见，否则整片数据消失。
    { id: 4, parentId: 999, name: '孤儿' },
    { id: 5, parentId: 5, name: '自引用' }
  ]
  const tree = nestRowsByParent(rows, 'id', 'parentId')
  assert.deepEqual(tree.map((row) => row.id), [1, 4, 5])
  assert.deepEqual(tree[0].children.map((row) => row.id), [2])
  assert.deepEqual(tree[0].children[0].children.map((row) => row.id), [3])
  // 入参不被改写：树是展示层的形态，改掉行对象会让「行」与「树」两套状态串味。
  assert.equal('children' in rows[0], false)
})

test('树形行：空列表与全根列表都原样返回', () => {
  assert.deepEqual(nestRowsByParent([], 'id', 'parentId'), [])
  assert.deepEqual(nestRowsByParent(undefined, 'id', 'parentId'), [])
  const flat = [{ id: 1 }, { id: 2 }]
  assert.deepEqual(nestRowsByParent(flat, 'id', 'parentId').map((row) => row.id), [1, 2])
})

test('行内动作按权限码过滤：没配权限码一律显示', () => {
  const actions = [
    { action: 'view', label: '查看' },
    { action: 'edit', label: '编辑', permission: 'system:user:update' },
    { action: 'delete', label: '删除', permission: 'system:user:delete,system:user:force' }
  ]
  // 只给了 update 权限：查看（无条件）与编辑留下，删除（两个码都没命中）消失。
  const allowed = filterActionsByPermission(actions, (codes) => codes.includes('system:user:update'))
  assert.deepEqual(allowed.map((item) => item.action), ['view', 'edit'])

  // 逗号分隔的多个权限码：任一命中即可。
  const forced = filterActionsByPermission(actions, (codes) => codes.includes('system:user:force'))
  assert.deepEqual(forced.map((item) => item.action), ['view', 'delete'])

  // 没有判定函数（无会话宿主）时不过滤：设计态要看见全部按钮。
  assert.deepEqual(filterActionsByPermission(actions, undefined).map((item) => item.action), ['view', 'edit', 'delete'])
})

test('行内动作折叠：前 N 个直接显示，其余进「更多」，一个都不丢', () => {
  const actions = [
    { action: 'a', label: 'A' },
    { action: 'b', label: 'B' },
    { action: 'c', label: 'C' },
    { action: 'd', label: 'D' }
  ]
  const split = splitRowActions(actions, {})
  assert.equal(split.inline.length, MAX_INLINE_ACTIONS)
  assert.deepEqual(split.inline.map((item) => item.action), ['a', 'b'])
  assert.deepEqual(split.more.map((item) => item.action), ['c', 'd'])

  // 配 0 表示全部进下拉：不夹取成负数，也不留一个空的操作列。
  const all = splitRowActions(actions, { actionInline: 0 })
  assert.deepEqual(all.inline, [])
  assert.equal(all.more.length, 4)

  // 超过动作总数只是「全显示」，不越界。
  const wide = splitRowActions(actions, { actionInline: 99 })
  assert.equal(wide.inline.length, 4)
  assert.deepEqual(wide.more, [])

  // 脏值回落默认。
  assert.equal(splitRowActions(actions, { actionInline: 'abc' }).inline.length, MAX_INLINE_ACTIONS)
})

test('写路径归一：只认站内绝对路径与三个动词', () => {
  assert.deepEqual(normalizeSourceWritePath({ create: '/system/post/create' }), {
    create: { path: '/system/post/create', method: 'POST' }
  })
  // 协议相对 / 带 scheme / 相对路径：一律丢，不静默接受。
  assert.equal(normalizeSourceWritePath({ create: '//evil' }), undefined)
  assert.equal(normalizeSourceWritePath({ create: 'http://evil/x' }), undefined)
  assert.equal(normalizeSourceWritePath({ create: 'post/create' }), undefined)
  // 动词不在宿主 RequestClient 词表里就整条丢掉（放进来会掉进 post 分支）。
  assert.equal(normalizeSourceWritePath({ create: { path: '/a', method: 'PATCH' } }), undefined)
  assert.equal(normalizeSourceWritePath({}), undefined)
  assert.equal(normalizeSourceWritePath(null), undefined)
})

test('写路径：登记声明提升到节点配置，节点手写优先', () => {
  const descriptor = descriptorFromResourceOption({
    title: '岗位管理',
    column: [{ prop: 'code', label: '岗位编码' }],
    writePath: { create: '/system/post/create', remove: '/system/post/delete?id={id}' }
  })
  assert.equal(descriptor.writePath.create.path, '/system/post/create')

  // 没手写 → 用登记那一份（否则「读走登记」的资源永远写不出去）。
  const merged = withMetaConfig({ source: 'system_post' }, { sourceDescriptor: descriptor })
  assert.equal(merged.writePath.remove.path, '/system/post/delete?id={id}')

  // 手写了 → 尊重手写（同一张表可能有两张画布走不同端点）。
  const explicit = withMetaConfig(
    { source: 'system_post', writePath: { create: '/custom/create' } },
    { sourceDescriptor: descriptor }
  )
  assert.deepEqual(explicit.writePath, { create: '/custom/create' })

  // 登记里没有写路径 → 节点配置不出现这一位（调用方据此回落 runtime-crud）。
  const bare = descriptorFromResourceOption({ title: 'x', column: [{ prop: 'a', label: 'A' }] })
  assert.equal(bare.writePath, undefined)
  assert.equal(withMetaConfig({ source: 'x' }, { sourceDescriptor: bare }).writePath, undefined)
})

test('来源声明还没到货时解析不抛：共用画布不能被一个来源拖白屏', () => {
  // 通用资源的登记（`runtime-crud/<code>/metadata`）是**异步**到货的：画面挂载后
  // `seedPageWidgets` 才去拉，而控件在它到货前必然先渲染一帧。那一帧里既没有内置
  // 来源（`product` / `device`）也没有 `sourceDescriptor` —— 旧实现直接 `throw`，
  // 异常从 `QueryBar` 的 `setup` 冒出去，**整棵画布树**一起白屏。
  //
  // 实测症状：十张画布页（含三张邮件页）打开全空白，控制台是
  // `Unhandled error during execution of setup function at <QueryBar>` 加
  // `Maximum recursive updates exceeded in component <DrawingCanvas>`。
  assert.doesNotThrow(() => resolvePageSource('system_post'))
  assert.doesNotThrow(() => resolveColumns('system_post', {}))
  assert.doesNotThrow(() => normalizeRows('system_post', [{ id: 1 }], []))

  // 回落的形状必须是「空来源」而不是别的东西：列 / 查询字段为空，
  // 声明到货后 `withMetaConfig()` 整份接管。
  assert.deepEqual(resolveColumns('system_post', {}), [])
  const descriptor = resolvePageSource('system_post')
  assert.equal(descriptor.key, 'system_post')
  assert.deepEqual(descriptor.columns, [])
  assert.deepEqual(descriptor.queryFields, [])
  // 表单也不会因此崩：全是空的默认值。
  assert.deepEqual(resolvePageSource('system_post').fields, [])
})

test('内置来源仍然按原名解析（回落没把内置那两条吃掉）', () => {
  const product = resolvePageSource('product')
  assert.equal(product.label, '产品')
  assert.ok(product.columns.length > 0, 'product 的默认列不能被空来源顶掉')
  const device = resolvePageSource('device')
  assert.equal(device.label, '设备')
  assert.ok(device.queryFields.length > 0, 'device 的默认查询字段不能被空来源顶掉')
})

/**
 * `option.base`：登记里声明的**静态过滤**（典型是 `{"deleted": 0}`）。
 *
 * Avue 那条渲染路径早就消费它（`runtime-crud/frontend/controller.mjs` 的 `select()`），
 * 而画布这条路此前把它整条丢掉：描述符只带列/查询/表单/写路径，`base` 不在其中。
 *
 * 症状不是报错，而是**删掉的行还在列表里**、以及新建出来的行立刻被自己的过滤条件藏起来。
 * 39 张表有 `deleted` 列，其中 20 张是「`NOT NULL` 且无库默认值」；任何一张做成画布页
 * 都会踩到，而邮件三页恰好都没有这一列，所以第三批看不到它。
 */
test('option.base：登记里的静态过滤必须进描述符，且手写优先', () => {
  const descriptor = descriptorFromResourceOption({
    title: '告警配置',
    column: [{ prop: 'name', label: '配置名称' }],
    base: { deleted: 0 }
  })
  assert.deepEqual(descriptor.base, { deleted: 0 })

  // 没手写 → 用登记那一份，否则画布页看不见「已删除」这一维。
  const merged = withMetaConfig({ source: 'iot_alert_config' }, { sourceDescriptor: descriptor })
  assert.deepEqual(merged.base, { deleted: 0 })

  // 手写了 → 尊重手写（同一张表可能有一页要看回收站）。
  const explicit = withMetaConfig({ source: 'x', base: { deleted: 1 } }, { sourceDescriptor: descriptor })
  assert.deepEqual(explicit.base, { deleted: 1 })

  // 登记里没有 → 节点配置不出现这一位（不能凭空造一个过滤条件）。
  const bare = descriptorFromResourceOption({ title: 'x', column: [{ prop: 'a', label: 'A' }] })
  assert.equal(bare.base, undefined)
  assert.equal(withMetaConfig({ source: 'x' }, { sourceDescriptor: bare }).base, undefined)

  // 脏值不穿过：只认「普通对象」，数组 / 字符串 / null 一律当没有。
  for (const dirty of [undefined, null, '', 'deleted=0', [], 0]) {
    const clean = descriptorFromResourceOption({ title: 'x', column: [{ prop: 'a', label: 'A' }], base: dirty })
    assert.equal(clean.base, undefined, `base=${JSON.stringify(dirty)} 不该进描述符`)
  }
})
