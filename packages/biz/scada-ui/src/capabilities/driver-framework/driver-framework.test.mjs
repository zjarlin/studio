import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CONNECTION_METHODS,
  DRIVER_CATEGORIES,
  createDriverRegistry,
  createDriverScheduler,
  defineDriver
} from './driver-framework.mjs'

// 白皮书 §5.5.1 数据采集：二十余大类驱动协议、四种连接方式、驱动框架与协议分离。

test('驱动大类覆盖白皮书列出的常见类别且达二十类以上', () => {
  const codes = DRIVER_CATEGORIES.map((item) => item.code)
  for (const expected of ['OPC_UA', 'OPC_DA', 'MODBUS', 'PLC', 'DCS', 'POWER', 'ENVIRONMENT', 'SMART_MODULE', 'SMART_METER']) {
    assert.ok(codes.includes(expected), `缺少大类 ${expected}`)
  }
  assert.ok(DRIVER_CATEGORIES.length >= 20)
})

test('连接方式覆盖 TCP、UDP、串口与 GPRS', () => {
  assert.deepEqual(CONNECTION_METHODS.map((item) => item.code).sort(), ['GPRS', 'SERIAL', 'TCP', 'UDP'])
})

test('defineDriver 校验编码、大类与连接方式', () => {
  const driver = defineDriver({ code: 'modbus_tcp', category: 'modbus' })
  assert.equal(driver.code, 'MODBUS_TCP')
  assert.equal(driver.category, 'MODBUS')
  assert.deepEqual(driver.methods, ['TCP'])
  assert.throws(() => defineDriver({ code: '', category: 'MODBUS' }), /缺少编码/)
  assert.throws(() => defineDriver({ code: 'x', category: 'NOPE' }), /未知驱动大类/)
  assert.throws(() => defineDriver({ code: 'x', category: 'MODBUS', methods: ['NOPE'] }), /未知连接方式/)
  assert.throws(() => defineDriver({ code: 'x', category: 'MODBUS', methods: [] }), /至少需要一种连接方式/)
  assert.throws(() => defineDriver({ code: 'x', category: 'MODBUS', parse: 'nope' }), /协议解析必须是函数/)
})

test('注册表集中控制驱动：登记、查询、按大类/连接方式检索', () => {
  const registry = createDriverRegistry()
  registry.register({ code: 'MODBUS_TCP', category: 'MODBUS', methods: ['TCP'] })
  registry.register({ code: 'S7', category: 'PLC', methods: ['TCP', 'SERIAL'] })
  registry.register({ code: 'DLT645', category: 'SMART_METER', methods: ['SERIAL'] })
  assert.equal(registry.get('modbus_tcp').category, 'MODBUS')
  assert.equal(registry.get('nope'), null)
  assert.deepEqual(registry.byCategory('PLC').map((item) => item.code), ['S7'])
  // S7 支持串口
  assert.deepEqual(registry.byMethod('SERIAL').map((item) => item.code).sort(), ['DLT645', 'S7'])
  const summary = registry.summary()
  assert.equal(summary.total, 3)
  assert.equal(summary.categories, 3)
})

test('注册表拒绝重复登记，可注销，且不暴露解析函数', () => {
  const registry = createDriverRegistry()
  registry.register({ code: 'M', category: 'MODBUS' })
  assert.throws(() => registry.register({ code: 'm', category: 'MODBUS' }), /驱动已注册/)
  assert.equal(registry.unregister('m'), true)
  assert.equal(registry.unregister('m'), false)
  // list 结果不含 parse 函数
  registry.register({ code: 'N', category: 'PLC' })
  assert.equal('parse' in registry.list()[0], false)
})

