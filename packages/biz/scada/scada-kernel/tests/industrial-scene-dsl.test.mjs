import test from 'node:test'
import assert from 'node:assert/strict'
import {
  INDUSTRIAL_SCENE_SCHEMA,
  GENERATION_INSTRUCTIONS,
  IndustrialSceneError,
  emptyIndustrialScene,
  exampleIndustrialScene,
  validateIndustrialScene
} from '../frontend/protocol/industrial-scene-dsl.mjs'

// strict 结构化输出（OpenAI Responses 的 text.format strict=true）只接受一个很窄的 Schema 子集，
// 违规时网关直接 400 invalid_json_schema —— 页面表现却是「模型请求失败」，看不出根因。
// 这些用例把「能过网关」变成可执行断言：每个 object 闭合、properties 全进 required、没有 allOf。
const NESTED = ['properties', '$defs', 'definitions']
const SINGLE = ['items', 'not', 'if', 'then', 'else', 'contains', 'propertyNames']
const MULTI = ['anyOf', 'oneOf', 'allOf', 'prefixItems']

function strictViolations(node, path = '$') {
  const violations = []
  if (Array.isArray(node)) {
    node.forEach((item, index) => violations.push(...strictViolations(item, `${path}[${index}]`)))
    return violations
  }
  if (node === null || typeof node !== 'object') {
    return violations
  }
  if ('allOf' in node) {
    violations.push(`${path}: allOf 不被 strict 接受`)
  }
  const types = Array.isArray(node.type) ? node.type : [node.type]
  if (types.includes('object')) {
    if (node.additionalProperties !== false) {
      violations.push(`${path}: object 必须写 additionalProperties: false`)
    }
    const keys = Object.keys(node.properties ?? {})
    if (keys.length === 0) {
      violations.push(`${path}: object 必须有 properties`)
    }
    const required = new Set(node.required ?? [])
    for (const key of keys) {
      if (!required.has(key)) {
        violations.push(`${path}.${key}: strict 要求 properties 全部进 required`)
      }
    }
  }
  for (const [key, value] of Object.entries(node)) {
    if (NESTED.includes(key)) {
      for (const [name, child] of Object.entries(value)) {
        violations.push(...strictViolations(child, `${path}.${key}.${name}`))
      }
    } else if (SINGLE.includes(key) || MULTI.includes(key)) {
      violations.push(...strictViolations(value, `${path}.${key}`))
    }
  }
  return violations
}

// 与 emptyIndustrialScene() 对齐的最小可编译文档；用例只覆盖其中一小块。
function scene(equipment = {}, pipelines = [])
{
  return {
    ...emptyIndustrialScene(),
    name: 'Scene',
    media: [{ id: 'sewage', name: '污水', color: '#1e88b8' }],
    equipment: [{
      id: 'basin-a',
      type: 'basin',
      label: '调节池',
      tag: '',
      position: [0, 2, 0],
      rotation: 0,
      size: [8, 4, 6],
      color: '#9aa7b4',
      params: { fill: 0.6, wall: 0.3, partitions: 1 },
      ports: [{ id: 'outlet', medium: 'sewage', direction: 'out', at: [4, 2, 0], diameter: 0.3 }],
      binding: {},
      ...equipment
    }],
    pipelines
  }
}

const rejectParams = (detail) => (error) =>
  error instanceof IndustrialSceneError && error.code === 'params' && error.detail.includes(detail)

test('schema 只使用 strict 子集', () => {
  assert.deepEqual(strictViolations(INDUSTRIAL_SCENE_SCHEMA), [])
})

test('strict 扫描能识别违规写法（负样本）', () => {
  assert.ok(strictViolations({ type: 'object' }).length > 0)
  assert.ok(strictViolations({ type: 'object', additionalProperties: false, properties: { a: { type: 'string' } } }).length > 0)
  assert.ok(strictViolations({ type: 'object', additionalProperties: true, properties: {}, required: [] }).length > 0)
  assert.ok(strictViolations({ allOf: [] }).length > 0)
})

test('params 用 null 表达「不适用」，校验后剔除', () => {
  const optional = {
    params: { fill: 0.6, wall: null, partitions: null, bridge: null, scraper: null, blades: null, wheel: null, waterColor: '#112233' }
  }
  assert.deepEqual(validateIndustrialScene(scene(optional)).equipment[0].params, { fill: 0.6, waterColor: '#112233' })

  const pump = {
    type: 'pump',
    size: [2, 1.2, 1.2],
    position: [0, 0.6, 0],
    params: { fill: null, wall: null, partitions: null, bridge: null, scraper: null, blades: null, wheel: null, waterColor: null },
    ports: [{ id: 'outlet', medium: 'sewage', direction: 'out', at: [1, 0.3, 0], diameter: 0.3 }]
  }
  assert.deepEqual(validateIndustrialScene(scene(pump)).equipment[0].params, {})
})

