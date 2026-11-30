import assert from 'node:assert/strict'
import test from 'node:test'
import {
  normalizePreferences,
  normalizeShellMenuMode,
  resolveAssetUrl
} from '../frontend/preferences.ts'

const defaults = { title: '', showLogo: true, collapsed: false }

test('normalizePreferences 只接受类型一致的已知字段', () => {
  const result = normalizePreferences(
    { title: '水厂', showLogo: 'yes', collapsed: true, unknown: 1 },
    defaults
  )
  assert.deepEqual(result, { title: '水厂', showLogo: true, collapsed: true })
})

test('normalizePreferences 遇到损坏数据回退默认值', () => {
  assert.deepEqual(normalizePreferences(null, defaults), defaults)
  assert.deepEqual(normalizePreferences('broken', defaults), defaults)
  assert.deepEqual(normalizePreferences([], defaults), defaults)
})

test('resolveAssetUrl 只给站内相对路径补部署前缀', () => {
  assert.equal(resolveAssetUrl('/logo.png', '/console/'), '/console/logo.png')
  assert.equal(resolveAssetUrl('logo.png', '/console/'), '/console/logo.png')
  assert.equal(resolveAssetUrl('data:image/png;base64,xx', '/console/'), 'data:image/png;base64,xx')
  assert.equal(resolveAssetUrl('https://cdn.example.com/a.png', '/console/'), 'https://cdn.example.com/a.png')
  assert.equal(resolveAssetUrl('//cdn.example.com/a.png', '/console/'), '//cdn.example.com/a.png')
})

test('菜单形态只接受三个已知值，未知字符串回落到侧栏', () => {
  assert.equal(normalizeShellMenuMode('columns'), 'columns')
  assert.equal(normalizeShellMenuMode('top'), 'top')
  assert.equal(normalizeShellMenuMode('side'), 'side')
  // 历史缓存 / 手工改库可能塞进任意字符串，不能让它变成第四种形态。
  assert.equal(normalizeShellMenuMode('grid'), 'side')
  assert.equal(normalizeShellMenuMode(undefined), 'side')
  assert.equal(normalizeShellMenuMode(1), 'side')
})
