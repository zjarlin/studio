import assert from 'node:assert/strict'
import test from 'node:test'
import { brandingCssVariables, DEFAULT_BRANDING, resolveBranding } from './branding.mjs'
import { clearKernel, registerPlugin } from './registry.mjs'

const brandingPlugin = (id, payload, revision = 'r1') => ({
  id,
  name: `品牌插件 ${id}`,
  version: '1.0.0',
  revision,
  assets: [{ kind: 'branding', key: 'brand.app', revision, payload }]
})

test('没有品牌插件时返回兜底品牌', () => {
  clearKernel()

  assert.deepEqual(resolveBranding(), DEFAULT_BRANDING)
})

test('品牌插件提供左上角文案、Logo 与主题变量', () => {
  clearKernel()
  registerPlugin(
    brandingPlugin('branding-tianjin', {
      title: '天津智能运维',
      logo: '/branding/tianjin.svg',
      themeTokens: { 'el-color-primary': '#0f7b6c' }
    })
  )

  const branding = resolveBranding()

  assert.equal(branding.title, '天津智能运维')
  assert.equal(branding.logo, '/branding/tianjin.svg')
  assert.equal(branding.themeTokens['el-color-primary'], '#0f7b6c')
  assert.equal(branding.themeTokens['el-color-primary'], brandingCssVariables(branding)['--el-color-primary'])
})

test('多个品牌插件按标识确定性合并', () => {
  const branding = resolveBranding([
    { pluginId: 'branding-b', contribution: { title: 'B', themeTokens: { shared: 'b' } } },
    { pluginId: 'branding-a', contribution: { title: 'A', logo: '/a.svg', themeTokens: { shared: 'a' } } }
  ])

  assert.equal(branding.title, 'B')
  assert.equal(branding.logo, '/a.svg')
  assert.equal(branding.themeTokens.shared, 'b')
})

test('空文案不覆盖已有品牌', () => {
  const branding = resolveBranding([
    { pluginId: 'branding-a', contribution: { title: '有效标题' } },
    { pluginId: 'branding-b', contribution: { title: '   ' } }
  ])

  assert.equal(branding.title, '有效标题')
})

test('主题资产贡献叠加在品牌变量之上', () => {
  clearKernel()
  registerPlugin({
    id: 'branding',
    name: '品牌',
    version: '1.0.0',
    revision: 'r1',
    assets: [
      {
        kind: 'branding',
        key: 'brand.app',
        revision: 'r1',
        payload: { title: '平台', themeTokens: { 'el-color-primary': '#0f7b6c' } }
      }
    ]
  })
  registerPlugin({
    id: 'acme',
    name: '业务插件',
    version: '1.0.0',
    revision: 'r1',
    assets: [{ kind: 'theme', key: 'theme.acme', revision: 'r1', payload: { tokens: { 'el-color-primary': '#c2410c' } } }]
  })

  const branding = resolveBranding()

  assert.equal(branding.title, '平台')
  // 主题资产按插件标识排序在品牌之后（acme > branding），因此覆盖品牌基线。
  assert.equal(branding.themeTokens['el-color-primary'], '#c2410c')
})

test('传 entries 时不读全局主题资产，解析过程可预测', () => {
  clearKernel()
  registerPlugin({
    id: 'acme',
    name: '业务插件',
    version: '1.0.0',
    revision: 'r1',
    assets: [{ kind: 'theme', key: 'theme.acme', revision: 'r1', payload: { tokens: { x: '1' } } }]
  })

  const branding = resolveBranding([{ contribution: { title: 'T' } }])

  assert.deepEqual(branding.themeTokens, {})
})
