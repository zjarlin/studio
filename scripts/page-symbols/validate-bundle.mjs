import assert from 'node:assert/strict'
import { validateSymbolDefinition } from '../../packages/common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import { validateScene } from '../../packages/biz/scada/scada-kernel/frontend/graphics/scene.mjs'
import { validateApiContent } from '../../packages/common/components/online-openapi/frontend/api-content.mjs'

// 聚合入口重新执行真实模型校验，不能把生产者的成功状态当作资产合法性证明。
export function validateBundleAssets(assets) {
  const definitions = []
  const identities = new Set()
  const validate = (asset, operation) => {
    try { operation() } catch (error) { throw new Error(`${asset.kind}:${asset.code}: ${error.message}`, { cause: error }) }
  }
  for (const asset of assets) {
    const identity = `${asset.kind}:${asset.code}`
    assert(!identities.has(identity), `重复资产：${identity}`)
    identities.add(identity)
    assert(['SYMBOL', 'SCREEN', 'API'].includes(asset.kind), `不支持的资产种类：${identity}`)
    if (asset.kind === 'SYMBOL') {
      validate(asset, () => { definitions.push(validateSymbolDefinition({ ...asset.content, code: asset.code, name: asset.name })) })
    }
    if (asset.kind === 'API') { validate(asset, () => validateApiContent(asset.content)) }
  }
  for (const asset of assets.filter(asset => asset.kind === 'SCREEN')) {
    validate(asset, () => {
      assert(asset.content?.editor === 'drawing' && asset.content.scadaDrawing, 'SCREEN缺少真实画布')
      validateScene(asset.content.scadaDrawing, definitions)
    })
  }
  return { symbols: definitions.length, screens: assets.filter(asset => asset.kind === 'SCREEN').length, apis: assets.filter(asset => asset.kind === 'API').length }
}
