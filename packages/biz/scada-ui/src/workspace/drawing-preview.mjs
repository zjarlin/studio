import { INDUSTRIAL_SYMBOLS, validateSymbolDefinition } from '@scada-kernel/graphics/catalog.mjs'
import { exportSceneSvg } from '@scada-kernel/graphics/scene.mjs'

// 与画布共用目录和 SVG 导出器；缩略图只读静态内容，不启动运行态的数据轮询或事件。
export function drawingPreviewSvg(document, assets = [], plugins = []) {
  const catalog = new Map(INDUSTRIAL_SYMBOLS.map((symbol) => [symbol.code, symbol]))
  for (const plugin of plugins) {
    for (const { component: _component, ...symbol } of plugin.symbols ?? []) {
      catalog.set(symbol.id, { ...symbol, code: symbol.id, signals: [] })
    }
  }
  const referenced = new Set(document.nodes.map((node) => node.symbol))
  for (const asset of assets) {
    if (asset.kind !== 'SYMBOL' || !referenced.has(asset.code)) continue
    catalog.set(
      asset.code,
      validateSymbolDefinition({ code: asset.code, name: asset.name, ...asset.content })
    )
  }
  return exportSceneSvg(document, [...catalog.values()])
}
