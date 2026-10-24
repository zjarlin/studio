import assert from 'node:assert/strict'
import test from 'node:test'
import { boundRuntimePoints, drawingReadings } from './runtime.mjs'

const base = { x: 0, y: 0, scale: 1, rotation: 0, state: 'idle' }

// 「图元设备」页只有一个没有 binding 的布局图元；如果不按 binding 过滤，
// 运行态位号条会把布局容器自己渲染成「图元设备 · 未绑定」。
const splitLayoutScene = {
  version: 1,
  width: 1440,
  height: 900,
  nodes: [{ ...base, id: 'layout-page-device', symbol: 'page-split-layout', label: '图元设备' }],
  shapes: [],
  connections: []
}

test('无 binding 的布局图元不进入运行态位号条', () => {
  const readings = drawingReadings(splitLayoutScene, {})
  assert.equal(readings['layout-page-device'].status, 'unbound')
  assert.deepEqual(boundRuntimePoints(splitLayoutScene, readings), [])
})

test('绑定位号的图元按读数过滤，无读数的仍不显示', () => {
  const scene = {
    ...splitLayoutScene,
    nodes: [
      ...splitLayoutScene.nodes,
      { ...base, id: 'pump', symbol: 'centrifugal-pump', binding: { deviceId: 'd1', key: 'p' } },
      { ...base, id: 'valve', symbol: 'valve', binding: { deviceId: 'd1', key: 'v' } }
    ]
  }
  const readings = drawingReadings(
    scene,
    {
      d1: [
        {
          sampledAt: new Date(1000).toISOString(),
          sample: { key: 'p', value: 1, quality: 'good', sourceTimeMillis: 1000 }
        }
      ]
    },
    2000
  )
  const points = boundRuntimePoints(scene, readings)
  assert.deepEqual(
    points.map((node) => node.id),
    ['pump', 'valve'],
    '两个节点都有 binding，读数状态分别为 good / missing，都属于位号条内容'
  )
  assert.deepEqual(
    boundRuntimePoints(scene, { pump: readings.pump }).map((node) => node.id),
    ['pump'],
    '有 binding 但没有读数的节点同样不显示'
  )
  assert.deepEqual(
    boundRuntimePoints(scene, {}).map((node) => node.id),
    [],
    '没有任何读数时不显示位号条'
  )
})
