import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyScene, applyDrawingCommands } from '../../scada-kernel/frontend/graphics/scene.mjs'
import { drawingPreviewSvg } from '../frontend/workspace/drawing-preview.mjs'

const node = (symbol, config = {}) => ({ id: 'node1', symbol, x: 30, y: 30, scale: 1, rotation: 0, state: 'idle', label: '', config })
const content = {
  category: 'custom', width: 128, height: 128, ports: [], signals: [],
  parts: [{ id: 'body', d: 'M0 0H128V128H0Z', fill: 'body', stroke: 'outline', strokeWidth: 2 }]
}

test('预览包含实际图形与文本，保存后重新生成，不复用旧内容', () => {
  const first = applyDrawingCommands(emptyScene(), [{ op: 'addShape', shape: { id: 'title', kind: 'text', x: 20, y: 20, text: 'Before', fill: '#ff0000' } }])
  const second = applyDrawingCommands(first, [{ op: 'updateShape', id: 'title', patch: { text: 'After <saved>' } }])
  assert.match(drawingPreviewSvg(first), /Before/)
  const svg = drawingPreviewSvg(second)
  assert.match(svg, /After &lt;saved&gt;/)
  assert.doesNotMatch(svg, /Before/)
  assert.match(svg, /viewBox="0 0 1440 900"/)
})

test('项目图元与插件静态图元进入同一目录，隐藏对象不出现在预览中', () => {
  const scene = { ...emptyScene(), nodes: [node('custom'), { ...node('plugin'), id: 'node2', hidden: true }] }
  const svg = drawingPreviewSvg(scene, [{ code: 'custom', name: '自定义', kind: 'SYMBOL', content }], [{ symbols: [{ ...content, id: 'plugin', name: '插件' }] }])
  assert.match(svg, /data-scada-id="node1_body"/)
  assert.doesNotMatch(svg, /data-scada-id="node2"/)
  const pluginSvg = drawingPreviewSvg({ ...emptyScene(), nodes: [node('plugin')] }, [], [{ symbols: [{ ...content, id: 'plugin', name: '插件' }] }])
  assert.match(pluginSvg, /node1_body/)
})

test('HTML 图元使用节点配置覆盖默认值，而非总显示模板默认值', () => {
  const scene = { ...emptyScene(), nodes: [node('custom', { title: '已保存标题' })] }
  const svg = drawingPreviewSvg(scene, [{ code: 'custom', name: '自定义', kind: 'SYMBOL', content: { ...content, html: { source: '<b>{{ title }}</b>', parameters: [{ name: 'title', type: 'string', value: '默认标题' }] } } }])
  const embedded = svg.match(/href="data:image\/svg\+xml;charset=utf-8,([^"]+)"/)
  assert.ok(embedded)
  const decoded = decodeURIComponent(embedded[1])
  assert.match(decoded, /已保存标题/)
  assert.doesNotMatch(decoded, /默认标题/)
})

test('无关坏图元不阻断当前预览；缺失的引用图元明确失败', () => {
  assert.match(drawingPreviewSvg(emptyScene(), [{ kind: 'SYMBOL', code: 'unused', content: {} }]), /<svg/)
  assert.throws(() => drawingPreviewSvg({ ...emptyScene(), nodes: [node('missing')] }), /unknownSymbol/)
})
