import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { devToolsPlugin } from '../frontend/plugin.ts'

test('devToolsPlugin 提供 Cordis 插件形状，allowed=false 时不装载运行期', async () => {
  const plugin = devToolsPlugin({ allowed: () => false })
  assert.equal(plugin.name, 'devtools')
  assert.equal(typeof plugin.apply, 'function')
  // allowed=false 直接返回；不加载 6.5MB 的 DevTools 运行期。
  await plugin.apply({})
  assert.match(readFileSync(new URL('../frontend/plugin.ts', import.meta.url), 'utf8'), /ctx\.provide\('std:devtools'/)
})