test('定制驱动与大类 CUSTOM：只要提供协议即可接入，集中控制无额外程序', () => {
  const registry = createDriverRegistry()
  const custom = defineDriver({
    code: 'VENDOR_X',
    category: 'CUSTOM',
    label: '某厂商私有协议',
    methods: ['TCP', 'GPRS'],
    parse: (frame) => ({ key: 'x', value: frame })
  })
  registry.register(custom)
  // 定制驱动同样出现在集中清单里，无需额外运行程序的概念由注册表统一体现。
  assert.deepEqual(registry.byCategory('CUSTOM').map((item) => item.code), ['VENDOR_X'])
  assert.equal(registry.summary().total, 1)
})

test('驱动框架与协议分离：调度负责重试，驱动只负责解析', () => {
  const scheduler = createDriverScheduler({ retries: 2 })
  const driver = defineDriver({
    code: 'MODBUS_TCP',
    category: 'MODBUS',
    parse: (frame) => [{ key: frame.tag, value: frame.value }]
  })
  // 正常一次成功
  const ok = scheduler.collect(driver, () => ({ tag: 'temp', value: 25 }))
  assert.equal(ok.ok, true)
  assert.equal(ok.attempts, 1)
  assert.equal(ok.readings[0].key, 'temp')
})

test('采集失败由框架按重试策略处理', () => {
  const scheduler = createDriverScheduler({ retries: 2 })
  const driver = defineDriver({ code: 'D', category: 'MODBUS', parse: (frame) => frame })
  let calls = 0
  const result = scheduler.collect(driver, () => {
    calls += 1
    if (calls < 3) throw new Error('timeout')
    return { key: 'a', value: 1 }
  })
  assert.equal(result.ok, true)
  assert.equal(result.attempts, 3)
})

test('重试耗尽后返回失败与最后错误', () => {
  const scheduler = createDriverScheduler({ retries: 1 })
  const driver = defineDriver({ code: 'D', category: 'MODBUS', parse: () => { throw new Error('bad frame') } })
  const result = scheduler.collect(driver, () => 'frame')
  assert.equal(result.ok, false)
  assert.equal(result.attempts, 2)
  assert.match(result.error, /bad frame/)
})

test('调度策略可配置并校验', () => {
  assert.deepEqual(createDriverScheduler().policy(), { retries: 2, timeoutMillis: 3000 })
  assert.throws(() => createDriverScheduler({ retries: -1 }), /重试次数/)
  assert.throws(() => createDriverScheduler({ timeoutMillis: 0 }), /超时/)
})

test('decode 直接把一帧交给驱动解析，含多读数与质量', () => {
  const scheduler = createDriverScheduler()
  const driver = defineDriver({
    code: 'D',
    category: 'SMART_METER',
    parse: () => [
      { key: 'voltage', value: 220, quality: 'OK' },
      { key: 'current', value: null, quality: 'BAD' }
    ]
  })
  const result = scheduler.decode(driver, 'frame')
  assert.equal(result.ok, true)
  assert.equal(result.readings.length, 2)
  assert.equal(result.readings[1].quality, 'BAD')
})

test('decode 校验读数缺少位号', () => {
  const scheduler = createDriverScheduler()
  const driver = defineDriver({ code: 'D', category: 'MODBUS', parse: () => [{ value: 1 }] })
  const result = scheduler.decode(driver, 'frame')
  assert.equal(result.ok, false)
  assert.match(result.error, /缺少位号/)
})

test('综合场景：多驱动注册 + 采集，框架统一调度', () => {
  const registry = createDriverRegistry()
  registry.register({ code: 'MODBUS_TCP', category: 'MODBUS', methods: ['TCP'], parse: (frame) => ({ key: frame.k, value: frame.v }) })
  registry.register({ code: 'IEC104', category: 'POWER', methods: ['TCP'], parse: (frame) => ({ key: frame.k, value: frame.v }) })
  const scheduler = createDriverScheduler({ retries: 1 })
  for (const code of ['MODBUS_TCP', 'IEC104']) {
    const driver = registry.get(code)
    const outcome = scheduler.collect(driver, () => ({ k: code.toLowerCase(), v: 42 }))
    assert.equal(outcome.ok, true)
    assert.equal(outcome.readings[0].value, 42)
  }
  assert.equal(registry.summary().total, 2)
})
