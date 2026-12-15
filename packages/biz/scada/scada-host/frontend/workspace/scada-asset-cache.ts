// 租户资产库的共享缓存。
//
// 为什么要有它：工作台左侧的分栏树和右侧的工坊都要看同一份资产清单
// （树要按目录/分类渲染条目，工坊要读写资产）。各拉一份会让每次进入工作台
// 多发一次整库 GET（里面含完整图纸内容，体积不小），而且两边看到的清单会不同步。
//
// 这里只负责「取一次、大家共用、写回后就地替换」，不做业务加工：
// 图元合并、接口过滤都由各自的消费方决定。
import type { RequestClient } from '@zjarlin/http/contract'
import { reactive, watch } from 'vue'
import { canvasIdentityRevision } from '../host/identity'
import { ensureDefaultScadaApis } from './asset-client'
import { scadaClient } from './desktop'
import type { ScadaResource } from './view-store'

export const scadaAssetsState = reactive({
  assets: [] as ScadaResource[],
  loaded: false,
  loading: false,
  error: ''
})

let inflight: Promise<ScadaResource[]> | null = null
let generation = 0

/** 用一份新清单整体替换缓存（保存/删除资产后由调用方回传）。 */
export function applyScadaAssets(assets: ScadaResource[]): void {
  scadaAssetsState.assets = assets
  scadaAssetsState.loaded = true
  scadaAssetsState.error = ''
}

/** 清空缓存：切换租户、退出登录后不能把上一个租户的资产留在内存里。 */
export function resetScadaAssets(): void {
  generation++
  inflight = null
  scadaAssetsState.assets = []
  scadaAssetsState.loaded = false
  scadaAssetsState.loading = false
  scadaAssetsState.error = ''
}

/**
 * 读取资产库。
 *
 * 首次请求先补齐当前租户的默认页面接口，再读取资产；并发调用共享同一个请求。
 * 已加载过就直接返回缓存，除非 `force`。
 * 失败不写 `loaded`，下一次调用会自己重试。
 */
export async function loadScadaAssets(request: RequestClient, force = false): Promise<ScadaResource[]> {
  if (!force && scadaAssetsState.loaded) return scadaAssetsState.assets
  if (!force && inflight) return inflight
  const current = generation
  scadaAssetsState.loading = true
  scadaAssetsState.error = ''
  inflight = (async () => {
    try {
      await ensureDefaultScadaApis(request)
      const state = await scadaClient.scadaViews({ action: 'assets' })
      const assets = state.assets ?? []
      if (current === generation) applyScadaAssets(assets)
      return assets
    } catch (cause) {
      if (current === generation) {
        scadaAssetsState.error = cause instanceof Error ? cause.message : String(cause)
      }
      throw cause
    } finally {
      if (current === generation) {
        scadaAssetsState.loading = false
        inflight = null
      }
    }
  })()
  return inflight
}

// 租户切换（登录 / 换租户）时自动作废：缓存里是上一个租户的资产。
watch(canvasIdentityRevision(), () => resetScadaAssets())
