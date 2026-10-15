import assert from 'node:assert/strict'
import test from 'node:test'
import {
  addConnection,
  applyAutoLayout,
  connectionKey,
  createNode,
  emptyFlowDocument,
  flowConnectionPaths,
  FLOW_NODE_CATALOG,
  FLOW_NODE_SIZE,
  nearestPort,
  nodeFields,
  normalizeFlowDocument,
  portPosition,
  removeNode,
  updateNodeConfig,
  validateFlowDocument
} from './flow-graph.mjs'

const documentWith = (...nodes) => ({
  nodes,
  connections: [],
  variables: []
})

test('createNode 拒绝未知类型并填充目录默认值', () => {
  const node = createNode('CONDITION', { x: 10, y: 20 })
  assert.equal(node.type, 'CONDITION')
  assert.equal(node.name, '条件')
  assert.equal(node.positionX, 10)
  assert.equal(node.positionY, 20)
  assert.deepEqual(node.config, {})
  assert.throws(() => createNode('UNKNOWN'), /未知流程节点类型/)
})

test('validateFlowDocument 接受空文档与合法链路', () => {
  assert.deepEqual(validateFlowDocument(emptyFlowDocument()), [])
  const document = documentWith(
    createNode('INJECT', { nodeId: 'a' }),
    createNode('LOG', { nodeId: 'b' })
  )
  const linked = addConnection(document, 'a', 'out', 'b', 'in').document
  assert.deepEqual(validateFlowDocument(linked), [])
})

test('validateFlowDocument 报告重复标识、未知类型与悬空连线', () => {
  const duplicated = documentWith(
    createNode('INJECT', { nodeId: 'dup' }),
    createNode('LOG', { nodeId: 'dup' })
  )
  assert.ok(validateFlowDocument(duplicated).some((error) => error.includes('重复')))

  const unknown = documentWith({ nodeId: 'x', type: 'NOPE', name: 'x', positionX: 0, positionY: 0 })
  assert.ok(validateFlowDocument(unknown).some((error) => error.includes('未知节点类型')))

  const dangling = {
    nodes: [createNode('INJECT', { nodeId: 'a' })],
    connections: [
      { connectionId: 'k', fromNodeId: 'a', fromPort: 'out', toNodeId: 'missing', toPort: 'in' }
    ],
    variables: []
  }
  assert.ok(validateFlowDocument(dangling).some((error) => error.includes('连线端点不存在')))
})

test('validateFlowDocument 检测有向环', () => {
  const document = documentWith(
    createNode('FUNCTION', { nodeId: 'a' }),
    createNode('FUNCTION', { nodeId: 'b' })
  )
  const cyclic = {
    nodes: document.nodes,
    connections: [
      { connectionId: '1', fromNodeId: 'a', fromPort: 'out', toNodeId: 'b', toPort: 'in' },
      { connectionId: '2', fromNodeId: 'b', fromPort: 'out', toNodeId: 'a', toPort: 'in' }
    ],
    variables: []
  }
  assert.ok(validateFlowDocument(cyclic).some((error) => error.includes('环')))
})

test('addConnection 拒绝自连、重复与成环', () => {
  const document = documentWith(
    createNode('INJECT', { nodeId: 'a' }),
    createNode('FUNCTION', { nodeId: 'b' })
  )
  assert.equal(addConnection(document, 'a', 'out', 'a', 'in').error, '不能连接到自身')

  const first = addConnection(document, 'a', 'out', 'b', 'in')
  assert.equal(first.error, null)
  const repeated = addConnection(first.document, 'a', 'out', 'b', 'in')
  assert.equal(repeated.error, '连线已存在')

  const loop = addConnection(first.document, 'b', 'out', 'a', 'in')
  assert.equal(loop.error, '该连线会形成环')
})

test('removeNode 同时清理相关连线', () => {
  const document = documentWith(
    createNode('INJECT', { nodeId: 'a' }),
    createNode('LOG', { nodeId: 'b' })
  )
  const linked = addConnection(document, 'a', 'out', 'b', 'in').document
  const pruned = removeNode(linked, 'b')
  assert.equal(pruned.nodes.length, 1)
  assert.equal(pruned.connections.length, 0)
})

test('updateNodeConfig 合并字段并保留其他配置', () => {
  const document = documentWith(createNode('LOG', { nodeId: 'a', config: { level: 'INFO' } }))
  const updated = updateNodeConfig(document, 'a', { message: 'hello' })
  assert.deepEqual(updated.nodes[0].config, { level: 'INFO', message: 'hello' })
  // 原文档不被修改，撤销栈才能安全保存旧快照。
  assert.deepEqual(document.nodes[0].config, { level: 'INFO' })
})