// 画布图元库已有 motor 符号（单端口 shaft），DSL 不支持它时转换桥只能报「不支持」。
test('motor 设备族可校验且没有工艺参数', () => {
  const motor = validateIndustrialScene(scene({
    type: 'motor',
    size: [1.6, 0.9, 0.9],
    position: [0, 0.45, 0],
    // 用例基类默认带 basin 的灰色；只有 null 才表示「未指定」，用于验证电机的默认色。
    color: null,
    params: { fill: null, wall: null, partitions: null, bridge: null, scraper: null, blades: null, wheel: null, waterColor: null },
    ports: []
  }))
  assert.equal(motor.equipment[0].type, 'motor')
  assert.deepEqual(motor.equipment[0].params, {})
  assert.equal(motor.equipment[0].color, '#8d99ae')
  assert.throws(() => validateIndustrialScene(scene({ type: 'motor', params: { fill: 0.5 } })), rejectParams('fill'))
  assert.throws(() => validateIndustrialScene(scene({ type: 'motor', params: { wheel: true } })), rejectParams('wheel'))
  assert.ok(INDUSTRIAL_SCENE_SCHEMA.properties.equipment.items.properties.type.enum.includes('motor'))
  assert.ok(GENERATION_INSTRUCTIONS.includes('motor 电动机'))
})

// 水处理常见但 2D 图元库原本没有对应设备族的三种设备：滤池、管壳式换热器、冷却塔。
// 它们是「图元能画、3D 无族可编译」的缺口，补族时必须同时锁住参数白名单与默认色。
const NO_PARAMS = {
  fill: null, wall: null, partitions: null, bridge: null, scraper: null, blades: null, wheel: null, waterColor: null
}

test('filter 设备族可校验，只接受滤池参数', () => {
  const value = validateIndustrialScene(scene({
    type: 'filter',
    size: [8, 3, 6],
    position: [0, 1.5, 0],
    color: null,
    params: { ...NO_PARAMS, fill: 0.6, wall: 0.3, waterColor: '#123456' },
    ports: []
  }))
  assert.equal(value.equipment[0].type, 'filter')
  assert.deepEqual(value.equipment[0].params, { fill: 0.6, wall: 0.3, waterColor: '#123456' })
  assert.equal(value.equipment[0].color, '#8fa3b8')
  // 滤池没有隔墙与搅拌桨：写进来必须报出具体键名，不能静默忽略。
  assert.throws(() => validateIndustrialScene(scene({ type: 'filter', params: { partitions: 1 } })), rejectParams('partitions'))
  assert.throws(() => validateIndustrialScene(scene({ type: 'filter', params: { blades: 4 } })), rejectParams('blades'))
  assert.throws(() => validateIndustrialScene(scene({ type: 'filter', params: { fill: 1.5 } })), rejectParams('fill'))
  assert.throws(() => validateIndustrialScene(scene({ type: 'filter', params: { wall: 0.01 } })), rejectParams('wall'))
})

test('heat-exchanger 设备族可校验且没有工艺参数', () => {
  const value = validateIndustrialScene(scene({
    type: 'heat-exchanger',
    size: [2, 2, 1.2],
    position: [0, 1, 0],
    color: null,
    params: { ...NO_PARAMS },
    ports: [
      { id: 'tube-in', medium: 'sewage', direction: 'in', at: [0, 0.8, 0], diameter: 0.15 },
      { id: 'shell-in', medium: 'sewage', direction: 'in', at: [-1, 0, 0], diameter: 0.15 }
    ]
  }))
  assert.equal(value.equipment[0].type, 'heat-exchanger')
  assert.deepEqual(value.equipment[0].params, {})
  assert.equal(value.equipment[0].color, '#b0b6c0')
  // 四个端口是图元的 cold/hot 语义，DSL 上仍按普通端口收发，不能因此放开 fill/wall。
  for (const key of ['fill', 'wall', 'waterColor', 'wheel']) {
    if (key === 'waterColor') continue
    assert.throws(() => validateIndustrialScene(scene({ type: 'heat-exchanger', params: { [key]: key === 'wheel' ? true : 0.5 } })), rejectParams(key))
  }
  assert.throws(() => validateIndustrialScene(scene({ type: 'heat-exchanger', params: { waterColor: '#123456' } })), rejectParams('waterColor'))
})

test('cooling-tower 设备族可校验，液位与水体色按塔盆语义', () => {
  const value = validateIndustrialScene(scene({
    type: 'cooling-tower',
    size: [6, 8, 6],
    position: [0, 4, 0],
    color: null,
    params: { ...NO_PARAMS, fill: 0.5, waterColor: '#1188cc' },
    ports: []
  }))
  assert.equal(value.equipment[0].type, 'cooling-tower')
  assert.deepEqual(value.equipment[0].params, { fill: 0.5, waterColor: '#1188cc' })
  assert.equal(value.equipment[0].color, '#9bb0a8')
  assert.throws(() => validateIndustrialScene(scene({ type: 'cooling-tower', params: { wall: 0.3 } })), rejectParams('wall'))
  assert.throws(() => validateIndustrialScene(scene({ type: 'cooling-tower', params: { fill: -0.1 } })), rejectParams('fill'))
})

