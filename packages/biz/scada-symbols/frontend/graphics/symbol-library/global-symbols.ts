import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'

/** 图元接口仅拥有 SYMBOL 分区，画面、变量及接口资产由原租户数据源维护。 */
export function mergeGlobalSymbols(assets: ScadaResource[], symbols: ScadaResource[]): ScadaResource[] {
  if (symbols.some((asset) => asset.kind !== 'SYMBOL')) {
    throw new Error('全局图元接口返回了非图元资产')
  }
  return [...assets.filter((asset) => asset.kind !== 'SYMBOL'), ...symbols]
}
