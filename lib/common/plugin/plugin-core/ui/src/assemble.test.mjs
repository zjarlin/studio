import assert from 'node:assert/strict'
import test from 'node:test'
import { assemblePage, assembleRoutes, composeMenuTree, widgetCatalog } from './assemble.mjs'
import { clearKernel, registerPlugin } from './registry.mjs'

const widget = (key, name) => ({ kind: 'widget', key, revision: 'r1', payload: { name } })
const page = (key, payload, revision = 'r1') => ({ kind: 'page', key, revision, payload })
const menu = (key, payload) => ({ kind: 'menu', key, revision: 'r1', payload })

const plugin = (id, assets, extra = {}) => ({
  id,
  name: `插件 ${id}`,
  version: '1.0.0',
  revision: 'r1',
  assets,
  ...extra
})

test('控件目录来自插件，供设计器面板使用', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [widget('example.device.table', '设备表格')]))

  assert.deepEqual(widgetCatalog(), [
    { key: 'example.device.table', pluginId: 'equipment', name: '设备表格', component: undefined, element: undefined }
  ])
})

test('页面组装把控件贡献解析进节点', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [widget('example.device.table', '设备表格')]))

  const resolved = assemblePage({
    pluginId: 'equipment',
    asset: page('equipment.list', {
      title: '设备列表',
      route: 'iot/device',
      order: 2,
      nodes: [
        { id: 'root', widget: 'example.device.table', config: { api: '/example/device/page' }, children: [] }
      ]
    })
  })

  assert.equal(resolved.title, '设备列表')
  assert.equal(resolved.route, 'iot/device')
  assert.equal(resolved.order, 2)
  assert.equal(resolved.nodes[0].widgetName, '设备表格')
  assert.equal(resolved.nodes[0].config.api, '/example/device/page')
})

test('引用未装载控件时报中文错误', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [widget('example.device.table', '设备表格')]))

  assert.throws(
    () => assemblePage({
      pluginId: 'equipment',
      asset: page('equipment.list', {
        title: '设备列表',
        route: 'iot/device',
        nodes: [{ id: 'root', widget: 'example.missing.card' }]
      })
    }),
    /页面装配失败：页面 equipment.list 的节点 root 引用了未装载控件：example.missing.card/
  )
})

test('缺少标题、缺少节点列表与节点标识重复都报错', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [widget('example.card', '卡片')]))

  assert.throws(
    () => assemblePage({ asset: page('p1', { route: 'p1', nodes: [] }) }),
    /页面装配失败：页面 p1 缺少标题/
  )
  assert.throws(
    () => assemblePage({ asset: page('p2', { title: 'P2', route: 'p2' }) }),
    /页面装配失败：页面 p2 缺少节点列表/
  )
  assert.throws(
    () => assemblePage({
      asset: page('p3', {
        title: 'P3',
        route: 'p3',
        nodes: [{ id: 'root', widget: 'example.card' }, { id: 'root', widget: 'example.card' }]
      })
    }),
    /页面装配失败：页面 p3 的节点标识重复：root/
  )
})

test('页面与菜单资产统一投影成路由入口并按序号排序', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [
    page('equipment.list', { title: '设备列表', route: 'iot/device', order: 2 })
  ]))
  registerPlugin(plugin('fault-repair', [
    page('fault.report', { title: '故障上报', route: 'views/Fault', order: 1 }),
    menu('menu.repair', { title: '维修管理', route: 'view/Repair', parent: 'fault', order: 2 })
  ]))

  const routes = assembleRoutes()

  assert.deepEqual(routes.map((entry) => entry.name), ['fault.report', 'equipment.list', 'menu.repair'])
  assert.equal(routes[0].pluginId, 'fault-repair')
  assert.equal(routes[0].source, 'page')
  assert.equal(routes[2].parent, 'fault')
  assert.equal(routes[2].source, 'menu')
})

