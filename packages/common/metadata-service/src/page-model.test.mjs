import assert from 'node:assert/strict'
import test from 'node:test'

import {
  classNameFromComponent,
  classNameFromRouteName,
  normalizeRoutePath,
  resolvePageModel
} from './page-model.mjs'

/** 与生产库 code_studio.lowcode_model 中 iotProduct 的 route_config 同形（只留定位相关键）。 */
const productRouteConfig = {
  path: '/iot/product',
  displayName: '产品',
  className: 'IotProduct',
  modelCode: 'iotProduct',
  menu: { sort: 1, enabled: true }
}

const models = [
  {
    id: 5013,
    modelCode: 'iotProduct',
    name: 'IoT 产品',
    className: 'IotProduct',
    routeConfig: productRouteConfig
  },
  {
    id: 5002,
    modelCode: 'iotDevice',
    name: 'IoT 设备',
    className: 'IotDevice',
    routeConfig: { path: '/iot/device' }
  }
]

test('normalizeRoutePath 兼容菜单 path 与 routeConfig.path', () => {
  assert.equal(normalizeRoutePath('/iot/product'), 'iot/product')
  assert.equal(normalizeRoutePath('iot/product'), 'iot/product')
  assert.equal(normalizeRoutePath('/iot/product/'), 'iot/product')
  assert.equal(normalizeRoutePath('/iot/product?project=1'), 'iot/product')
  assert.equal(normalizeRoutePath(undefined), '')
})

test('classNameFromComponent 只认生成页组件路径', () => {
  assert.equal(classNameFromComponent('generated/IotProduct/index'), 'IotProduct')
  assert.equal(classNameFromComponent(' infra/config/index '), '')
  assert.equal(classNameFromComponent('generated/IotProduct/index?x=1'), '')
})

test('classNameFromRouteName 解析生成的 componentName', () => {
  assert.equal(classNameFromRouteName('IotProductGenerated'), 'IotProduct')
  assert.equal(classNameFromRouteName('InfraConfig'), '')
})

test('resolvePageModel 先按页面路径、再按类名定位', () => {
  assert.equal(resolvePageModel(models, '/iot/product', '')?.modelCode, 'iotProduct')
  assert.equal(resolvePageModel(models, 'iot/device', '')?.modelCode, 'iotDevice')
  assert.equal(resolvePageModel(models, '/infra/config', 'IotProduct')?.modelCode, 'iotProduct')
  assert.equal(resolvePageModel(models, '/infra/config', 'InfraConfig'), undefined)
  assert.equal(resolvePageModel(undefined, '/iot/product', ''), undefined)
})

test('非生成页不给出入口', () => {
  assert.equal(resolvePageModel(models, '/infra/config', ''), undefined)
  assert.equal(resolvePageModel([], '/iot/product', ''), undefined)
})
