import { test, expect } from 'bun:test'
import { buildMarketGraph } from '../frontend/plugins/marketplace/graph'
import {
  computeGraphLayout,
  computeRenderedEdges,
  edgeKey,
} from '../frontend/plugins/marketplace/marketGraphLayout'

test('知识图谱只投影 requires / optional 依赖并区分必需与可选边', () => {
  const graph = buildMarketGraph([
    {
      id: 'std-plugin-demo',
      name: '示例插件',
      version: '1.0.0',
      description: '演示',
      requires: ['std-plugin-base'],
      optional: ['std-plugin-metrics'],
    },
    { id: 'std-plugin-base', name: '基础插件', version: '1.0.0' },
    { id: 'std-plugin-metrics', name: '指标插件', version: '1.0.0' },
  ])
  expect(graph.edges).toEqual([
    { from: 'std-plugin-demo', to: 'std-plugin-base', kind: 'required' },
    { from: 'std-plugin-demo', to: 'std-plugin-metrics', kind: 'optional' },
  ])
  expect(graph.diagnostics).toEqual([])
})

test('缺失或筛选外依赖生成外部节点，重复/冲突/循环进入诊断', () => {
  const graph = buildMarketGraph(
    [
      {
        id: 'std-plugin-demo',
        name: '示例',
        requires: ['std-plugin-missing', 'std-plugin-hidden', 'std-plugin-a'],
        optional: ['std-plugin-a'],
      },
      { id: 'std-plugin-a', name: 'A', requires: ['std-plugin-demo'] },
    ],
    { knownIds: new Set(['std-plugin-demo', 'std-plugin-a', 'std-plugin-hidden']) },
  )
  const codes = graph.diagnostics.map((item) => item.code)
  expect(codes).toContain('conflicting-dependency')
  expect(codes).toContain('missing-dependency')
  expect(codes).toContain('filtered-dependency')
  expect(codes).toContain('cycle')
  expect(graph.nodes.find((node) => node.id === 'std-plugin-hidden')?.external).toBe(true)
})

test('循环依赖下的分层布局坐标有限，边路径可渲染', () => {
  const graph = buildMarketGraph([
    { id: 'std-plugin-a', name: 'A', requires: ['std-plugin-b'] },
    { id: 'std-plugin-b', name: 'B', requires: ['std-plugin-a'] },
  ])
  const layout = computeGraphLayout(graph)
  for (const node of graph.nodes) {
    const position = layout.positions.get(node.id)
    expect(position).toBeDefined()
    expect(Number.isFinite(position!.x)).toBe(true)
    expect(Number.isFinite(position!.y)).toBe(true)
  }
  const edges = computeRenderedEdges(graph, layout, new Set(graph.edges.map(edgeKey)), true)
  expect(edges).toHaveLength(2)
  expect(edges[0]?.path.startsWith('M ')).toBe(true)
})
