import assert from 'node:assert/strict'
import test from 'node:test'
import { buildPluginDependencyGraph } from '../shared/graph.ts'
import {
  computeGraphLayout,
  computeRenderedEdges,
  edgeKey
} from '../frontend/components/pluginGraphLayout.ts'

test('分层布局与边路径对循环依赖保持有限坐标', () => {
  const graph = buildPluginDependencyGraph([
    { id: 'demo/a', name: 'A', requires: ['demo/b'], optional: ['demo/c'] },
    { id: 'demo/b', name: 'B', requires: ['demo/c'] },
    { id: 'demo/c', name: 'C', requires: ['demo/a'] }
  ])
  const layout = computeGraphLayout(graph)
  assert.ok(layout.width >= 640)
  assert.ok(layout.height >= 420)
  for (const node of graph.nodes) {
    const position = layout.positions.get(node.id)
    assert.ok(position)
    assert.ok(Number.isFinite(position.x) && Number.isFinite(position.y))
  }

  const active = new Set(graph.edges.map((edge) => edgeKey(edge)))
  const edges = computeRenderedEdges(graph, layout, active, true)
  assert.equal(edges.length, 4)
  for (const edge of edges) {
    assert.match(edge.path, /^M .+ [CL] /)
    assert.equal(edge.active, true)
    assert.equal(edge.dimmed, false)
  }
})

test('未选节点的高亮集合为空时不压暗边；选中其他节点时压暗无关边', () => {
  const graph = buildPluginDependencyGraph([
    { id: 'demo/app', name: '应用', requires: ['demo/base'] },
    { id: 'demo/base', name: '基础能力' }
  ])
  const layout = computeGraphLayout(graph)
  const allDimmed = computeRenderedEdges(graph, layout, new Set(), false)
  assert.equal(allDimmed[0].dimmed, false)
  const selectedOnly = computeRenderedEdges(graph, layout, new Set(), true)
  assert.equal(selectedOnly[0].active, false)
  assert.equal(selectedOnly[0].dimmed, true)
})
