// 「从别的设备拷贝」的纯逻辑判据。
//
// 这条功能的存在理由：组件库是租户级共享的（协议 + 物模型），现场地址只属于设备。
// 两台表地址表一样时，用户不该手抄几十行寄存器，但拷贝结果必须落在**本设备**的草稿里，
// 不能把地址写回组件定义，也不能把来源设备的连接节点直接引用过来。
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  COPY_CONNECTION,
  defaultConnectionMapping,
  planAssemblyCopy
} from '../frontend/views/iot/assembly/components/assemblyCopy.mjs'

const connection = (id, name, address, protocolCode = 'modbus-tcp') => ({
  id,
  name,
  driverId: protocolCode === 'modbus-rtu' ? 'modbus-rtu' : 'modbus-tcp',
  protocolCode,
  connectionString: address,
  timeoutMillis: 3000,
  intervalMillis: 5000,
  enabled: true
})

const component = (key, instanceKey, connectionId) => ({
  id: `node-${key}-${instanceKey}`,
  catalogId: `catalog-${key}`,
  key,
  instanceKey,
  title: key,
  modelId: `model-${key}`,
  protocol: { driverId: 'modbus-tcp', protocolCode: 'modbus-tcp', properties: [] },
  connectionId
})

const target = () => ({
  expectedRevision: '7',
  modelId: null,
  productId: null,
  components: [],
  connections: [],
  properties: [],
  actions: [],
  events: [],
  enabled: false,
  protocol: null,
  connectionId: null,
  privateModel: null
})

const source = () => ({
  expectedRevision: '3',
  modelId: null,
  productId: null,
  components: [
    component('meter', 'instance1', 'c1'),
    component('meter', 'instance1', 'c1')
  ],
  connections: [connection('c1', 'A 柜', 'modbus-tcp://10.0.0.5:502')],
  properties: [
    {
      id: 'p1',
      key: 'meter.instance1.energy',
      connectionId: 'c1',
      readAddress: 'holding-register:1:INT',
      scale: 10,
      offset: 1,
      quadratic: 0,
      pointType: 'NUMERIC',
      parameters: { remark: '累计电量' },
      historyPrecision: 50
    },
    {
      id: 'p2',
      key: 'meter.instance1.power',
      connectionId: 'c1',
      readAddress: 'holding-register:2:INT',
      scale: 1,
      offset: 0,
      quadratic: 0
    }
  ],
  actions: [
    {
      id: 'a1',
      key: 'meter.instance1.reset',
      connectionId: 'c1',
      argumentKeys: [],
      steps: [
        { kind: 'WRITE', propertyKey: 'meter.instance1.energy', value: 0, timeoutMillis: 1000, delayMillis: 0 },
        { kind: 'DELAY', timeoutMillis: 1000, delayMillis: 100 }
      ]
    }
  ],
  events: [
    {
      id: 'e1',
      key: 'meter.instance1.alarm',
      connectionId: 'c1',
      condition: { propertyKey: 'meter.instance1.power', operator: 'GREATER', value: 100 },
      intervalMillis: 5000
    }
  ]
})

test('来源连接端点与目标完全相同时复用，不改目标连接', () => {
  const current = target()
  current.connections = [connection('t1', '同一台网关', 'modbus-tcp://10.0.0.5:502')]
  const { configuration, summary } = planAssemblyCopy(source(), current)
  assert.deepEqual(configuration.connections.map((item) => item.id), ['t1'])
  assert.equal(summary.connections[0].action, 'reuse')
  assert.equal(summary.connections[0].targetId, 't1')
  assert.equal(configuration.properties[0].connectionId, 't1')
})

test('目标没有同端点连接时复制一条草稿连接，不带来源 id', () => {
  const { configuration, summary } = planAssemblyCopy(source(), target())
  assert.equal(configuration.connections.length, 1)
  const copied = configuration.connections[0]
  assert.match(copied.id, /^draft:copy:/)
  assert.equal(copied.connectionString, 'modbus-tcp://10.0.0.5:502')
  assert.equal(summary.connections[0].action, 'copy')
  // 点位必须指向这条副本，而不是来源的 c1。
  assert.ok(configuration.properties.every((point) => point.connectionId === copied.id))
  assert.ok(configuration.components.every((item) => item.connectionId === copied.id))
})

test('按来源新建的副本连接一律先停用（端点是别的现场，没人核对过）', () => {
  const from = source()
  from.connections[0].enabled = true
  const { configuration, summary } = planAssemblyCopy(from, target())
  const copied = configuration.connections.find((item) => String(item.id).startsWith('draft:copy:'))
  assert.equal(copied.enabled, false, '副本连接不该照抄来源的启用状态')
  assert.equal(summary.connections[0].enabled, false)
})

test('复用的连接启用状态照实报告，不代用户改', () => {
  const current = target()
  current.connections = [
    { ...connection('t1', '本机 A 柜', 'modbus-tcp://10.0.0.5:502'), enabled: false }
  ]
  const { configuration, summary } = planAssemblyCopy(source(), current)
  assert.equal(summary.connections[0].action, 'reuse')
  assert.equal(summary.connections[0].enabled, false)
  assert.equal(configuration.connections[0].enabled, false)
})