test('三个新设备族进入 strict Schema 枚举与生成提示词', () => {
  const enumValues = INDUSTRIAL_SCENE_SCHEMA.properties.equipment.items.properties.type.enum
  for (const type of ['filter', 'heat-exchanger', 'cooling-tower']) {
    assert.ok(enumValues.includes(type), type)
  }
  // 提示词里必须点名类型与可用参数，否则模型只会挑它见过的 basin/tank。
  assert.ok(GENERATION_INSTRUCTIONS.includes('filter 滤池'))
  assert.ok(GENERATION_INSTRUCTIONS.includes('heat-exchanger 换热器'))
  assert.ok(GENERATION_INSTRUCTIONS.includes('cooling-tower 冷却塔'))
  assert.ok(GENERATION_INSTRUCTIONS.includes('waterColor 只属于 basin/circular-basin/tank/filter/cooling-tower'))
})

test('binding / site.grid 的 null 归一化', () => {
  const value = validateIndustrialScene(scene({ binding: { level: null, running: null, state: null } }))
  assert.deepEqual(value.equipment[0].binding, {})
  assert.equal(value.site.grid, true)

  const bound = validateIndustrialScene(scene({ binding: { level: 'basin-a.level', running: null, state: null } }))
  assert.deepEqual(bound.equipment[0].binding, { level: 'basin-a.level' })
})

test('pipeline.rack 为 null 时归一化为 undefined', () => {
  const ports = [
    { id: 'outlet', medium: 'sewage', direction: 'out', at: [4, 2, 0], diameter: 0.3 },
    { id: 'inlet', medium: 'sewage', direction: 'in', at: [-4, 2, 0], diameter: 0.3 }
  ]
  const value = validateIndustrialScene(scene({ ports }, [{
    id: 'line-1',
    medium: 'sewage',
    label: '',
    diameter: 0.3,
    from: { equipment: 'basin-a', port: 'outlet' },
    to: { equipment: 'basin-a', port: 'inlet' },
    waypoints: [],
    rack: null
  }]))
  assert.equal(value.pipelines[0].rack, undefined)
})

test('waterColor 只允许写在读取它的设备类型上', () => {
  assert.doesNotThrow(() => validateIndustrialScene(scene({ params: { fill: 0.6, waterColor: '#112233' } })))
  // 曾经 PARAM_STRINGS 写成 { waterColor: true } 再用 PARAM_STRINGS[type] 取值 → 恒为 undefined，
  // 任何带 waterColor 的输出都被误判为非法参数。
  assert.throws(() => validateIndustrialScene(scene({ type: 'pump', params: { waterColor: '#112233' } })), rejectParams('waterColor'))
})

test('类型不支持的参数被拒绝并指出键名', () => {
  assert.throws(() => validateIndustrialScene(scene({ params: { fill: 0.6, bridge: true } })), rejectParams('bridge'))
  assert.throws(() => validateIndustrialScene(scene({ type: 'pump', params: { fill: 0.5 } })), rejectParams('fill'))
  assert.throws(() => validateIndustrialScene(scene({ params: { fill: 2 } })), rejectParams('fill'))
})

test('设备必须完整落在厂区内', () => {
  const outside = { size: [12, 5, 10], position: [20, 2, 0] }
  assert.throws(
    () => validateIndustrialScene({ ...scene(outside), site: { width: 40, depth: 30, grid: true } }),
    (error) => error.code === 'site'
  )
})

test('管线自环被拒绝', () => {
  // 模型曾把「二沉池出水」接成 secondary_clarifier.outlet → 同一端口，校验必须拦住并指出是哪条管线。
  const ports = [{ id: 'outlet', medium: 'sewage', direction: 'out', at: [4, 2, 0], diameter: 0.3 }]
  assert.throws(
    () => validateIndustrialScene(scene({ ports }, [{
      id: 'line-loop',
      medium: 'sewage',
      label: '',
      diameter: 0.3,
      from: { equipment: 'basin-a', port: 'outlet' },
      to: { equipment: 'basin-a', port: 'outlet' },
      waypoints: [],
      rack: null
    }])),
    (error) => error.code === 'pipeline' && error.detail.endsWith('.loop')
  )
})

test('提示词给出带余量的边界不等式', () => {
  // 只写「留 2 米余量」时模型会把设备摆到边界外 1 米；提示词必须给出可代入的数字示例。
  assert.ok(GENERATION_INSTRUCTIONS.includes('<= site.width / 2 - 2'))
  assert.ok(GENERATION_INSTRUCTIONS.includes('<= site.depth / 2 - 2'))
  assert.ok(GENERATION_INSTRUCTIONS.includes('[14, 2.5, 8]'))
})

test('示例场景仍然通过校验', () => {
  const value = exampleIndustrialScene()
  assert.ok(value.equipment.length >= 10)
  assert.ok(value.pipelines.length > 0)
})

test('提示词可原样写进迁移 SQL', () => {
  assert.equal(GENERATION_INSTRUCTIONS.includes('${'), false)
  assert.equal(GENERATION_INSTRUCTIONS.includes('$json$'), false)
  assert.equal(GENERATION_INSTRUCTIONS.includes('$text$'), false)
})
