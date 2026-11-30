import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'

/** 图元接口仅拥有 SYMBOL 分区，画面、变量及接口资产由原租户数据源维护。 */
export function mergeGlobalSymbols(assets: ScadaResource[], symbols: ScadaResource[]): ScadaResource[] {
  if (symbols.some((asset) => asset.kind !== 'SYMBOL')) {
    throw new Error('全局图元接口返回了非图元资产')
  }
  return [...assets.filter((asset) => asset.kind !== 'SYMBOL'), ...symbols]
}

/**
 * 接口库回写后的整份资产清单。
 *
 * 两个回写入口的**合并方向是相反的**，混用一次就会静默丢数据：
 *
 * - 全局图元库交上来的是「当前缓存 + 刚取到的图元」合并好的整份清单，直接替换即可；
 * - 接口库交上来的是**租户资产**，图元分区是另一条链路（`/iot/scada-asset/symbols`）
 *   在维护。直接把整份当作新的缓存，会让「图元分区恰好在这一次载荷里缺席」变成
 *   「整库图元被清空」—— 左侧分栏随之显示「（空）」，而右侧卡片还在（它走另一条
 *   数据源），看上去像分栏坏了。
 *
 * 所以判据是**载荷里有没有图元分区**，而不是「缓存里有没有」：
 * 1. 载荷带了图元 → 以载荷为准。图元在别的标签页刚改过，缓存是旧的那一份；
 * 2. 载荷没带图元 → 拼回缓存里的图元，不能让它被一次接口保存清空。
 *
 * 早先这里无条件用缓存覆盖（`mergeGlobalSymbols(tenantAssets, cached symbols)`），
 * 于是全局图元库首次回写（此刻缓存还是空的）直接把 579 个图元换成 0 个 —— 事故的
 * 直接成因在那个入口，这个函数负责把另一条入口也守成「不会丢图元」。
 */
export function apiLibraryAssets(current: ScadaResource[], tenantAssets: ScadaResource[]): ScadaResource[] {
  const incoming = tenantAssets.filter((asset) => asset.kind === 'SYMBOL')
  if (incoming.length) return tenantAssets
  return mergeGlobalSymbols(
    tenantAssets,
    current.filter((asset) => asset.kind === 'SYMBOL')
  )
}
