import assert from 'node:assert/strict'
import test from 'node:test'
import { isHeaderOverlay, isHeaderVisible } from '../../frontend/plugins/layout/headerVisibility.ts'

const state = (overrides = {}) => ({
  collapsed: false,
  autoHide: false,
  mobile: false,
  pointerInside: false,
  focusInside: false,
  manualReveal: false,
  ...overrides,
})

test('未启用自动隐藏时顶栏常驻，移动端忽略自动隐藏', () => {
  assert.equal(isHeaderVisible(state()), true)
  assert.equal(isHeaderVisible(state({ autoHide: true, mobile: true })), true)
  assert.equal(isHeaderOverlay(state({ autoHide: true, mobile: true })), false)
})

test('桌面端自动隐藏时鼠标悬浮或键盘聚焦才浮出', () => {
  assert.equal(isHeaderVisible(state({ autoHide: true })), false)
  assert.equal(isHeaderVisible(state({ autoHide: true, pointerInside: true })), true)
  assert.equal(isHeaderVisible(state({ autoHide: true, focusInside: true })), true)
  assert.equal(isHeaderOverlay(state({ autoHide: true })), true)
})

test('手动收起优先于悬浮，点击展开后可在自动模式下临时显示', () => {
  assert.equal(isHeaderVisible(state({
    autoHide: true,
    collapsed: true,
    pointerInside: true,
    focusInside: true,
  })), false)
  assert.equal(isHeaderVisible(state({ autoHide: true, manualReveal: true })), true)
  assert.equal(isHeaderOverlay(state({ autoHide: true, collapsed: true })), false)
})
