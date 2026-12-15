// 存量能力迁移的纯逻辑判据。
//
// 迁移做的是「把本体模型 + 本体协议 + 私有能力整体搬进一个组件」，方向与
// `productTemplate.ts` 相反（那份是把旧产品的现场连接收敛成模板）。这里钉住三条
// 会被后端直接拒掉的形状：模型键格式、组件标题规则、以及「转换不能半途而废」。
//
// 标题规则只有一条：**组件名 = 物模型标题**。协议不拼进标题 —— 它在组件库里是
// 独立一列（按 `driverId` 解析展示名），写进标题等于同一事实存两份。
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  componentTitleOf,
  migrationConnectionId,
  migrationModelKey,
  migrationModelPlan,
  migrationModelTitle,
  rekeyCoreBindings
} from '../frontend/views/iot/assembly/components/capabilityMigration.ts'
import { nextInstanceKey } from '../frontend/views/iot/assembly/components/componentKeys.mjs'

// 后端 `publishModel()` 的唯一判据（`component-catalog-service.ts` 的 `MODEL_KEY_PATTERN`）。
const MODEL_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/

test('私有能力模型的键能过后端格式校验', () => {
  for (const kind of ['product', 'device']) {
    const key = migrationModelKey(kind)
    assert.match(key, MODEL_KEY_PATTERN, `${kind} 的键必须合法：${key}`)
  }
})

test('产品与设备的私有能力用不同的键，版本号不互相顶', () => {
  assert.notEqual(migrationModelKey('product'), migrationModelKey('device'))
})

test('组件标题就是物模型标题，不拼协议名', () => {
  assert.equal(componentTitleOf('电表'), '电表')
  // 协议不参与标题：传进来的只有模型标题一个参数，调用点也印证这一点。
  assert.equal(componentTitleOf.length, 1)
})

test('空白标题按「没有」处理，不编造回退名', () => {
  // 缺省与全空白都给空串 —— 由调用方决定怎么办，这里不编一个 `untitled`。
  assert.equal(componentTitleOf(undefined), '')
  assert.equal(componentTitleOf('   '), '')
  // 前后空白被裁掉，标题里不会留下看不见的首尾空格。
  assert.equal(componentTitleOf('  电表 '), '电表')
})

test('迁移新增的实例键取最小空闲序号，与勾选表同一条规则', () => {
  // 已有一个 `meter.instance1` 时新实例是 `instance2`；`instance3` 空着就直接用它。
  assert.equal(nextInstanceKey('meter', ['meter.instance1', 'meter.instance3']), 'instance2')
  assert.equal(nextInstanceKey('meter', []), 'instance1')
})

test('迁移标题是给人看的名字，不是标识', () => {
  // 标识走 `migrationModelKey`；标题可以是非法标识形状（用户按它找这条模型）。
  assert.equal(typeof migrationModelTitle, 'string')
  assert.ok(migrationModelTitle.length > 0)
})

test('新组件连接优先取本体列；本体列为空时从本体绑定点位继承', () => {
  assert.deepEqual(
    migrationConnectionId({ core: 'c1', bindings: [{ connectionId: 'c1' }] }),
    { id: 'c1', conflict: [] }
  )
  // 存量形态：本体连接列没填，但每条点位都绑定在同一条连接上。
  assert.deepEqual(
    migrationConnectionId({ core: null, bindings: [{ connectionId: 'c1' }, { connectionId: 'c1' }] }),
    { id: 'c1', conflict: [] }
  )
  assert.deepEqual(
    migrationConnectionId({ core: undefined, bindings: [] }),
    { id: null, conflict: [] }
  )
})

test('本体连接与绑定点位落在不同连接上时拒绝迁移，不发布孤儿版本', () => {
  assert.deepEqual(
    migrationConnectionId({ core: 'c1', bindings: [{ connectionId: 'c2' }] }),
    { id: null, conflict: ['c1', 'c2'] }
  )
})


const coreModel = {
  id: 'model-1',
  key: 'dianBiao',
  title: '电表',
  document: JSON.stringify({
    '@context': 'https://www.w3.org/2022/wot/td/v1.1',
    '@type': 'tm:ThingModel',
    title: '电表',
    properties: { voltage: { type: 'number' } },
    events: { alarm: { data: { type: 'string' } } }
  })
}
const privateSections = {
  properties: { temperature: { type: 'number' } },
  actions: { reset: { input: { type: 'null' } } },
  events: {}
}

test('本体模型与私有能力并存：发布合并后的同一模型键，私有能力不丢', () => {
  const plan = migrationModelPlan({ kind: 'device', core: coreModel, privateSections })
  assert.ok('publishKey' in plan)
  // 复用本体模型的键与标题：这是同一条模型的下一版，不新造一个 `legacyPrivateDevice`。
  assert.equal(plan.publishKey, 'dianBiao')
  assert.equal(plan.publishTitle, '电表')
  const document = JSON.parse(plan.document)
  assert.deepEqual(Object.keys(document.properties).sort(), ['temperature', 'voltage'])
  assert.deepEqual(Object.keys(document.actions), ['reset'])
  assert.deepEqual(Object.keys(document.events), ['alarm'])
})

