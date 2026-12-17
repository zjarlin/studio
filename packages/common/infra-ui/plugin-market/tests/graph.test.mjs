import assert from 'node:assert/strict'
import test from 'node:test'
import { buildPluginDependencyGraph } from '../shared/graph.ts'

test('只把 requires/optional 投影为依赖边，inject 服务注入不进图谱', () => {
  const graph = buildPluginDependencyGraph([
    {
      id: 'demo/app',
      name: '应用',
      description: '主插件',
      requires: ['demo/base'],
      optional: ['demo/metrics'],
      inject: ['di', 'vue-app']
    },
    { id: 'demo/base', name: '基础能力' },
    { id: 'demo/metrics', name: '指标能力' }
  ])

  assert.deepEqual(
    graph.edges.map((edge) => [edge.from, edge.to, edge.kind]),
    [
      ['demo/app', 'demo/base', 'required'],
      ['demo/app', 'demo/metrics', 'optional']
    ]
  )
  assert.deepEqual(graph.diagnostics, [])
  assert.deepEqual(
    graph.nodes.map((node) => node.id),
    ['demo/app', 'demo/base', 'demo/metrics']
  )
})

test('同一依赖同时出现在两处按必需处理，并报告冲突', () => {
  const graph = buildPluginDependencyGraph([
    {
      id: 'demo/app',
      name: '应用',
      requires: ['demo/base'],
      optional: ['demo/base']
    },
    { id: 'demo/base', name: '基础能力' }
  ])

  assert.deepEqual(graph.edges, [
    { from: 'demo/app', to: 'demo/base', kind: 'required' }
  ])
  assert.equal(graph.diagnostics.length, 1)
  assert.equal(graph.diagnostics[0].code, 'conflicting-dependency')
  assert.equal(graph.diagnostics[0].pluginId, 'demo/app')
  assert.equal(graph.diagnostics[0].dependencyId, 'demo/base')
})

test('重复依赖、自依赖与空 ID 都会给出诊断且不产生脏边', () => {
  const graph = buildPluginDependencyGraph([
    { id: 'demo/app', name: '应用', requires: ['demo/base', 'demo/base', ''] },
    { id: 'demo/self', name: '自依赖', requires: ['demo/self'] },
    { id: 'demo/base', name: '基础能力' },
    { id: 'demo/base', name: '重复节点' },
    { id: '   ', name: '空 ID' }
  ])

  assert.deepEqual(graph.edges, [
    { from: 'demo/app', to: 'demo/base', kind: 'required' }
  ])
  const codes = graph.diagnostics.map((item) => item.code)
  assert.ok(codes.includes('duplicate-dependency'))
  assert.ok(codes.includes('empty-dependency'))
  assert.ok(codes.includes('self-dependency'))
  assert.ok(codes.includes('duplicate-node'))
  assert.ok(codes.includes('empty-id'))
})

test('缺失依赖生成外部节点；筛选外的依赖按 filtered-dependency 区分', () => {
  const manifests = [
    { id: 'demo/app', name: '应用', requires: ['demo/missing'], optional: ['demo/hidden'] }
  ]

  const plain = buildPluginDependencyGraph(manifests)
  assert.equal(plain.diagnostics.filter((item) => item.code === 'missing-dependency').length, 2)
  assert.equal(plain.nodes.filter((node) => node.external).length, 2)
  assert.equal(plain.nodes.find((node) => node.id === 'demo/missing')?.external, true)

  const filtered = buildPluginDependencyGraph(manifests, {
    knownIds: new Set(['demo/app', 'demo/hidden'])
  })
  assert.equal(
    filtered.diagnostics.find((item) => item.dependencyId === 'demo/hidden')?.code,
    'filtered-dependency'
  )
  assert.equal(
    filtered.diagnostics.find((item) => item.dependencyId === 'demo/missing')?.code,
    'missing-dependency'
  )
  assert.equal(filtered.nodes.find((node) => node.id === 'demo/hidden')?.external, true)
})

test('循环依赖保留边并带路径诊断', () => {
  const graph = buildPluginDependencyGraph([
    { id: 'demo/a', name: 'A', requires: ['demo/b'] },
    { id: 'demo/b', name: 'B', requires: ['demo/c'] },
    { id: 'demo/c', name: 'C', requires: ['demo/a'] }
  ])

  assert.equal(graph.edges.length, 3)
  const cycle = graph.diagnostics.find((item) => item.code === 'cycle')
  assert.ok(cycle)
  assert.equal(cycle.path.length, 4)
  assert.equal(cycle.path[0], cycle.path.at(-1))
})
