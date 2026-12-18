import assert from 'node:assert/strict'
import test from 'node:test'
import { symbolPalette } from '../frontend/theme/canvas-theme.mjs'

test('idle 保持主题表面色，运行/告警/离线把状态色混入任何图元都会用到的 body/outline/muted', () => {
  const idle = symbolPalette('idle', 'dark')
  assert.equal(idle.body, '#172b3c')
  assert.equal(idle.outline, '#b8d2e4')
  assert.equal(idle.muted, '#526b7e')
  for (const state of ['running', 'alarm', 'offline']) {
    const palette = symbolPalette(state, 'dark')
    assert.notEqual(palette.body, idle.body, `${state} 必须改变 body，才能让不画 accent 的图元也看得出状态`)
    assert.notEqual(palette.outline, idle.outline)
    assert.notEqual(palette.muted, idle.muted)
    assert.match(palette.body, /^#[0-9a-f]{6}$/)
    assert.match(palette.outline, /^#[0-9a-f]{6}$/)
    assert.match(palette.muted, /^#[0-9a-f]{6}$/)
  }
  assert.equal(new Set(['running', 'alarm', 'offline'].map((state) => symbolPalette(state, 'dark').body)).size, 3)
})

test('浅色主题同样混入状态色，且与深色主题不同', () => {
  for (const state of ['running', 'alarm', 'offline']) {
    const dark = symbolPalette(state, 'dark')
    const light = symbolPalette(state, 'light')
    assert.notEqual(light.body, dark.body)
    assert.equal(light.accent, symbolPalette(state, 'light').accent)
  }
})

test('未知状态仍然抛错，未知主题回落深色', () => {
  assert.throws(() => symbolPalette('bogus', 'dark'), /Unknown symbol state/)
  assert.deepEqual(symbolPalette('running', 'bogus'), symbolPalette('running', 'dark'))
})
