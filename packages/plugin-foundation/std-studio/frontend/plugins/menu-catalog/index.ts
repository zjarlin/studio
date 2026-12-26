import type { Context } from '@deepseek-ai/cordis'
import { watchEffect } from 'vue'
import {
  createCatalogSync,
  type CatalogSink,
} from '../../../../studio/packages/common/infra-ui/permission-meta/frontend/sync.ts'
import type {
  MenuCatalog,
} from '../../../../studio/packages/common/infra-ui/permission-meta/frontend/catalog/contracts.ts'
import type {
  PluginMenuSource,
  PluginPageAction,
  PluginPageMenu,
} from '../../../../studio/packages/common/infra-ui/permission-meta/frontend/plugin-menus.ts'
import type { Entry, Registry } from '../../kernel/registry'

const APPLICATION = 'std-studio'

/** 底座自身没有构建期 v-meta 目录，基础目录为空，页面全部来自运行期注册表。 */
const baseCatalog = (): MenuCatalog => ({
  schemaVersion: 1,
  application: APPLICATION,
  packages: [],
  menus: [],
})

/** 按注册插件分组；页面 id、menu、actions 与 permission-meta 的契约结构兼容。 */
function runtimePluginSources(registry: Registry): PluginMenuSource[] {
  const grouped = new Map<string, Entry[]>()
  for (const entry of registry.pages.values()) {
    if (entry.slot !== undefined) continue
    const pluginId = entry.pluginId ?? 'studio'
    const list = grouped.get(pluginId) ?? []
    list.push(entry)
    grouped.set(pluginId, list)
  }
  return [...grouped].map(([pluginId, pages]) => ({
    pluginId,
    pages: pages.map((entry) => ({
      id: entry.id,
      title: entry.title,
      icon: entry.icon,
      menu: entry.menu as PluginPageMenu | undefined,
      actions: entry.actions as readonly PluginPageAction[] | undefined,
    })),
  }))
}

export type MenuCatalogService = {
  /** 立即合并当前注册表声明并提交；并发调用共享同一次请求。 */
  sync(): Promise<boolean>
}

export default {
  name: 'menu-catalog',
  inject: ['std:layout'],
  apply(ctx: Context) {
    const registry = ctx.get('std:layout') as Registry
    const sink: CatalogSink = {
      async save(payload) {
        const response = await fetch('/api/menu-catalog', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        if (!response.ok) throw Error(await response.text())
        return response.json()
      },
    }
    const sync = createCatalogSync({
      catalog: baseCatalog(),
      runtimePlugins: () => runtimePluginSources(registry),
      sink,
      hooks: {
        onError: (error) => { console.warn('菜单目录同步失败', error) },
      },
    })
    const service: MenuCatalogService = { sync: () => sync.run() }
    ctx.provide('std:menu-catalog', service)
    // 注册表是 shallowReactive：页面注册/卸载改变 size 时重新合并提交。
    ctx.effect(() => watchEffect(() => {
      void registry.pages.size
      void service.sync().catch(() => undefined)
    }))
  },
}
