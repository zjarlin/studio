import assert from 'node:assert/strict'
import test from 'node:test'

import { isDesignerPage } from './designer-page.mjs'

test('产品与设备等手写业务页不显示页面设计器图标', () => {
  assert.equal(isDesignerPage({ path: '/iot/product', name: 'IotProductGenerated' }), false)
  assert.equal(isDesignerPage({ path: '/iot/device', name: 'IotDeviceGenerated' }), false)
  assert.equal(isDesignerPage({ path: '/iot/alert/record', name: 'IotAlertRecord' }), false)
})

test('页面设计器产出的页面显示图标', () => {
  assert.equal(isDesignerPage({ path: '/page-widget-test/device', name: 'PageWidgetTestDevice' }), true)
})

test('路径带查询串与尾斜杠仍能识别', () => {
  assert.equal(isDesignerPage({ path: '/page-widget-test/device/', name: '' }), true)
  assert.equal(isDesignerPage({ path: '/page-widget-test/device?project=1', name: '' }), true)
})

test('菜单改名但组件不变时按路由名兜底', () => {
  assert.equal(isDesignerPage({ path: '/renamed/page', name: 'PageWidgetTestDevice' }), true)
})

test('设计器自身路由与空路由不显示图标', () => {
  assert.equal(isDesignerPage({ path: '/scada/page-designer', name: 'ScadaPageDesignerIndex' }), false)
  assert.equal(isDesignerPage(undefined), false)
  assert.equal(isDesignerPage({}), false)
})
