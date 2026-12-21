import { ref, shallowRef, watch } from 'vue'
import type { Context } from '@deepseek-ai/cordis'
import { ElMessage } from 'element-plus'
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
        ElMessage.success('已检查更新')
      }
      if (path === 'upload') {
        ElMessage.success('制品已上传')
      }
    } catch (e) {
      if (path) {
        ElMessage.error(String(e))
      } else {
        error.value = String(e)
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
  async function setAutoUpdate(id: string, enabled: boolean) {
    await refresh(`market/${id}/auto-update`, JSON.stringify({ enabled }))
    const current = data.value?.plugins.find((item) => item.id === id)
    if (current?.autoUpdate === enabled) {
      ElMessage.success(enabled ? '已打开自动更新' : '已固定当前版本')
    }
  }
  return { data, busy, error, refresh, versions, activateVersion, setAutoUpdate, loader, initialized }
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
        icon: 'market',
        menu: { path: '/market', hidden: true },
        component: Market,
      }))
      onCleanup(registry.register('slot', {
        slot: 'header',
        id: 'marketplace',
        title: '插件市场',
        icon: 'market',
        component: MarketLauncher,
      }))
    }, { immediate: true }))
  },
}
