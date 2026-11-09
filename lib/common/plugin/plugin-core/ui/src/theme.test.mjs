import assert from 'node:assert/strict'
import test from 'node:test'
import { clearKernel, registerPlugin } from './registry.mjs'
import { resolveThemeTokens, themeTokenContributions } from './theme.mjs'

const themePlugin = (id, assets) => ({
  id,
  name: `插件 ${id}`,
  version: '1.0.0',
  revision: 'r1',
  assets: assets.map(([key, payload]) => ({ kind: 'theme', key, revision: 'r1', payload }))
})

test('多个插件可以各自贡献主题变量，按插件标识稳定合并', () => {
  clearKernel()
  registerPlugin(themePlugin('b', [['theme.dark', { tokens: { 'el-color-primary': '#111111' } }]]))
  registerPlugin(themePlugin('a', [['theme.base', { tokens: { 'el-color-primary': '#0f7b6c' } }]]))

  // 排序按插件标识：a 先、b 后，因此 b 覆盖 a。
  assert.deepEqual(resolveThemeTokens(), { 'el-color-primary': '#111111' })
})

test('合并结果与注册顺序无关', () => {
  clearKernel()
  registerPlugin(themePlugin('a', [['theme.base', { tokens: { x: '1' } }]]))
  registerPlugin(themePlugin('b', [['theme.dark', { tokens: { x: '2' } }]]))
  const first = resolveThemeTokens()

  clearKernel()
  registerPlugin(themePlugin('b', [['theme.dark', { tokens: { x: '2' } }]]))
  registerPlugin(themePlugin('a', [['theme.base', { tokens: { x: '1' } }]]))

  assert.deepEqual(resolveThemeTokens(), first)
})

test('同一插件内多份主题按 key 升序合并', () => {
  clearKernel()
  registerPlugin(
    themePlugin('a', [
      ['theme.z', { tokens: { x: 'z' } }],
      ['theme.a', { tokens: { x: 'a' } }]
    ])
  )

  assert.deepEqual(resolveThemeTokens(), { x: 'z' })
})

test('兼容 tokens 与 themeTokens 两种字段名，空值不进入结果', () => {
  clearKernel()
  registerPlugin(
    themePlugin('a', [
      ['theme.a', { themeTokens: { a: '#111', blank: '' } }],
      ['theme.b', { tokens: { b: '#222', missing: '   ' } }]
    ])
  )

  assert.deepEqual(resolveThemeTokens(), { a: '#111', b: '#222' })
})

test('没有贡献时返回空对象，不抛错', () => {
  clearKernel()
  registerPlugin(themePlugin('a', [['theme.empty', {}]]))

  assert.deepEqual(resolveThemeTokens(), {})
  assert.deepEqual(themeTokenContributions([]), [])
})

test('停用插件不贡献主题变量', () => {
  clearKernel()
  const plugin = themePlugin('a', [['theme.base', { tokens: { x: '1' } }]])
  registerPlugin({ ...plugin, enabled: false })

  assert.deepEqual(resolveThemeTokens(), {})
})