test('只有私有能力：用固定的迁移键发布', () => {
  const plan = migrationModelPlan({ kind: 'device', core: undefined, privateSections })
  assert.ok('publishKey' in plan)
  assert.equal(plan.publishKey, migrationModelKey('device'))
  assert.equal(plan.publishTitle, migrationModelTitle)
  const document = JSON.parse(plan.document)
  assert.deepEqual(Object.keys(document.properties), ['temperature'])
  assert.deepEqual(Object.keys(document.actions), ['reset'])
})

test('只有本体模型、没有私有能力：原样复用，不发布新版本', () => {
  const plan = migrationModelPlan({
    kind: 'product',
    core: coreModel,
    privateSections: { properties: {}, actions: {}, events: {} }
  })
  assert.deepEqual(plan, { reuseId: 'model-1' })
})

test('私有同名键按 composeCoreSections 的覆盖语义合并', () => {
  const plan = migrationModelPlan({
    kind: 'device',
    core: coreModel,
    privateSections: { properties: { voltage: { type: 'string' } }, actions: {}, events: {} }
  })
  assert.ok('publishKey' in plan)
  const document = JSON.parse(plan.document)
  assert.equal(document.properties.voltage.type, 'string')
})

test('迁移换前缀时，动作步骤与事件条件里的属性引用一起搬', () => {
  const points = [{ key: 'voltage', connectionId: 'c1' }]
  const actions = [
    {
      key: 'reset',
      connectionId: 'c1',
      argumentKeys: [],
      steps: [
        { kind: 'WRITE', propertyKey: 'voltage', value: 0, timeoutMillis: 1000, delayMillis: 0 },
        { kind: 'WAIT', propertyKey: 'voltage', timeoutMillis: 1000, delayMillis: 100 },
        { kind: 'DELAY', timeoutMillis: 1000, delayMillis: 100 }
      ]
    }
  ]
  const events = [
    {
      key: 'alarm',
      connectionId: 'c1',
      condition: { propertyKey: 'voltage', operator: 'GREATER', value: 100 },
      intervalMillis: 5000
    }
  ]
  rekeyCoreBindings({ points, actions, events }, 'dianBiao.instance1.', ['dianBiao.instance1.', 'meter.instance1.'])
  assert.equal(points[0].key, 'dianBiao.instance1.voltage')
  assert.equal(actions[0].key, 'dianBiao.instance1.reset')
  assert.deepEqual(
    actions[0].steps.map((step) => step.propertyKey),
    ['dianBiao.instance1.voltage', 'dianBiao.instance1.voltage', undefined]
  )
  assert.equal(events[0].key, 'dianBiao.instance1.alarm')
  assert.equal(events[0].condition.propertyKey, 'dianBiao.instance1.voltage')
})

test('迁移换前缀只搬无前缀条目：已有组件实例的键与引用原样保留', () => {
  const points = [
    { key: 'voltage', connectionId: 'c1' },
    { key: 'meter.instance1.power', connectionId: 'c2' }
  ]
  const actions = [
    {
      key: 'meter.instance1.trip',
      connectionId: 'c2',
      argumentKeys: [],
      steps: [
        { kind: 'WRITE', propertyKey: 'meter.instance1.power', value: 0, timeoutMillis: 1000, delayMillis: 0 }
      ]
    }
  ]
  const events = [
    {
      key: 'meter.instance1.alarm',
      connectionId: 'c2',
      condition: { propertyKey: 'meter.instance1.power', operator: 'GREATER', value: 1 },
      intervalMillis: 5000
    }
  ]
  rekeyCoreBindings({ points, actions, events }, 'dianBiao.instance1.', ['dianBiao.instance1.', 'meter.instance1.'])
  assert.deepEqual(points.map((point) => point.key), ['dianBiao.instance1.voltage', 'meter.instance1.power'])
  assert.equal(actions[0].key, 'meter.instance1.trip')
  assert.equal(actions[0].steps[0].propertyKey, 'meter.instance1.power')
  assert.equal(events[0].key, 'meter.instance1.alarm')
  assert.equal(events[0].condition.propertyKey, 'meter.instance1.power')
})

test('迁移换前缀可安全重跑：已是新前缀的键不会再加一层', () => {
  const points = [{ key: 'dianBiao.instance1.voltage', connectionId: 'c1' }]
  const actions = [
    {
      key: 'dianBiao.instance1.reset',
      connectionId: 'c1',
      argumentKeys: [],
      steps: [
        { kind: 'WRITE', propertyKey: 'dianBiao.instance1.voltage', value: 0, timeoutMillis: 1000, delayMillis: 0 }
      ]
    }
  ]
  const events = [
    {
      key: 'dianBiao.instance1.alarm',
      connectionId: 'c1',
      condition: { propertyKey: 'dianBiao.instance1.voltage', operator: 'GREATER', value: 1 },
      intervalMillis: 5000
    }
  ]
  rekeyCoreBindings({ points, actions, events }, 'dianBiao.instance1.', ['dianBiao.instance1.', 'meter.instance1.'])
  assert.equal(points[0].key, 'dianBiao.instance1.voltage')
  assert.equal(actions[0].key, 'dianBiao.instance1.reset')
  assert.equal(actions[0].steps[0].propertyKey, 'dianBiao.instance1.voltage')
  assert.equal(events[0].condition.propertyKey, 'dianBiao.instance1.voltage')
})
