import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DashboardError,
  applyDashboardCommands,
  createWidget,
  dashboardDeviceIds,
  dashboardScreenIds,
  dashboardTemplates,
  dashboardVariableIds,
  emptyDashboard,
  snapRect,
  validateDashboard
} from './dashboard.mjs'

const widget = (patch) => ({
  id: 'w1',
  type: 'SYMBOL',
  symbol: 'vertical-tank',
  rect: [0, 0, 200, 200],
  ...patch
})

const capture = (fn) => {
  try {
    fn()
    return undefined
  } catch (error) {
    return error
  }
}

const dashboard = (widgets, canvas = {}) => ({
  version: 1,
  title: '总览',
  canvas: { width: 1920, height: 1080, grid: 8, ...canvas },
  widgets
})

test('归一化保留合法字段并补齐画布默认值', () => {
  const result = validateDashboard(dashboard([widget({ label: '原水罐', binding: { variableId: 'v1' } })]))
  assert.equal(result.canvas.grid, 8)
  assert.equal(result.canvas.background, '#0a1020')
  assert.equal(result.widgets.length, 1)
  assert.equal(result.widgets[0].binding.variableId, 'v1')
  assert.equal(result.widgets[0].binding.maxAgeMillis, 30000)
})

test('非法协议、画布、组件与绑定全部拒绝且保留错误码', () => {
  const cases = [
    [{ ...dashboard([]), version: 2 }, 'dashboard.version'],
    [dashboard([], { width: 10 }), 'dashboard.canvas'],
    [dashboard([], { grid: 0 }), 'dashboard.canvas'],
    [dashboard([widget({ rect: [0, 0, 0, 10] })]), 'dashboard.rect'],
    [dashboard([widget({ type: 'SCRIPT' })]), 'dashboard.widget'],
    [dashboard([widget({ id: 'bad id' })]), 'dashboard.widget'],
    [dashboard([widget({ binding: { deviceId: '9', key: '' } })]), 'dashboard.binding'],
    [dashboard([widget({ binding: { deviceId: '9', key: 'k', maxAgeMillis: 10 } })]), 'dashboard.binding'],
    [dashboard([{ id: 'w1', type: 'CHART', chart: 'TREE', rect: [0, 0, 10, 10] }]), 'dashboard.chart'],
    [dashboard([{ id: 'w1', type: 'TEXT', text: 'x'.repeat(4001), rect: [0, 0, 10, 10] }]), 'dashboard.text'],
    [dashboard([widget({ id: 'w1' }), widget({ id: 'w1' })]), 'dashboard.widgets']
  ]
  for (const [input, code] of cases) {
    const error = capture(() => validateDashboard(input))
    assert.ok(error instanceof DashboardError, `期望抛出 DashboardError：${code}`)
    assert.equal(error.code, code, `期望错误码 ${code}`)
  }
})

test('组件数量上限按协议拒绝而不是静默截断', () => {
  const widgets = Array.from({ length: 301 }, (_, index) => widget({ id: `w${index}` }))
  assert.throws(() => validateDashboard(dashboard(widgets)), DashboardError)
})

test('指令整批返回新文档且不修改输入', () => {
  const original = dashboard([widget({})])
  const before = structuredClone(original)
  const next = applyDashboardCommands(original, [
    { op: 'add', widget: { type: 'METRIC', rect: [10, 10, 100, 50], label: '产量' } },
    { op: 'rect', id: 'w1', rect: [40, 40, 260, 260] },
    { op: 'canvas', patch: {}, title: '新标题' }
  ])
  assert.deepEqual(original, before)
  assert.equal(next.widgets.length, 2)
  assert.deepEqual(next.widgets[0].rect, [40, 40, 260, 260])
  assert.equal(next.title, '新标题')
  assert.notEqual(next, original)
})

test('自动分配标识跳过已占用项，排序与删除保持引用完整', () => {
  const base = dashboard([widget({ id: 'w1' }), widget({ id: 'w2' })])
  const added = applyDashboardCommands(base, [{ op: 'add', widget: { type: 'TEXT', rect: [0, 0, 10, 10], text: 'hi' } }])
  assert.equal(added.widgets.length, 3)
  assert.ok(!['w1', 'w2'].includes(added.widgets[2].id))
  const ordered = applyDashboardCommands(added, [{ op: 'order', id: added.widgets[2].id, action: 'front' }])
  assert.equal(ordered.widgets[ordered.widgets.length - 1].id, added.widgets[2].id)
  const removed = applyDashboardCommands(ordered, [{ op: 'remove', id: 'w1' }])
  assert.equal(removed.widgets.length, 2)
  assert.throws(() => applyDashboardCommands(removed, [{ op: 'remove', id: 'w1' }]), DashboardError)
  assert.throws(() => applyDashboardCommands(removed, [{ op: 'rewire' }]), DashboardError)
})

test('引用清单区分变量、画面与直接设备绑定', () => {
  const document = validateDashboard(dashboard([
    widget({ id: 'w1', binding: { variableId: 'v1' } }),
    widget({ id: 'w2', type: 'METRIC', rect: [0, 0, 10, 10], binding: { deviceId: '9', key: 'temp' } }),
    widget({ id: 'w3', type: 'SCREEN_REF', viewId: 'screen-a', rect: [0, 0, 10, 10] }),
    widget({ id: 'w4', type: 'CHART', chart: 'LINE', rect: [0, 0, 10, 10], sources: [{ variableId: 'v2' }] })
  ]))
  assert.deepEqual(dashboardVariableIds(document).sort(), ['v1', 'v2'])
  assert.deepEqual(dashboardScreenIds(document), ['screen-a'])
  assert.deepEqual(dashboardDeviceIds(document), ['9'])
})

test('内置模板不含业务位号且自身通过校验', () => {
  const templates = dashboardTemplates()
  assert.ok(templates.length >= 2)
  for (const template of templates) {
    const document = template.dashboard()
    assert.equal(document.version, 1)
    assert.deepEqual(validateDashboard(document), document)
    assert.deepEqual(dashboardVariableIds(document), [])
  }
})

test('新建组件使用类型默认矩形，栅格吸附只取整不越界', () => {
  const symbol = createWidget('SYMBOL', { symbol: 'centrifugal-pump' })
  assert.equal(symbol.type, 'SYMBOL')
  assert.deepEqual(symbol.rect, [48, 48, 200, 200])
  assert.deepEqual(snapRect([13, 27, 101, 203], 8), [16, 24, 104, 200])
  assert.deepEqual(emptyDashboard().widgets, [])
})