test('菜单树按 parent 嵌套并按 order 排序', () => {
  clearKernel()
  registerPlugin(plugin('system', [
    menu('/system', { title: '系统管理', route: '/system', order: 10, visible: true }),
    menu('/system/user', { title: '用户管理', route: '/system/user', parent: '/system', order: 2, visible: true }),
    menu('/system/role', { title: '角色管理', route: '/system/role', parent: '/system', order: 1, visible: true })
  ]))

  const tree = composeMenuTree()

  assert.deepEqual(tree.map((node) => node.key), ['/system'])
  assert.deepEqual(tree[0].children.map((node) => node.key), ['/system/role', '/system/user'])
})

test('菜单树缺省过滤停用与隐藏项，隐藏父级下子树提升为根', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [
    menu('/Equipment', { title: '设备管理', route: '/Equipment', order: 1, visible: true }),
    menu('/Equipment/hidden', {
      title: '隐藏页面',
      route: '/Equipment/hidden',
      parent: '/Equipment',
      order: 1,
      visible: false
    }),
    menu('/Hidden', { title: '隐藏分支', route: '/Hidden', order: 2, visible: false }),
    menu('/Hidden/child', { title: '隐藏分支子页', route: '/Hidden/child', parent: '/Hidden', order: 1, visible: true })
  ]))

  const tree = composeMenuTree()

  assert.deepEqual(tree.map((node) => node.key), ['/Equipment', '/Hidden/child'])
  assert.deepEqual(tree[0].children, [])

  const full = composeMenuTree({ includeHidden: true, includeDisabled: true })
  assert.deepEqual(full.map((node) => node.key), ['/Equipment', '/Hidden'])
  assert.deepEqual(full[1].children.map((node) => node.key), ['/Hidden/child'])
})

test('停用按祖先链继承：停用父级下的启用子菜单不参与装配', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [
    menu('/Equipment', { title: '设备管理', route: '/Equipment', order: 1, visible: true }),
    menu('/Equipment/workorder', {
      title: '工单管理',
      route: '/Equipment/workorder',
      parent: '/Equipment',
      order: 2,
      visible: true,
      status: 0
    }),
    menu('/Equipment/workorder/repair', {
      title: '维修工单',
      route: '/Equipment/workorder/repair',
      parent: '/Equipment/workorder',
      order: 1,
      visible: true,
      status: 1
    })
  ]))

  const tree = composeMenuTree()

  assert.deepEqual(tree.map((node) => node.key), ['/Equipment'])
  assert.deepEqual(tree[0].children, [])

  // 显式请求停用分支时才暴露，便于诊断与快照对照。
  const full = composeMenuTree({ includeDisabled: true })
  assert.deepEqual(full.map((node) => node.key), ['/Equipment'])
  assert.deepEqual(full[0].children.map((node) => node.key), ['/Equipment/workorder'])
})

test('插件停用与菜单停用是两个维度：装配视图里插件停用的分支完全不出现', () => {
  clearKernel()
  registerPlugin(plugin('fires', [
    menu('/FireFighting', { title: '智慧消防', route: '/FireFighting', order: 1, visible: true })
  ], { enabled: false }))
  registerPlugin(plugin('alarm', [
    menu('/Alarm', { title: '报警管理', route: '/Alarm', order: 2, visible: true, status: 0 })
  ]))

  // 装配视图：插件停用的分支不参与，菜单停用的分支同样不参与
  assert.deepEqual(composeMenuTree().map((node) => node.key), [])

  // 诊断视图：两个维度一起放开，便于与完整快照对照
  const diagnostic = composeMenuTree({ includeHidden: true, includeDisabled: true })
  assert.deepEqual(diagnostic.map((node) => node.key), ['/FireFighting', '/Alarm'])
})

test('页面资产可声明铺满宿主内容区', () => {
  const fillEntry = {
    pluginId: 'demo',
    asset: {
      kind: 'page',
      key: 'demo.fill',
      revision: 'r1',
      payload: { title: '大屏', route: '/demo/fill', fill: true, nodes: [] }
    }
  }
  const paddedEntry = {
    pluginId: 'demo',
    asset: {
      kind: 'page',
      key: 'demo.padded',
      revision: 'r1',
      payload: { title: '列表', route: '/demo/padded', nodes: [] }
    }
  }

  assert.equal(assemblePage(fillEntry).fill, true)
  // 未声明时不带 fill，由运行器按节点推断，保持既有页面行为。
  assert.equal('fill' in assemblePage(paddedEntry), false)
})