test('normalizeFlowDocument 补齐字段并丢弃悬空连线', () => {
  const normalized = normalizeFlowDocument({
    nodes: [{ nodeId: 'a', type: 'INJECT' }],
    connections: [
      { connectionId: 'k', fromNodeId: 'a', fromPort: 'out', toNodeId: 'ghost', toPort: 'in' }
    ]
  })
  assert.equal(normalized.nodes[0].name, '注入')
  assert.equal(normalized.nodes[0].positionX, 0)
  assert.equal(normalized.connections.length, 0)
})

test('portPosition 区分输入与多输出端口', () => {
  const node = createNode('CONDITION', { nodeId: 'a', x: 100, y: 50 })
  const input = portPosition(node, 'in')
  assert.deepEqual(input, { x: 100, y: 50 + FLOW_NODE_SIZE.height / 2 })
  const truthy = portPosition(node, 'true')
  const falsy = portPosition(node, 'false')
  assert.equal(truthy.x, 100 + FLOW_NODE_SIZE.width)
  assert.equal(falsy.x, 100 + FLOW_NODE_SIZE.width)
  assert.ok(truthy.y < falsy.y)
})

test('nearestPort 在半径内命中端口，半径外返回 null', () => {
  const document = documentWith(createNode('INJECT', { nodeId: 'a', x: 0, y: 0 }))
  const hit = nearestPort(document, FLOW_NODE_SIZE.width, FLOW_NODE_SIZE.height / 2, 12)
  assert.equal(hit?.nodeId, 'a')
  assert.equal(hit?.port, 'out')
  assert.equal(nearestPort(document, 500, 500, 12), null)
})

test('flowConnectionPaths 跳过端点缺失的连线', () => {
  const document = documentWith(createNode('INJECT', { nodeId: 'a' }))
  const linked = addConnection(document, 'a', 'out', 'a', 'in')
  const paths = flowConnectionPaths({
    nodes: document.nodes,
    connections: [
      { connectionId: 'ok', fromNodeId: 'a', fromPort: 'out', toNodeId: 'ghost', toPort: 'in' }
    ],
    variables: []
  })
  assert.equal(paths.length, 0)
  assert.equal(linked.error, '不能连接到自身')
})

test('目录与后端节点类型保持一致，且每个节点都有分组', () => {
  const categories = new Set(['source', 'process', 'device', 'output'])
  for (const [type, definition] of Object.entries(FLOW_NODE_CATALOG)) {
    assert.ok(categories.has(definition.category), `${type} 缺少合法分组`)
    assert.ok(definition.fields.length > 0, `${type} 至少需要一个属性字段`)
    assert.ok(nodeFields(type).length > 0)
  }
  assert.equal(connectionKey('a', 'out', 'b', 'in'), 'a:out->b:in')
})

test('applyAutoLayout 重排坐标且不改连接与配置', () => {
  let document = {
    nodes: [
      createNode('INJECT', { nodeId: 'a', x: 900, y: 900 }),
      createNode('FUNCTION', { nodeId: 'b', x: 900, y: 900 }),
      createNode('LOG', { nodeId: 'c', x: 900, y: 900 })
    ],
    connections: [],
    variables: []
  }
  document = addConnection(document, 'a', 'out', 'b', 'in').document
  document = addConnection(document, 'b', 'out', 'c', 'in').document
  const laid = applyAutoLayout(document)
  // 坐标被重排为逐层递进。
  const byId = Object.fromEntries(laid.nodes.map((node) => [node.nodeId, node]))
  assert.ok(byId.a.positionY < byId.b.positionY && byId.b.positionY < byId.c.positionY)
  // 连接与配置保持不变。
  assert.equal(laid.connections.length, 2)
  assert.equal(laid.nodes.length, 3)
  // 不可变：原文档坐标未被修改。
  assert.equal(document.nodes[0].positionX, 900)
})

test('流程保存与重载保留 JVM 所需协议版本', () => {
  const document = emptyFlowDocument()
  const first = createNode('INJECT', { nodeId: 'source' })
  const second = createNode('LOG', { nodeId: 'output' })
  document.nodes.push(first, second)
  const linked = addConnection(document, 'source', 'out', 'output', 'in').document
  const saved = JSON.parse(JSON.stringify(applyAutoLayout(linked)))
  assert.equal(saved.version, 1)
  assert.equal(normalizeFlowDocument(saved).version, 1)
  assert.equal(normalizeFlowDocument({ nodes: [] }).version, 1)
  assert.equal(normalizeFlowDocument({ version: 2, nodes: [] }).version, 2)
})
