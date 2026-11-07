import assert from 'node:assert/strict'
import test from 'node:test'
import {
  COMPONENT_CAPABILITIES,
  COMPONENT_KINDS,
  SDK_PACKAGES,
  createComponentRegistry,
  createGalleryRegistry,
  defineComponent,
  defineDriverPackage,
  defineGallery,
  packageCatalog,
  runDriverParse
} from './sdk-packages.mjs'

// 白皮书 §5.7.13 客户端二次开发：组件开发包、图库开发包与驱动开发包。

test('三类开发包齐全', () => {
  assert.deepEqual(packageCatalog().map((item) => item.code).sort(), ['COMPONENT', 'DRIVER', 'GALLERY'])
})

test('组件开发包分数据库组件与界面组件', () => {
  assert.deepEqual(Object.values(COMPONENT_KINDS).sort(), ['DATABASE', 'UI'])
  // 组件开发包提供的能力
  for (const expected of ['FRAMEWORK', 'METHODS', 'STORAGE', 'MESSAGE', 'DB_COMMUNICATION']) {
    assert.ok(COMPONENT_CAPABILITIES.includes(expected))
  }
})

test('defineComponent 校验编码、类型与能力', () => {
  const component = defineComponent({ code: 'LevelPoint', kind: 'database', capabilities: ['FRAMEWORK', 'STORAGE'] })
  assert.equal(component.kind, 'DATABASE')
  assert.throws(() => defineComponent({ code: '', kind: 'DATABASE' }), /缺少编码/)
  assert.throws(() => defineComponent({ code: 'x', kind: 'NOPE' }), /未知组件类型/)
  assert.throws(() => defineComponent({ code: 'x', kind: 'UI', capabilities: ['NOPE'] }), /未知组件能力/)
  assert.throws(() => defineComponent({ code: 'x', kind: 'UI', draw: 'nope' }), /draw 必须是函数/)
})

test('组件自定义属性与方法可在脚本中引用', () => {
  const registry = createComponentRegistry()
  registry.register({
    code: 'Gauge',
    kind: 'UI',
    properties: { min: 'number', max: 'number', unit: { type: 'string' } },
    methods: { setValue: { returns: 'void', params: ['number'] } }
  })
  const members = registry.scriptMembers('Gauge')
  assert.deepEqual(members.properties.map((item) => item.name).sort(), ['max', 'min', 'unit'])
  assert.equal(members.properties.find((item) => item.name === 'min').type, 'number')
  assert.equal(members.methods[0].name, 'setValue')
  assert.equal(members.methods[0].returns, 'void')
})

test('组件注册表登记、按类型检索并拒绝重复', () => {
  const registry = createComponentRegistry()
  registry.register({ code: 'LevelPoint', kind: 'DATABASE' })
  registry.register({ code: 'Gauge', kind: 'UI' })
  assert.throws(() => registry.register({ code: 'Gauge', kind: 'UI' }), /组件已注册/)
  assert.deepEqual(registry.byKind('DATABASE').map((item) => item.code), ['LevelPoint'])
  assert.equal(registry.list().length, 2)
  assert.equal(registry.get('Gauge').kind, 'UI')
  assert.throws(() => registry.scriptMembers('NOPE'), /未注册/)
})

test('自定义图库无需编写代码即可制作', () => {
  const item = defineGallery({
    code: 'tank',
    name: '储罐',
    primitives: [
      { shape: 'rect', x: 0, y: 0, width: 60, height: 100, fill: '#888' },
      { shape: 'text', x: 5, y: 105, text: '${tag}' }
    ],
    bindings: ['tag', 'level']
  })
  assert.equal(item.primitives.length, 2)
  assert.deepEqual(item.bindings, ['tag', 'level'])
  assert.throws(() => defineGallery({ code: 'x', name: 'x', primitives: [] }), /至少需要一个图元/)
  assert.throws(() => defineGallery({ code: '', name: 'x', primitives: [{ shape: 'rect' }] }), /缺少编码/)
  assert.throws(() => defineGallery({ code: 'x', name: '', primitives: [{ shape: 'rect' }] }), /缺少名称/)
})

test('图库注册表含内置项并可新增自定义项', () => {
  const registry = createGalleryRegistry([{ code: 'pump', name: '泵', primitives: [{ shape: 'circle' }], bindings: [] }])
  assert.equal(registry.count(), 1)
  registry.define({ code: 'tank', name: '储罐', primitives: [{ shape: 'rect' }], bindings: ['tag'] })
  assert.equal(registry.count(), 2)
  assert.throws(() => registry.define({ code: 'pump', name: 'x', primitives: [{ shape: 'rect' }] }), /已存在/)
  assert.equal(registry.list().length, 2)
})

test('驱动开发包要求 C++、只关心协议本身', () => {
  const driver = defineDriverPackage({ code: 'VENDOR', protocol: 'vendor-v1', parse: (frame) => ({ key: frame.k, value: frame.v }) })
  assert.equal(driver.language, 'CPP')
  assert.deepEqual(driver.frameworkResponsibilities, ['SYSTEM_INTERACTION', 'SCHEDULING', 'FAULT_HANDLING'])
  assert.equal(runDriverParse(driver, { k: 'temp', v: 25 }).value, 25)
})

test('驱动开发包校验语言与协议', () => {
  assert.throws(() => defineDriverPackage({ code: 'x', protocol: 'p', parse: () => {} , language: 'RUST' }), /要求 C\+\+ 经验/)
  assert.throws(() => defineDriverPackage({ code: 'x', protocol: '', parse: () => {} }), /缺少协议标识/)
  assert.throws(() => defineDriverPackage({ code: 'x', protocol: 'p' }), /协议解析必须是函数/)
  assert.throws(() => runDriverParse({}, 'frame'), /不是有效的驱动开发包/)
})

test('综合场景：自定义点类型组件 + 自定义图元 + 自定义驱动协同扩展', () => {
  // 组件开发包：新点类型
  const components = createComponentRegistry()
  components.register({ code: 'FlowPoint', kind: 'DATABASE', capabilities: ['FRAMEWORK', 'STORAGE'], properties: { unit: 'string' } })
  // 图库开发包：无代码制作图元
  const gallery = createGalleryRegistry()
  gallery.define({ code: 'flowIcon', name: '流量图标', primitives: [{ shape: 'circle', fill: '#0af' }, { shape: 'text', text: '${flow}' }], bindings: ['flow'] })
  // 驱动开发包：新增硬件支持
  const driver = defineDriverPackage({ code: 'FLOWMETER', protocol: 'flow-v1', parse: (frame) => [{ key: 'flow', value: frame }] })
  assert.equal(components.scriptMembers('FlowPoint').properties[0].name, 'unit')
  assert.equal(gallery.count(), 1)
  assert.equal(runDriverParse(driver, 42)[0].value, 42)
})