test('拷贝不修改来源对象', () => {
  const from = source()
  const before = JSON.stringify(from)
  planAssemblyCopy(from, target())
  assert.equal(JSON.stringify(from), before)
})

test('追加时撞实例键就换最小空闲序号，点位/步骤/条件一起改前缀', () => {
  const current = target()
  current.components = [component('meter', 'instance1', 'own')]
  current.connections = [connection('own', '本机', 'modbus-tcp://10.0.0.9:502')]
  current.properties = [
    { key: 'meter.instance1.energy', connectionId: 'own', readAddress: 'holding-register:9:INT', scale: 1, offset: 0, quadratic: 0 }
  ]
  const { configuration, summary } = planAssemblyCopy(source(), current, {
    connections: { c1: 'own' }
  })
  assert.deepEqual(summary.renumbered, [{ from: 'meter.instance1', to: 'meter.instance2' }])
  assert.deepEqual(
    configuration.properties.map((point) => point.key),
    ['meter.instance1.energy', 'meter.instance2.energy', 'meter.instance2.power']
  )
  assert.equal(configuration.actions[0].key, 'meter.instance2.reset')
  assert.equal(configuration.actions[0].steps[0].propertyKey, 'meter.instance2.energy')
  assert.equal(configuration.events[0].condition.propertyKey, 'meter.instance2.power')
  // 连着两次拷贝同一个键：第二台变 instance3，前缀各不相撞。
  const twice = planAssemblyCopy(source(), configuration)
  assert.deepEqual(
    twice.configuration.properties.map((point) => point.key),
    [
      'meter.instance1.energy',
      'meter.instance2.energy',
      'meter.instance2.power',
      'meter.instance3.energy',
      'meter.instance3.power'
    ]
  )
})

test('来源本身有两台同型号表时，第二台不会被并进刚拷进来的那一台', () => {
  // 现场形状：先拷 `meter.instance1`（本设备那台已有点位，于是换序号成 `instance2`），
  // 紧接着拷来源的 `meter.instance2`。修前的「能不能沿用」判据读的是**循环中途**的
  // `next.components`，刚拷进来的 `instance2` 被当成目标本来就有的空壳，于是第二台被
  // 并进第一台：草稿里只剩一台表、点位少一半，摘要还说「沿用了 1 个空实例」。
  const current = target()
  current.components = [component('meter', 'instance1', 'own')]
  current.connections = [connection('own', '本机', 'modbus-tcp://10.0.0.9:502')]
  current.properties = [
    { key: 'meter.instance1.energy', connectionId: 'own', readAddress: 'holding-register:9:INT', scale: 1, offset: 0, quadratic: 0 }
  ]
  const twinB = component('meter', 'instance2', 'c1')
  const incoming = source()
  incoming.components = [component('meter', 'instance1', 'c1'), twinB]
  incoming.properties = [
    ...source().properties,
    { id: 'p3', key: 'meter.instance2.energy', connectionId: 'c1', readAddress: 'holding-register:3:INT', scale: 1, offset: 0, quadratic: 0 }
  ]
  const { configuration, summary } = planAssemblyCopy(incoming, current, { connections: { c1: 'own' } })
  assert.deepEqual(summary.reused, [], '刚拷进来的实例不能算「沿用本设备的空实例」')
  assert.deepEqual(
    configuration.components.map((item) => `${item.key}.${item.instanceKey}`),
    ['meter.instance1', 'meter.instance2', 'meter.instance3'],
    '来源两台表 + 本设备一台 = 三台，不能合并'
  )
  assert.deepEqual(
    configuration.properties.map((point) => point.key),
    [
      'meter.instance1.energy',
      'meter.instance2.energy',
      'meter.instance2.power',
      'meter.instance3.energy'
    ],
    '两台来源表的点位都要落地，且各挂各的前缀'
  )
})

test('目标上的空实例（产品模板套出来的壳）沿用它，不重编号', () => {
  const current = target()
  // 产品模板套用后的形态：实例在、连接为 null、没有任何点位。
  current.components = [{ ...component('meter', 'instance1', null), connectionId: null }]
  current.connections = [connection('t1', '本机 A 柜', 'modbus-tcp://10.0.0.9:502')]
  const { configuration, summary } = planAssemblyCopy(source(), current, {
    connections: { c1: 't1' }
  })
  assert.deepEqual(summary.reused, ['meter.instance1'])
  assert.deepEqual(summary.renumbered, [])
  // 只有一行实例，且挂到了来源那条连接上。
  assert.deepEqual(
    configuration.components.map((item) => `${item.key}.${item.instanceKey}`),
    ['meter.instance1']
  )
  assert.equal(configuration.components[0].connectionId, 't1')
  assert.deepEqual(
    configuration.properties.map((point) => point.key),
    ['meter.instance1.energy', 'meter.instance1.power']
  )
})

test('已接好线但还没点位的实例：连接与映射一致时沿用，把点位填进去', () => {
  const fresh = target()
  fresh.components = [component('meter', 'instance1', 'own')]
  fresh.connections = [
    connection('own', '本机', 'modbus-tcp://10.0.0.9:502'),
    connection('t1', '来源', 'modbus-tcp://10.0.0.5:502')
  ]
  const plan = planAssemblyCopy(source(), fresh, { connections: { c1: 'own' } })
  assert.deepEqual(plan.summary.reused, ['meter.instance1'])
  assert.deepEqual(plan.summary.renumbered, [])
  assert.equal(plan.configuration.components[0].connectionId, 'own')
  assert.ok(plan.configuration.properties.every((point) => point.connectionId === 'own'))
})

