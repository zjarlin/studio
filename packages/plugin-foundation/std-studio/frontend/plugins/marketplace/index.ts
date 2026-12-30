import { useMessage } from '@zjarlin/ui-ports/host/message'
import { ref, shallowRef, watch } from 'vue'
import type { Context } from '@deepseek-ai/cordis'
import type { Registry } from '../../kernel/registry'
import { createLoader, listing, type Listing } from '../../kernel/loader'
import type { Session } from '../auth'
import Market from './Market.vue'
import MarketLauncher from './MarketLauncher.vue'
export interface PluginVersion {
  version: string
  sha256: string
  source: string
  installed: boolean
  active: boolean
  autoUpdate: boolean
  name: string
  description: string
}
function createMarket(ctx: Context) {
  const session = ctx.get('std:auth')! as unknown as Session
  const loader = createLoader(ctx, () => session.isAdmin.value)
  /** 调试模式下重新加载：丢掉当前调试会话戳并立即重拉，浏览器会拿新戳重新加载整张模块图。 */
  async function reloadPlugins() {
    loader.invalidateDevSession()
    await refresh()
  }
  const data = shallowRef<Listing>()
  const busy = ref(false)
  const error = ref('')
  const initialized = ref(false)
  async function refresh(path?: string, body: BodyInit = '') {
    if (busy.value || !session.ready.value) {
      return
    }
    busy.value = true
    try {
      if (path) {
        await session.request(path, body)
      }
      const result = listing.parse(await session.request('market'))
      data.value = result
      error.value = ''
      await loader.update(result.plugins)
      if (path === 'check' && !result.error) {
        useMessage().success('已检查更新')
      }
      if (path === 'upload') {
        useMessage().success('制品已上传')
      }
    } catch (e) {
      // `String(Error)` 会带上 `Error: ` 前缀；横幅要的是服务端/传输层给的原因本身。
      const message = e instanceof Error ? e.message : String(e)
      if (path) {
        useMessage().error(message)
      } else {
        error.value = message
      }
    } finally {
      busy.value = false
      initialized.value = true
    }
  }
  ctx.effect(() => {
    const stop = watch(
      session.ready,
      (ready) => {
        if (ready) {
          void refresh()
        }
      },
      { immediate: true },
    )
    const timer = setInterval(() => void refresh(), 15000)
    return () => {
      stop()
      clearInterval(timer)
    }
  })
  async function versions(id: string) {
    return await session.request(`market/${id}/versions`) as PluginVersion[]
  }
  async function activateVersion(id: string, version: string, sha256: string) {
    await refresh(`market/${id}/install`, JSON.stringify({ version, sha256 }))
  }
  /** 每个插件保留的版本数；服务端会按新值立即清理旧制品。 */
  async function setRetain(value: number): Promise<number> {
    try {
      const result = await session.request<{ retain: number }>('market/settings', JSON.stringify({ retain: value }), 'PUT')
      await refresh()
      useMessage().success(`已保留每个插件最新 ${result.retain} 个版本`)
      return result.retain
    } catch (error) {
      useMessage().error(error instanceof Error ? error.message : String(error))
      throw error
    }
  }
  async function setAutoUpdate(id: string, enabled: boolean) {
    await refresh(`market/${id}/auto-update`, JSON.stringify({ enabled }))
    const current = data.value?.plugins.find((item) => item.id === id)
    if (current?.autoUpdate === enabled) {
      useMessage().success(enabled ? '已打开自动更新' : '已固定当前版本')
    }
  }
  return { data, busy, error, refresh, reloadPlugins, versions, activateVersion, setAutoUpdate, setRetain, loader, initialized }
}
export type MarketService = ReturnType<typeof createMarket>
export default {
  name: 'marketplace',
  inject: ['std:auth', 'std:layout'],
  apply(ctx: Context) {
    ctx.provide('std:market', createMarket(ctx))
    const session = ctx.get('std:auth')! as unknown as Session
    const registry = ctx.get('std:layout')! as Registry
    ctx.effect(() => watch(session.isAdmin, (admin, _, onCleanup) => {
      if (!admin) {
        return
      }
      onCleanup(registry.register('page', {
        id: 'market',
        title: '插件市场',
        icon: 'grid',
        menu: { path: '/market', hidden: true },
        component: Market,
      }))
      onCleanup(registry.register('slot', {
        slot: 'header',
        id: 'marketplace',
        title: '插件市场',
        icon: 'grid',
        component: MarketLauncher,
      }))
    }, { immediate: true }))
  },
}
