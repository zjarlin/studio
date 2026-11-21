import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'

// 同一工作台中的资产链接保留宿主参数，清理已不属于目标资产的查询条件。
export function assetQuery(query: LocationQuery, asset: ScadaResource): LocationQueryRaw {
  const next: LocationQueryRaw = { ...query }
  for (const key of ['historyPage', 'historyHours', 'historyTo', 'device', 'deviceTab']) {
    delete next[key]
  }
  if (asset.kind === 'SCREEN') {
    next.tool = 'drawing'
    next.view = asset.code
    next.mode = 'edit'
    delete next.asset
  } else {
    next.tool = asset.kind === 'VARIABLE' ? 'variables' : 'functions'
    next.asset = asset.id
  }
  return next
}