test('已接的线与会解析出来的不一样：换序号，绝不静默改掉现场接线', () => {
  const fresh = target()
  fresh.components = [component('meter', 'instance1', 'own')]
  fresh.connections = [
    connection('own', '本机', 'modbus-tcp://10.0.0.9:502'),
    connection('t1', '来源', 'modbus-tcp://10.0.0.5:502')
  ]
  const plan = planAssemblyCopy(source(), fresh, { connections: { c1: 't1' } })
  assert.deepEqual(plan.summary.reused, [])
  assert.deepEqual(plan.summary.renumbered, [
    { from: 'meter.instance1', to: 'meter.instance2' }
  ])
  assert.equal(plan.configuration.components[0].connectionId, 'own', '本设备的接线被改了')
  assert.ok(plan.configuration.properties.every((point) => point.connectionId === 't1'))
})

test('映射指向本设备已经不存在的连接：按副本兜底，不把来源 id 写进草稿', () => {
  const fresh = target()
  fresh.components = [component('meter', 'instance1', 'own')]
  fresh.connections = [connection('own', '本机', 'modbus-tcp://10.0.0.9:502')]
  const plan = planAssemblyCopy(source(), fresh, { connections: { c1: 'gone' } })
  const draft = plan.configuration.connections.find((item) => String(item.id).startsWith('draft:copy:'))
  assert.ok(draft, '映射失效时应当建副本')
  // 本设备那台接的是 own，映射给了个不存在的 id：说不清用户想怎样，就按「再装一台」处理，
  // 不动既有接线。
  assert.deepEqual(plan.summary.renumbered, [
    { from: 'meter.instance1', to: 'meter.instance2' }
  ])
  assert.equal(plan.configuration.components[0].connectionId, 'own')
  assert.equal(plan.configuration.components[1].connectionId, draft.id)
  assert.equal(plan.summary.dropped.properties, 0)
  assert.ok(plan.configuration.properties.every((point) => point.connectionId === draft.id))
})

test('映射里漏掉来源连接（UI 不可能发出，但别让悬空引用落地）：按副本兜底', () => {
  const plan = planAssemblyCopy(source(), target(), { connections: {} })
  assert.equal(plan.summary.dropped.properties, 0)
  const draft = plan.configuration.connections.find((item) => String(item.id).startsWith('draft:copy:'))
  assert.ok(draft, '映射缺失时应当建副本，而不是留一条指向来源的连接')
  assert.ok(plan.configuration.properties.every((point) => point.connectionId === draft.id))
})

test('已经有点位的实例不当作空壳：换序号，绝不覆盖既有绑定', () => {
  const current = target()
  current.components = [component('meter', 'instance1', 'own')]
  current.connections = [connection('own', '本机', 'modbus-tcp://10.0.0.9:502')]
  current.properties = [
    { key: 'meter.instance1.energy', connectionId: 'own', readAddress: 'holding-register:9:INT', scale: 1, offset: 0, quadratic: 0 }
  ]
  const { configuration, summary } = planAssemblyCopy(source(), current, {
    connections: { c1: 'own' }
  })
  assert.deepEqual(summary.reused, [])
  assert.deepEqual(summary.renumbered, [{ from: 'meter.instance1', to: 'meter.instance2' }])
  assert.equal(configuration.components[0].connectionId, 'own')
  assert.equal(
    configuration.properties[0].readAddress,
    'holding-register:9:INT',
    '本设备已有的点位被覆盖了'
  )
  assert.ok(
    configuration.properties
      .slice(1)
      .every((point) => point.key.startsWith('meter.instance2.'))
  )
})

test('沿用本设备实例时，该实例的物模型里没有的属性不硬挂（计入 missing）', () => {
  const fresh = target()
  // 本设备挂的是另一条仍指向旧模型的组件定义；同一条定义升级时保存会自动跟进，
  // 不能按实例上的旧 modelId 过滤（见下一条用例）。
  fresh.components = [{
    ...component('meter', 'instance1', null),
    catalogId: 'catalog-meter-old',
    connectionId: null
  }]
  fresh.connections = [connection('t1', '本机 A 柜', 'modbus-tcp://10.0.0.9:502')]
  const { configuration, summary } = planAssemblyCopy(source(), fresh, {
    connections: { c1: 't1' },
    // 这台表用的旧版模型只有 energy，没有 power（也没有 reset 动作 / alarm 事件）。
    instanceIdentifiers: { 'meter.instance1': { properties: ['energy'], actions: [], events: [] } }
  })
  assert.deepEqual(summary.reused, ['meter.instance1'])
  assert.deepEqual(summary.missing, { properties: 1, actions: 1, events: 1 })
  assert.deepEqual(summary.missingKeys, [
    'meter.instance1.power',
    'meter.instance1.reset',
    'meter.instance1.alarm'
  ])
  assert.deepEqual(configuration.properties.map((item) => item.key), ['meter.instance1.energy'])
  assert.equal(configuration.actions.length, 0)
  assert.equal(configuration.events.length, 0)
})

