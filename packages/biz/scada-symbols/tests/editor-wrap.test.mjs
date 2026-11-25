import assert from 'node:assert/strict'
import test from 'node:test'
import { EDITOR_WRAP_MAX_LINE, editorWrapMode } from '../frontend/graphics/symbol-editor/editor-wrap.mjs'

test('普通换行源码保持自动换行', () => {
  assert.equal(editorWrapMode(''), 'on')
  assert.equal(editorWrapMode('<div>\n  <span>窄</span>\n</div>'), 'on')
  assert.equal(editorWrapMode('x'.repeat(EDITOR_WRAP_MAX_LINE)), 'on')
})

test('单行超过阈值（压缩成一行的矢量源码）不换行', () => {
  assert.equal(editorWrapMode('x'.repeat(EDITOR_WRAP_MAX_LINE + 1)), 'off')
  // 只超长的那一行生效：前面几行短、最后一行几十万字符。
  assert.equal(editorWrapMode(`<svg>\n${'<path d="M0 0"/>'.repeat(30000)}\n</svg>`), 'off')
  // 多行但每行都短：仍然换行。
  assert.equal(editorWrapMode(`${'abc\n'.repeat(50000)}`), 'on')
})
