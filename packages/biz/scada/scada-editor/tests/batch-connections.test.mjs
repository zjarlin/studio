import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyDrawingCommands, emptyScene } from '../../scada-kernel/frontend/graphics/scene.mjs'
import { drawingPorts, planConnections } from '../frontend/graphics/connections/batch-connections.ts'

const symbol = {
    code: 'fixture',
    category: 'Fixture',
    width: 128,
    height: 128,
    parts: [{ id: 'body', d: 'M0 0H128V128H0Z', fill: 'body', stroke: 'outline', strokeWidth: 1 }],
    ports: [{ id: 'out', x: 128, y: 64 }, { id: 'in', x: 0, y: 64 }],
    signals: []
}
const catalog = [symbol, { ...symbol, code: 'unwired', ports: [] }, { ...symbol, code: 'branch', ports: [{ id: 'joint', x: 0, y: 64 }] }]
const scene = applyDrawingCommands(emptyScene(), [
    { op: 'add', node: { id: 'a', symbol: 'fixture', x: 80, y: 60 } },
    { op: 'add', node: { id: 'b', symbol: 'fixture', x: 280, y: 60 } },
    { op: 'add', node: { id: 'c', symbol: 'branch', x: 480, y: 60 } },
    { op: 'add', node: { id: 'd', symbol: 'unwired', x: 680, y: 60 } },
    { op: 'connect', id: 'original', from: { node: 'a', port: 'out' }, to: { node: 'b', port: 'in' } }
], catalog)
const ports = new Map(scene.nodes.map((node) => [node.id, drawingPorts(node, catalog)]))

test('一对多跳过已存在连线、自己和无端口图元，沿用单条连线的端口回落', () => {
    const { additions, duplicates } = planConnections(ports, scene.connections, 'a', ['a', 'd', 'b', 'c', 'c'], 'fanOut')
    assert.equal(duplicates, 1)
    assert.deepEqual(additions, [{ from: { node: 'a', port: 'out' }, to: { node: 'c', port: 'joint' } }])
    const next = applyDrawingCommands(scene, [{ op: 'connect', id: 'new-line', ...additions[0] }], catalog)
    assert.deepEqual(next.connections.map((line) => line.id), ['original', 'new-line'])
})

test('串联按勾选顺序使用前一目标作为起点，已有的中间一段不会打断整条链', () => {
    const first = planConnections(ports, scene.connections, 'a', ['c', 'b'], 'chain')
    assert.deepEqual(first.additions.map(({ from, to }) => [from.node, to.node]), [['a', 'c'], ['c', 'b']])
    const second = planConnections(ports, scene.connections, 'a', ['b', 'c'], 'chain')
    assert.equal(second.duplicates, 1)
    assert.deepEqual(second.additions.map(({ from, to }) => [from.node, to.node]), [['b', 'c']])
})

test('一次可删除超过 500 条指定连线，保留图元和未选线；无效 ID 不会造成部分删除', () => {
    const lines = Array.from({ length: 501 }, (_, index) => ({
        ...scene.connections[0], id: `legacy-${index}`
    }))
    const current = { ...scene, connections: [...scene.connections, ...lines] }
    const ids = lines.map(({ id }) => id)
    assert.throws(
        () => applyDrawingCommands(current, [{ op: 'disconnect', ids: [...ids, 'a'] }], catalog),
        { code: 'missingConnection' }
    )
    assert.equal(current.connections.length, 502)
    const next = applyDrawingCommands(current, [{ op: 'disconnect', ids }], catalog)
    assert.deepEqual(next.connections, scene.connections)
    assert.deepEqual(next.nodes, scene.nodes)
})