test('同一组件定义升级到新模型后，不按实例旧 modelId 误判缺项', () => {
  const fresh = target()
  fresh.components = [{ ...component('meter', 'instance1', null), connectionId: null }]
  fresh.connections = [connection('t1', '本机 A 柜', 'modbus-tcp://10.0.0.9:502')]
  const { configuration, summary } = planAssemblyCopy(source(), fresh, {
    connections: { c1: 't1' },
    // 实例视图还停在旧 modelId，但 catalogId 与来源相同：保存会解析到同一个
    // 最新模型，新版本多出来的属性/动作/事件都应照常落地。
    instanceIdentifiers: { 'meter.instance1': { properties: ['energy'], actions: [], events: [] } }
  })
  assert.deepEqual(summary.missing, { properties: 0, actions: 0, events: 0 })
  assert.deepEqual(summary.missingKeys, [])
  assert.deepEqual(configuration.properties.map((item) => item.key), [
    'meter.instance1.energy',
    'meter.instance1.power'
  ])
  assert.equal(configuration.actions.length, 1)
  assert.equal(configuration.events.length, 1)
})

test('动作步骤/事件条件引用的属性被跳过时，动作/事件也跳过（否则保存整体回滚）', () => {
  const fresh = target()
  fresh.components = [{
    ...component('meter', 'instance1', null),
    catalogId: 'catalog-meter-old',
    connectionId: null
  }]
  fresh.connections = [connection('t1', '本机 A 柜', 'modbus-tcp://10.0.0.9:502')]
  const { configuration, summary } = planAssemblyCopy(source(), fresh, {
    connections: { c1: 't1' },
    // power 不在这台的模型里：power 点位、引用 power 的事件、以及步骤引用 power 的动作
    // 都必须一起跳过，否则保存期会以「引用的属性尚未绑定 / 不可读」回滚整次保存。
    instanceIdentifiers: { 'meter.instance1': { properties: ['energy'], actions: [], events: [] } }
  })
  assert.deepEqual(configuration.properties.map((item) => item.key), ['meter.instance1.energy'])
  assert.equal(configuration.actions.length, 0)
  assert.equal(configuration.events.length, 0)
  assert.deepEqual(summary.missing, { properties: 1, actions: 1, events: 1 })
})

test('属性因连接缺失而跳过时，引用它的动作/事件计入 dropped 而不是 missing', () => {
  const from = source()
  // 来源的 power 挂在一条**已经不存在**的连接上（历史脏数据）。这个属性落不了地，
  // 引用它的动作步骤与事件条件也必须跳过，否则保存期以「引用的属性尚未绑定 / 不可读」回滚。
  from.properties = from.properties.map((point) =>
    point.key.endsWith('.power') ? { ...point, connectionId: 'gone' } : point
  )
  // 让动作步骤也引用 power：这样「属性落不了地 → 动作必须一起跳过」这一跳才被覆盖到。
  from.actions[0].steps[0].propertyKey = 'meter.instance1.power'
  const { configuration, summary } = planAssemblyCopy(from, target())
  assert.deepEqual(configuration.properties.map((item) => item.key), ['meter.instance1.energy'])
  assert.equal(configuration.actions.length, 0)
  assert.equal(configuration.events.length, 0)
  assert.deepEqual(summary.dropped, { properties: 1, actions: 1, events: 1 })
  assert.deepEqual(summary.missing, { properties: 0, actions: 0, events: 0 })
})

test('覆盖模式下不按本设备旧实例的能力过滤（那些实例即将被清掉）', () => {
  const current = target()
  current.components = [{ ...component('meter', 'instance1', null), connectionId: null }]
  current.connections = [connection('t1', '本机 A 柜', 'modbus-tcp://10.0.0.9:502')]
  const { configuration, summary } = planAssemblyCopy(source(), current, {
    mode: 'replace',
    connections: { c1: 't1' },
    instanceIdentifiers: {
      'meter.instance1': { properties: ['energy'], actions: [], events: [] }
    }
  })
  assert.deepEqual(summary.missing, { properties: 0, actions: 0, events: 0 })
  assert.equal(configuration.properties.length, 2)
  assert.equal(configuration.components.length, 1)
})

test('新建的实例不过滤：来源的物模型就是它的物模型', () => {
  const { configuration, summary } = planAssemblyCopy(source(), target(), {
    instanceIdentifiers: { 'meter.instance1': { properties: ['energy'], actions: [], events: [] } }
  })
  assert.deepEqual(summary.missing, { properties: 0, actions: 0, events: 0 })
  assert.equal(configuration.properties.length, 2)
})

test('保留点位现场参数（倍率/偏移/点类型/参数/历史精度）', () => {
  const { configuration } = planAssemblyCopy(source(), target())
  const energy = configuration.properties.find((point) => point.key.endsWith('.energy'))
  assert.equal(energy.scale, 10)
  assert.equal(energy.offset, 1)
  assert.equal(energy.pointType, 'NUMERIC')
  assert.deepEqual(energy.parameters, { remark: '累计电量' })
  assert.equal(energy.historyPrecision, 50)
  // 来源的节点 id 不能带过来：那是另一台设备的交互实例。
  // 但也不能空着 —— 保存期 `compileAssemblyPlan()` 要求「属性实例标识」非空且不重复，
  // 空 id 会让整次保存以「属性实例标识不能为空或重复」回滚。所以给一条 `draft:` 草稿标识，
  // 写侧按这个前缀判「新建」。
  assert.match(String(energy.id), /^draft:copy:point:\d+$/)
  assert.notEqual(energy.id, 'p1')
})

