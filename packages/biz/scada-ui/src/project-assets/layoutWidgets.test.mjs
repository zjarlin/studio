import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PAGE_WIDGET_DEFINITIONS } from '../plugins/page-widgets/page-widgets.mjs'
import { validateScene } from '../graphics/scene.mjs'
import { INDUSTRIAL_SYMBOLS } from '../../../../common/canvas-kernel/src/catalog/catalog.mjs'
import { PAGE_WIDGET_DEVICE_SCENE } from './devicePage.mjs'
import { layoutChildNodes, layoutChildRequest } from './layoutWidgets.ts'

// 这些断言只覆盖纯数据/契约：布局子控件的 ID 规则、请求改写、标准图纸可保存。
// 组件事件绑定见 canvas-kernel 的 ComponentLayer：必须用 v-bind 的 onXxx，不能被原生 DOM request 覆盖。

const layout = PAGE_WIDGET_DEVICE_SCENE.nodes[0]

test('图元设备标准图纸：整页只有一个左树右表图元，且能通过场景校验', () => {
  assert.equal(layout.symbol, 'page-split-layout')
  const saved = validateScene(PAGE_WIDGET_DEVICE_SCENE, [
    ...INDUSTRIAL_SYMBOLS,
    ...PAGE_WIDGET_DEFINITIONS
  ])
  assert.equal(saved.nodes.length, 1)
  const config = saved.nodes[0].config
  assert.equal(config.source, 'device')
  assert.equal(config.leftTitle, '产品')
  // 左树与右表通过产品树联动：设备来源的查询字段必须是真实存在的参数名。
  assert.deepEqual(
    config.queryFields.map((field) => field.key),
    ['deviceName', 'serialNumber']
  )
  assert.ok(config.columns.some((column) => column.key === 'product.name'))
})

test('左树右表：树子控件指向同布局的表格，选中/刷新才会落到正确的表', () => {
  const children = layoutChildNodes(PAGE_WIDGET_DEVICE_SCENE.nodes[0])
  const tree = children.find((item) => item.part === 'tree')
  const table = children.find((item) => item.part === 'table')
  assert.ok(tree && table)
  assert.equal(tree.view.id, layout.id + '::tree')
  assert.equal(table.view.id, layout.id + '::table')
  // 树的来源固定为产品，过滤目标是同布局的表格：拼错成 tree 自己会让联动刷新错控件。
  assert.equal(tree.view.config.source, 'product')
  assert.equal(tree.view.config.linkSource, layout.id + '::table')
  assert.equal(tree.view.config.showCount, false)
  // 表格声明真正的业务来源，列与动作沿用布局配置。
  assert.equal(table.view.config.source, 'device')
  assert.deepEqual(
    table.view.config.columns.map((column) => column.key),
    ['name', 'deviceKey', 'product.name', 'deviceStatus', 'status']
  )
  assert.equal(table.view.config.columns[3].options.length > 0, true)
})

test('布局内部请求改写成子控件请求，并保留业务参数', () => {
  const request = layoutChildRequest({
    nodeId: layout.id,
    kind: 'query',
    params: { part: 'query', child: layout.id + '::query', source: 'device', query: { deviceName: '泵' } }
  })
  assert.deepEqual(request, {
    nodeId: layout.id + '::query',
    kind: 'query',
    params: { source: 'device', query: { deviceName: '泵' } }
  })
  // 不是布局请求（没有区域标记）时原样返回，交给平铺控件处理。
  assert.equal(
    layoutChildRequest({ nodeId: 'plain', kind: 'refresh', params: { source: 'device' } }),
    undefined
  )
})
