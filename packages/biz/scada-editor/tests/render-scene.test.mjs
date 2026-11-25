import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compositionLayers, compositionGeometry } from '../frontend/graphics/composition/render-scene.mjs'
const node = (id, symbol, extra = {}) => ({
  id,
  symbol,
  x: 10,
  y: 20,
  scale: 1,
  rotation: 0,
  ...extra
})
const scene = (nodes) => ({
  version: 1,
  width: 320,
  height: 240,
  nodes,
  shapes: [],
  connections: []
})
const leaf = {
  ports: [
    { id: 'in', x: 0, y: 16 },
    { id: 'out', x: 32, y: 16 }
  ],
  code: 'leaf',
  width: 32,
  height: 32,
  parts: [{ d: 'M0 0L32 32' }]
}
const compound = {
  code: 'group',
  width: 320,
  height: 240,
  composition: {
    version: 1,
    scene: scene([node('child', 'leaf')]),
    definitions: [leaf]
  }
}
test('实例快照优先且相同子标识隔离，不改源定义', () => {
  const input = scene([
    node('one', 'group', { symbolSnapshot: compound }),
    node('two', 'group', { symbolSnapshot: compound })
  ])
  const before = JSON.stringify(input)
  const { layers, parents } = compositionLayers(input, [{ ...compound, composition: undefined }])
  assert.equal(layers.length, 3)
  assert.notEqual(layers[1].scene.nodes[0].id, layers[2].scene.nodes[0].id)
  assert.equal(layers[1].scene.nodes[0].symbolSnapshot, leaf)
  assert.equal(parents.get(layers[1].scene.nodes[0].id), 'one')
  assert.equal(JSON.stringify(input), before)
})
test('覆盖层与父实例移动旋转缩放保持相同坐标', () => {
  const geometry = compositionGeometry(
    node('child', 'leaf'),
    new Map([['parent', { x: 100, y: 200, rotation: 90, scaleX: 2 }]]),
    new Map([['child', 'parent']])
  )
  assert.ok(Math.abs(geometry.x - 60) < 1e-9)
  assert.ok(Math.abs(geometry.y - 220) < 1e-9)
  assert.equal(geometry.scale, 2)
  assert.equal(geometry.rotation, 90)
})
test('循环、深度和展开数量防护', () => {
  const cyclic = structuredClone(compound)
  cyclic.composition.scene = scene([node('cycle', 'group')])
  cyclic.composition.definitions = [cyclic]
  assert.deepEqual(
    compositionLayers(scene([node('root', 'group')]), [cyclic]).issues.map((item) => [
      item.path,
      item.reason
    ]),
    [['root/cycle', 'cycle']]
  )
  const wide = {
    ...compound,
    composition: {
      ...compound.composition,
      scene: scene(Array.from({ length: 501 }, (_, i) => node(String(i), 'leaf')))
    }
  }
  assert.equal(compositionLayers(scene([node('root', 'group')]), [wide]).issues[0].reason, 'budget')
  let deep = leaf
  for (let i = 0; i < 9; i++)
    deep = {
      ...compound,
      code: `c${i}`,
      composition: {
        version: 1,
        scene: scene([node('n', deep.code)]),
        definitions: [deep]
      }
    }
  assert.equal(
    compositionLayers(scene([node('root', deep.code)]), [deep]).issues[0].reason,
    'depth'
  )
})
test('嵌套连接只引用所在实例的子对象，保留局部形状坐标', () => {
  const inner = structuredClone(compound)
  inner.composition.scene.nodes.push(node('second', 'leaf'))
  inner.composition.scene.connections.push({
    id: 'wire',
    from: { node: 'child', port: 'out' },
    to: { node: 'second', port: 'in' }
  })
  inner.composition.scene.shapes.push({
    id: 'shape',
    x: 4,
    y: 8,
    scale: 1,
    rotation: 0
  })
  const outer = {
    ...compound,
    code: 'outer',
    composition: {
      version: 1,
      scene: scene([node('inner', 'group')]),
      definitions: [inner]
    }
  }
  const { layers, parents } = compositionLayers(scene([node('root', 'outer')]), [outer])
  const local = layers[2].scene
  assert.equal(local.connections[0].from.node, local.nodes[0].id)
  assert.equal(local.connections[0].to.node, local.nodes[1].id)
  assert.equal(local.shapes[0].x, 4)
  assert.equal(parents.get(local.shapes[0].id), layers[1].scene.nodes[0].id)
})

test('C2.3 坏依赖只占位本实例，正常兄弟继续展开且源图不变', () => {
  const broken = { ...compound, composition: { ...compound.composition, definitions: [] } }
  const input = scene([
    node('broken', 'group', { symbolSnapshot: broken }),
    node('healthy', 'group', { symbolSnapshot: compound })
  ])
  const before = JSON.stringify(input)
  const result = compositionLayers(input, [])
  assert.deepEqual(result.issues, [
    { nodeId: '["broken","child"]', path: 'broken/child', reason: 'missingDefinition' }
  ])
  assert.equal(result.layers[1].scene.nodes[0].symbolSnapshot.parts[0].text, '!')
  assert.equal(result.layers[2].scene.nodes[0].symbolSnapshot, leaf)
  assert.equal(JSON.stringify(input), before)
})

test('C2.3 未注册宿主组件给出实例路径，不静默替换成别的组件', () => {
  const component = { ...leaf, component: { key: 'unavailable' } }
  const definition = {
    ...compound,
    composition: { ...compound.composition, definitions: [component] }
  }
  const result = compositionLayers(scene([node('root', 'group')]), [definition], {
    hasComponent: () => false
  })
  assert.equal(result.issues[0].reason, 'missingComponent')
  assert.equal(result.issues[0].path, 'root/child')
  assert.equal(result.layers[1].scene.nodes[0].symbolSnapshot.component, undefined)
})

test('C2.3 损坏的子场景结构只占位该分支，正常兄弟仍可展开', () => {
  const invalid = [
    { scene: { ...scene([]), nodes: [null] }, definitions: [leaf] },
    { scene: scene([node('child', 'leaf')]), definitions: [null] },
    { scene: { ...scene([]), connections: [null] }, definitions: [] },
    { scene: { ...scene([]), connections: [{ id: 'bad', from: null, to: {} }] }, definitions: [] },
    { scene: scene([node('child', 'leaf'), node('child', 'leaf')]), definitions: [leaf] }
  ]
  for (const composition of invalid) {
    const broken = { ...compound, composition: { version: 1, ...composition } }
    const input = scene([
      node('broken', 'group', { symbolSnapshot: broken }),
      node('healthy', 'group', { symbolSnapshot: compound })
    ])
    const before = JSON.stringify(input)
    const result = compositionLayers(input, [])
    assert.deepEqual(result.issues, [
      { nodeId: 'broken', path: 'broken', reason: 'invalidComposition' }
    ])
    assert.equal(result.layers[0].scene.nodes[0].symbolSnapshot.parts[0].text, '!')
    assert.equal(result.layers[1].scene.nodes[0].symbolSnapshot, leaf)
    assert.equal(JSON.stringify(input), before)
  }
})