test('目标已有同键点位时保留目标、计入 duplicates', () => {
  const current = target()
  current.properties = [
    {
      key: 'meter.instance1.energy',
      connectionId: 'own',
      readAddress: 'holding-register:9:INT',
      scale: 1,
      offset: 0,
      quadratic: 0
    }
  ]
  current.connections = [connection('own', '本机', 'modbus-tcp://10.0.0.9:502')]
  // 目标没有实例，但已经有一条同键点位（换组件前留下的）：拷过来的同键行保留目标那份。
  const { configuration, summary } = planAssemblyCopy(source(), current, {
    connections: { c1: 'own' }
  })
  assert.equal(summary.components, 1)
  assert.equal(summary.duplicates.properties, 1)
  assert.ok(
    configuration.properties.some(
      (point) => point.key === 'meter.instance1.energy' && point.readAddress === 'holding-register:9:INT'
    )
  )
  assert.ok(
    configuration.properties.some(
      (point) => point.key === 'meter.instance1.power' && point.readAddress === 'holding-register:2:INT'
    )
  )
})

test('引用的连接在目标上解析不到时跳过该行，不留下悬空引用', () => {
  const from = source()
  from.properties.push({
    key: 'meter.instance1.orphan',
    connectionId: 'missing',
    readAddress: 'holding-register:3:INT',
    scale: 1,
    offset: 0,
    quadratic: 0
  })
  const { configuration, summary } = planAssemblyCopy(from, target())
  assert.equal(summary.dropped.properties, 1)
  assert.equal(
    configuration.properties.some((point) => point.key.endsWith('.orphan')),
    false
  )
})

test('覆盖模式清掉目标自己的组件与绑定，但不删共享连接', () => {
  const current = target()
  current.connections = [connection('own', '本机', 'modbus-tcp://10.0.0.9:502')]
  current.components = [component('light', 'instance1', 'own')]
  current.properties = [
    { key: 'light.instance1.color', connectionId: 'own', readAddress: 'coil:1:BOOL', scale: 1, offset: 0, quadratic: 0 }
  ]
  const { configuration } = planAssemblyCopy(source(), current, { mode: 'replace' })
  assert.deepEqual(
    configuration.components.map((item) => `${item.key}.${item.instanceKey}`),
    ['meter.instance1']
  )
  assert.equal(configuration.properties.some((point) => point.key.startsWith('light.')), false)
  // 连接是租户级节点，可能还有别的设备在用：覆盖不删它。
  assert.ok(configuration.connections.some((item) => item.id === 'own'))
})

test('旧版本体：目标没有本体时整段搬过来，无前缀点位也搬', () => {
  const from = source()
  from.modelId = 'model-core'
  from.protocol = { driverId: 'modbus-tcp', protocolCode: 'modbus-tcp', properties: [] }
  from.privateModel = JSON.stringify({ properties: { leak: {} } })
  from.connectionId = 'c1'
  from.properties.push({
    key: 'leak',
    connectionId: 'c1',
    readAddress: 'holding-register:8:BOOL',
    scale: 1,
    offset: 0,
    quadratic: 0
  })
  const { configuration, summary } = planAssemblyCopy(from, target())
  assert.equal(summary.core, 'copied')
  assert.equal(configuration.modelId, 'model-core')
  assert.equal(configuration.privateModel, from.privateModel)
  assert.ok(configuration.connectionId)
  assert.ok(configuration.properties.some((point) => point.key === 'leak'))
})

test('本设备已有本体、调用方又没给能力清单：整段跳过并明确说清（不造坏配置）', () => {
  // 读不到本设备这份本体的能力清单时，无从判断来源的键能不能安放 —— 硬挂上去会造出
  // 一份保存期以「属性不存在」整体回滚的配置，比不拷更糟。此时只能整段跳过。
  const from = source()
  from.modelId = 'model-core'
  from.properties.push({
    key: 'leak',
    connectionId: 'c1',
    readAddress: 'holding-register:8:BOOL',
    scale: 1,
    offset: 0,
    quadratic: 0
  })
  const current = target()
  current.modelId = 'model-own'
  const { configuration, summary } = planAssemblyCopy(from, current)
  assert.equal(summary.core, 'skipped')
  assert.equal(summary.corePoints, 1)
  assert.equal(configuration.modelId, 'model-own')
  assert.equal(configuration.properties.some((point) => point.key === 'leak'), false)
})

