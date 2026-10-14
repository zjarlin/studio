import assert from 'node:assert/strict'
import test from 'node:test'
import { layoutDag } from './dag-layout.mjs'

const node = (id) => ({ id })

test('线性链逐层单节点且坐标单调递增', () => {
  const { positions } = layoutDag({ nodes: [node('a'), node('b'), node('c')], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }] })
  assert.ok(positions.a.y < positions.b.y && positions.b.y < positions.c.y)
  assert.equal(positions.a.x, positions.b.x)
})

test('分支与合并在同一层且层号正确', () => {
  const { positions } = layoutDag({
    nodes: [node('a'), node('b'), node('c'), node('d')],
    edges: [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }, { from: 'b', to: 'd' }, { from: 'c', to: 'd' }],
  })
  assert.equal(positions.a.y, positions.a.y)
  assert.equal(positions.b.y, positions.c.y)
  assert.ok(positions.d.y > positions.b.y)
  assert.notEqual(positions.b.x, positions.c.x)
})

test('空图与单节点稳定返回', () => {
  assert.deepEqual(layoutDag({ nodes: [], edges: [] }), { positions: {} })
  const single = layoutDag({ nodes: [node('only')], edges: [] })
  assert.deepEqual(Object.keys(single.positions), ['only'])
})

test('有环抛错不返回半成品', () => {
  assert.throws(
    () => layoutDag({ nodes: [node('a'), node('b')], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }] }),
    /环/
  )
})

test('确定性：同图两次调用结果相同', () => {
  const graph = { nodes: [node('a'), node('b'), node('c')], edges: [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }] }
  assert.deepEqual(layoutDag(graph), layoutDag(graph))
})

test('输入顺序无关：打乱 nodes/edges 结果相同', () => {
  const graph = { nodes: [node('a'), node('b'), node('c')], edges: [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }] }
  const shuffled = { nodes: [node('c'), node('a'), node('b')], edges: [{ from: 'a', to: 'c' }, { from: 'a', to: 'b' }] }
  assert.deepEqual(layoutDag(graph).positions, layoutDag(shuffled).positions)
})

test('LR 方向层沿 x 递增', () => {
  const { positions } = layoutDag({ nodes: [node('a'), node('b')], edges: [{ from: 'a', to: 'b' }] }, { direction: 'LR' })
  assert.ok(positions.a.x < positions.b.x)
})

test('非法参数与悬空连线抛错', () => {
  assert.throws(() => layoutDag({ nodes: [node('a')], edges: [] }, { direction: 'XX' }), /方向/)
  assert.throws(() => layoutDag({ nodes: [node('a')], edges: [] }, { gapX: -1 }), /gapX/)
  assert.throws(() => layoutDag({ nodes: [node('a')], edges: [{ from: 'a', to: 'ghost' }] }), /端点不存在/)
})