test('两台同型号设备（本设备已套过产品模板、点位空着）时，无前缀点位照抄进来', () => {
  // 这是「从别的设备拷贝」真正的现场：同一个型号两台表，地址表一模一样。
  // 本设备已经从产品模板套出来了，所以 modelId / protocol / privateModel 都在，点位空着。
  const from = source()
  from.components = []
  from.modelId = 'model-meter'
  from.protocol = { driverId: 'modbus-tcp', protocolCode: 'modbus-tcp', properties: [] }
  from.connectionId = 'c1'
  from.properties = [
    { id: 'sp1', key: 'power', connectionId: 'c1', readAddress: 'holding-register:11:INT', scale: 10, offset: 1, quadratic: 0 },
    { id: 'sp2', key: 'energy', connectionId: 'c1', readAddress: 'holding-register:12:INT', scale: 1, offset: 0, quadratic: 0 }
  ]
  from.actions = []
  from.events = []

  const current = target()
  current.modelId = 'model-meter'
  current.protocol = from.protocol
  current.connectionId = null
  current.connections = [connection('own', '本机 A 柜', 'modbus-tcp://10.0.0.9:502')]

  const { configuration, summary } = planAssemblyCopy(from, current, {
    connections: { c1: 'own' },
    coreIdentifiers: { properties: ['power', 'energy'], actions: [], events: [] }
  })
  assert.equal(summary.core, 'merged')
  assert.equal(summary.properties, 2)
  assert.equal(summary.corePoints, 0, '同型号两台的地址表不该被判成「无处安放」')
  assert.equal(configuration.modelId, 'model-meter', '本设备自己那份模型不能来源的覆盖')
  assert.equal(configuration.connectionId, 'own', '本体连接还得填上，否则点位没有落点')
  assert.deepEqual(
    configuration.properties.map((point) => `${point.key}@${point.connectionId}`),
    ['power@own', 'energy@own']
  )
  // 现场参数必须原样带过来：倍率/偏移抄错一位，读数就整批是错的。
  assert.equal(configuration.properties[0].scale, 10)
  assert.equal(configuration.properties[0].offset, 1)
  assert.ok(configuration.properties.every((point) => point.id.startsWith('draft:copy:point:')))
})

test('本设备只定了协议、还没选模型：不拿空清单把来源的每条点位都判成「切模型」', () => {
  // 本设备选了协议、物模型还没挑，本体的 affordance 恰好是 0 条。界面那一侧
  // （`CopyFromDevice.vue` 的 `coreIdentifiers`）必须**不给**清单，否则每条来源点位
  // 都会被判成「本设备这份模型里没有这个键」，提示用户去切模型版本 ——
  // 而真正的原因是本设备还没选模型。这里钉住纯函数的对应行为：
  // 不给 `coreIdentifiers` 时整段跳过（`skipped`），给了空清单则是逐条 `missing`。
  const from = source()
  from.components = []
  from.modelId = 'model-meter'
  from.connectionId = 'c1'
  from.properties = [
    { id: 'sp1', key: 'power', connectionId: 'c1', readAddress: 'holding-register:11:INT', scale: 1, offset: 0, quadratic: 0 }
  ]
  const current = target()
  current.protocol = { driverId: 'modbus-tcp', protocolCode: 'modbus-tcp', properties: [] }
  const skipped = planAssemblyCopy(from, current, { connections: { c1: 'own' } })
  assert.equal(skipped.summary.core, 'skipped')
  assert.equal(skipped.summary.corePoints, 1)
  assert.equal(skipped.summary.missing.properties, 0, '没给清单时不该冒充「模型版本缺项」')

  const empty = planAssemblyCopy(from, current, {
    connections: { c1: 'own' },
    coreIdentifiers: { properties: [], actions: [], events: [] }
  })
  assert.equal(empty.summary.core, 'merged')
  assert.equal(empty.summary.missing.properties, 1)
  assert.deepEqual(empty.summary.missingKeys, ['power'])
})

test('本设备已有本体、但这份模型里没有来源那个键：跳过并计入 missing（不静默回滚）', () => {
  const from = source()
  from.components = []
  from.modelId = 'model-meter'
  from.connectionId = 'c1'
  from.properties = [
    { id: 'sp1', key: 'power', connectionId: 'c1', readAddress: 'holding-register:11:INT', scale: 1, offset: 0, quadratic: 0 },
    { id: 'sp2', key: 'flow', connectionId: 'c1', readAddress: 'holding-register:12:INT', scale: 1, offset: 0, quadratic: 0 }
  ]
  const current = target()
  current.modelId = 'model-meter-old'
  const { configuration, summary } = planAssemblyCopy(from, current, {
    connections: { c1: 'own' },
    coreIdentifiers: { properties: ['power'], actions: [], events: [] }
  })
  assert.equal(summary.core, 'merged')
  assert.equal(summary.properties, 1)
  assert.equal(summary.missing.properties, 1)
  assert.deepEqual(summary.missingKeys, ['flow'])
  assert.deepEqual(configuration.properties.map((point) => point.key), ['power'])
})

test('明确选了「新建副本」就照办，只把「本设备已有同端点」记进摘要', () => {
  const current = target()
  current.connections = [connection('t1', '同一台网关', 'modbus-tcp://10.0.0.5:502')]
  const { configuration, summary } = planAssemblyCopy(source(), current, {
    connections: { c1: COPY_CONNECTION }
  })
  // 不改用户的选择：副本必须真的建出来，否则之后在副本上改端点会改到共享连接。
  const copied = configuration.connections.find((item) => String(item.id).startsWith('draft:copy:'))
  assert.ok(copied, '用户选了副本，草案里却没有副本')
  assert.equal(configuration.properties[0].connectionId, copied.id)
  assert.deepEqual(
    summary.duplicateCopies.map((item) => item.kind),
    ['existing']
  )
  assert.equal(summary.connections[0].action, 'copy')
})

test('来源自带两条同端点连接且都选副本时，第二条记入 duplicateCopies', () => {
  const from = source()
  from.connections.push(connection('c2', 'B 柜', 'modbus-tcp://10.0.0.5:502'))
  const { configuration, summary } = planAssemblyCopy(from, target())
  const drafts = configuration.connections.filter((item) => String(item.id).startsWith('draft:copy:'))
  assert.equal(drafts.length, 2)
  assert.deepEqual(
    summary.duplicateCopies.map((item) => item.kind),
    ['copy']
  )
  assert.equal(summary.duplicateCopies[0].targetId, drafts[0].id)
})

test('默认连接映射：唯一同协议连接直接复用', () => {
  const current = { connections: [connection('t1', '已接线', 'modbus-tcp://10.0.0.9:502')] }
  const mapping = defaultConnectionMapping(source(), current)
  assert.deepEqual(mapping, { c1: 't1' })
})

test('默认连接映射：同协议连接多于一条时新建副本（不猜是哪一条）', () => {
  const current = {
    connections: [
      connection('t1', 'A', 'modbus-tcp://10.0.0.9:502'),
      connection('t2', 'B', 'modbus-tcp://10.0.0.10:502')
    ]
  }
  assert.deepEqual(defaultConnectionMapping(source(), current), { c1: COPY_CONNECTION })
})

test('默认连接映射：协议不同不当作可复用', () => {
  const current = { connections: [connection('t1', '串口', 'modbus-rtu:///dev/ttyS1', 'modbus-rtu')] }
  assert.deepEqual(defaultConnectionMapping(source(), current), { c1: COPY_CONNECTION })
})

test('拷贝是一份新草稿：expectedRevision 取目标的（乐观锁按目标比）', () => {
  const { configuration } = planAssemblyCopy(source(), target())
  assert.equal(configuration.expectedRevision, '7')
})

// ---------------------------------------------------------------- changed 判据
//
// 「应用到草稿」能不能点，只认 `summary.changed`。曾经界面自己数
// `components + reused.length > 0`，把「新装了组件实例」当成唯一的改动形态：
// 来源只有本体能力（改造前建立的设备、一台 PLC 直连的简单设备）时那个表达式恒为 0，
// 按钮永远是灰的，而点位、连接与模型其实都能落地。下面四条把那个缺陷钉住。

test('来源只有本体能力（没有组件实例）时也算「有改动」', () => {
  const from = target()
  from.modelId = 'model-core'
  from.protocol = { driverId: 'plc4x:modbus-tcp', protocolCode: 'modbus-tcp', properties: [] }
  from.connectionId = 'c1'
  from.connections = [connection('c1', 'A 柜', 'modbus-tcp://10.0.0.5:502')]
  from.properties = [
    { key: 'leak', connectionId: 'c1', readAddress: 'holding-register:8:BOOL', scale: 1, offset: 0, quadratic: 0 }
  ]
  const { configuration, summary } = planAssemblyCopy(from, target())
  // 没有组件实例可数，但模型、连接与点位都落地了。
  assert.equal(summary.components, 0)
  assert.deepEqual(summary.reused, [])
  assert.equal(summary.properties, 1)
  assert.equal(configuration.properties[0].key, 'leak')
  assert.equal(summary.changed, true)
})

test('来源只有连接（没有模型、没有组件、没有点位）时也算「有改动」', () => {
  const from = target()
  from.connections = [connection('c1', 'A 柜', 'modbus-tcp://10.0.0.5:502')]
  const { summary } = planAssemblyCopy(from, target())
  assert.equal(summary.changed, true)
})

test('来源与目标完全一致时「没有改动」（否则点一次应用凭空多出未保存修改）', () => {
  const current = target()
  current.connections = [connection('t1', 'T', 'modbus-tcp://10.0.0.9:502')]
  const from = target()
  from.connections = [connection('t1', 'T', 'modbus-tcp://10.0.0.9:502')]
  assert.equal(planAssemblyCopy(from, current).summary.changed, false)
})

test('键序不同但内容相同仍算「没有改动」：比较按键名归一，不比 JSON 文本', () => {
  // 服务端读侧按 `data class` 声明序出键，前端草稿可能被 v-model 改过顺序。
  // 直接比 `JSON.stringify` 会把「同内容」判成「改了」，用户点一次应用就多一次 dirty。
  const current = {
    expectedRevision: '7',
    modelId: null,
    productId: null,
    components: [],
    connections: [connection('t1', 'T', 'modbus-tcp://10.0.0.9:502')],
    properties: [],
    actions: [],
    events: [],
    enabled: false,
    protocol: null,
    connectionId: null,
    privateModel: null
  }
  const reordered = {
    enabled: false,
    expectedRevision: '7',
    properties: [],
    events: [],
    actions: [],
    connections: [connection('t1', 'T', 'modbus-tcp://10.0.0.9:502')],
    components: [],
    productId: null,
    modelId: null,
    protocol: null,
    connectionId: null,
    privateModel: null
  }
  assert.equal(planAssemblyCopy(reordered, current).summary.changed, false)
})

test('拷来的点位各自拿一条唯一草稿 id，不与来源 id 或本设备已有 id 相撞', () => {
  // 保存期的「属性实例标识」判据对每条点位都要非空且互不重复。拷贝会剥掉来源的
  // 节点 id（那是另一台设备的交互实例），所以必须自己发一套。
  const current = target()
  current.properties = [
    { id: 'existing-binding', key: 'legacy.point', connectionId: 'own', readAddress: 'r0', scale: 1, offset: 0, quadratic: 0 }
  ]
  current.connections = [connection('own', '本机', 'modbus-tcp://10.0.0.9:502')]
  const { configuration } = planAssemblyCopy(source(), current, { connections: { c1: 'own' } })
  const ids = configuration.properties.map((point) => String(point.id ?? ''))
  assert.ok(ids.every((id) => id.length > 0), '有点位没有实例标识：' + JSON.stringify(ids))
  assert.equal(new Set(ids).size, ids.length, '点位实例标识重复：' + JSON.stringify(ids))
  // 来源的 `p1` / `p2` 一个都不能出现：它们是来源设备的节点号。
  assert.ok(!ids.includes('p1') && !ids.includes('p2'), '来源的节点 id 被带过来了：' + JSON.stringify(ids))
  assert.ok(ids.includes('existing-binding'), '本设备已有的点位 id 被改掉了：' + JSON.stringify(ids))
})

test('重复应用两次不会让两次的草稿 id 相撞（同一份草稿里 id 唯一）', () => {
  // 用户点两次「应用」是常见操作（第一次没看清、又点了一次）。第二次是在第一次的
  // 结果上追加，点位键已被 `duplicates` 挡住，但 id 集合必须仍然唯一。
  const first = planAssemblyCopy(source(), target()).configuration
  const second = planAssemblyCopy(source(), first, { connections: { c1: 'draft:copy:1' } }).configuration
  const ids = second.properties.map((point) => String(point.id ?? ''))
  assert.equal(new Set(ids).size, ids.length, '两次应用后点位实例标识重复：' + JSON.stringify(ids))
})

test('来源自身就有孤儿点位/动作/事件（前缀对不上实例）时跳过，不拖垮整次保存', () => {
  // 接入页把这类键列在「未归属点位」里让用户自行删除（它们确实无主）。如果拷贝把它们
  // 原样带过去，保存期 `compileAssemblyPlan()` 会以「属性不存在」等整体回滚 ——
  // 用户看到的是「拷贝成功、保存失败」，且不知道是哪一条。
  const from = source()
  from.properties.push({
    key: 'meter.instance9.ghost',
    connectionId: 'c1',
    readAddress: 'holding-register:9:INT',
    scale: 1,
    offset: 0,
    quadratic: 0
  })
  from.actions.push({
    id: 'a9',
    key: 'meter.instance9.reset',
    connectionId: 'c1',
    argumentKeys: [],
    steps: []
  })
  from.events.push({
    id: 'e9',
    key: 'meter.instance9.alarm',
    connectionId: 'c1',
    condition: { propertyKey: 'meter.instance9.ghost', operator: 'GREATER', value: 1 },
    intervalMillis: 1000
  })
  const { configuration, summary } = planAssemblyCopy(from, target())
  assert.deepEqual(summary.dropped, { properties: 1, actions: 1, events: 1 })
  assert.ok(!configuration.properties.some((item) => item.key.includes('instance9')))
  assert.ok(!configuration.actions.some((item) => item.key.includes('instance9')))
  assert.ok(!configuration.events.some((item) => item.key.includes('instance9')))
  // 正常的实例点位不受影响。
  assert.deepEqual(
    configuration.properties.map((item) => item.key),
    ['meter.instance1.energy', 'meter.instance1.power']
  )
})

test('来源没有任何组件却留着实例形状的无主键：同样按孤儿跳过', () => {
  // 改造过程中可能出现「组件被删掉了、点位还留在装配里」的中间态。
  // 判据不能只要求「第一段是现存组件键」——那时它一段都对不上。
  const from = target()
  from.connections = [connection('c1', 'A 柜', 'modbus-tcp://10.0.0.5:502')]
  from.properties = [
    { key: 'meter.instance9.ghost', connectionId: 'c1', readAddress: 'r', scale: 1, offset: 0, quadratic: 0 }
  ]
  const { configuration, summary } = planAssemblyCopy(from, target())
  assert.equal(summary.dropped.properties, 1)
  assert.equal(configuration.properties.length, 0)
})

test('本体能力里带点号的键不被误判成孤儿（私有能力是合法的无前缀键）', () => {
  // 私有能力与本体模型的键不带组件前缀，形状上可以含 `.`（例如 `pump.level`）。
  // 只按「有几段」判孤儿会把它吞掉，而它在来源里是合法的本体能力。
  const from = target()
  from.modelId = 'model-core'
  from.privateModel = JSON.stringify({ properties: { 'pump.level': { title: '液位' } } })
  from.connections = [connection('c1', 'A 柜', 'modbus-tcp://10.0.0.5:502')]
  from.connectionId = 'c1'
  from.properties = [
    { key: 'pump.level', connectionId: 'c1', readAddress: 'holding-register:1:INT', scale: 1, offset: 0, quadratic: 0 }
  ]
  const { configuration, summary } = planAssemblyCopy(from, target())
  assert.equal(summary.dropped.properties, 0)
  assert.deepEqual(configuration.properties.map((item) => item.key), ['pump.level'])
})
