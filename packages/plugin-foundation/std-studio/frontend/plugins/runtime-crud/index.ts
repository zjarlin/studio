import type { Context } from '@deepseek-ai/cordis'
import type { PageMenu } from '@zjarlin/plugin-sdk/frontend'
import { activeResolver, installServiceResolver, type ResolvableToken, type ServiceResolver } from '@zjarlin/cordis-ext/resolver'
import { createVueDiPlugin } from '@zjarlin/cordis-ext/frontend/vue'
import { EDEN_CLIENT } from '@zjarlin/http/contract'
import { MENUS_CHANGED_EVENT } from '@zjarlin/navigation/events'
import RuntimeCrudView from '@zjarlin/runtime-crud'
import { installRuntimeCrud } from '@zjarlin/runtime-crud/install'
import { RuntimeCrudService, type RuntimeResourceEntry } from '@zjarlin/runtime-crud/shared'
import { HOST_PAGE_AGENT } from '@zjarlin/ui-ports/shared/page-agent.ts'
import { createApp, h } from 'vue'
import { UiSkinPlugin, currentUiSkinRegistry } from '@zjarlin/ui-overlay/ui-skin'
import type { Registry } from '../../kernel/registry'
import { createRequestClient } from './client.ts'
import { ShellRuntimeCrudService } from './service.ts'
import { parentChainOfPath } from '../layout/menu'

function normalizePath(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().replace(/\/+/g, '/').replace(/\/$/, '')
  if (!normalized || normalized === '/') return undefined
  return normalized.startsWith('/') ? normalized : `/${normalized}`
}

function pageMenuOf(entry: RuntimeResourceEntry): PageMenu | undefined {
  const menu = entry.menu
  if (!menu) return undefined
  const parentPath = normalizePath(menu.parentPath)
  const explicit = typeof menu.path === 'string' && menu.path.trim() ? menu.path.trim() : undefined
  if (!explicit && !menu.name) return undefined
  const path = explicit?.startsWith('/')
    ? explicit
    : parentPath
      ? `${parentPath}/${explicit || `lc_${entry.code}`}`.replace(/\/+/g, '/')
      : explicit
  const parentNames = parentPath ? parentChainOfPath(parentPath) : undefined
  const permission = 'permission' in menu && typeof menu.permission === 'string' ? menu.permission : undefined
  return {
    ...(parentNames?.length ? { parentName: parentNames.length === 1 ? parentNames[0] : parentNames } : {}),
    ...(parentPath ? { parent: parentPath } : {}),
    ...(path ? { path } : {}),
    order: Number(menu.sort ?? 100),
    hidden: menu.visible === false,
    ...(permission ? { permission } : {}),
  }
}

/**
 * 把运行期 CRUD 视图挂到宿主壳的一个容器里。
 *
 * 用 `createApp` 是为了装 resolver 插件（子 app 不继承父 app 的 `app.use`），
 * 所以皮肤注册表要显式再装一次：装的是当前激活的那一套（`currentUiSkinRegistry()`），
 * 宿主切到 Blender 后这个新 app 拿到的也是 Blender。
 */
function mountRuntimeCrud(code: string, resolver: ServiceResolver, i18nOf?: () => unknown) {
  return (target: HTMLElement) => {
    const app = createApp({ render: () => h(RuntimeCrudView, { resource: code }) })
    app.use(createVueDiPlugin(resolver))
    // 子 app 不继承宿主的 `app.use`：RuntimeCrud 内部的 `useI18n()` 会因缺 vue-i18n 抛
    // NOT_INSTALLED。把宿主那一份 i18n 实例显式装进子 app。
    const i18n = i18nOf?.()
    if (i18n) app.use(i18n as (app: unknown) => void)
    app.use(UiSkinPlugin, { registry: currentUiSkinRegistry() })
    installRuntimeCrud()
    app.mount(target)
    return () => {
      app.unmount()
      target.replaceChildren()
    }
  }
}

export default {
  name: 'runtime-crud',
  inject: ['std:layout'],
  apply(ctx: Context) {
    const registry = ctx.get('std:layout') as Registry
    const request = createRequestClient()
    const service = new ShellRuntimeCrudService(request)
    const previous = activeResolver()
    // 宿主的 vue-i18n 实例挂在 `host:i18n` 端口上；子 app 需要显式装它，
    // 由 mountRuntimeCrud 在挂载时读取（插件装载早于 bootstrap 建实例，不能提前拿）。
    const i18nOf = () => {
      try {
        return (ctx.get('host:i18n') as { value?: unknown } | undefined)?.value
      } catch {
        return undefined
      }
    }
    const bindings = new Map<ResolvableToken<unknown>, unknown>([
      [EDEN_CLIENT, request],
      [RuntimeCrudService, service],
    ])
    const pageAgent = ctx.get('std:page-agent') as { registry?: unknown } | undefined
    if (pageAgent?.registry) bindings.set(HOST_PAGE_AGENT, pageAgent.registry)
    const resolver: ServiceResolver = {
      getAll<T>(token: ResolvableToken<T>): T[] {
        return bindings.has(token)
          ? [bindings.get(token) as T]
          : previous.getAll<T>(token)
      },
    }
    const disposeResolver = installServiceResolver(resolver)
    ctx.effect(() => disposeResolver)

    const disposeMetadata = registry.register('page', {
      id: 'metadata',
      title: '元数据管理',
      icon: 'grid',
      menu: {
        parentName: '系统管理',
        parent: '/system',
        path: '/system/metadata',
        order: 90,
        permission: 'runtime_resource:update',
      },
      actions: [
        { id: 'create', name: '新增元数据', permission: 'runtime_resource:create' },
        { id: 'update', name: '编辑元数据', permission: 'runtime_resource:update' },
        { id: 'delete', name: '删除元数据', permission: 'runtime_resource:delete' },
      ],
      mount: mountRuntimeCrud('runtime_resource', resolver, i18nOf),
    })
    ctx.effect(() => disposeMetadata)

    let dynamicDisposers: (() => void)[] = []
    const disposeDynamic = () => {
      for (const dispose of dynamicDisposers.splice(0).reverse()) {
        try { dispose() } catch { /* 单个页面卸载失败不拦住其余页面 */ }
      }
    }
    let refreshTask: Promise<void> | undefined
    const refresh = () => {
      refreshTask ??= (async () => {
        const entries = await service.listResources()
        disposeDynamic()
        for (const entry of entries) {
          if (entry.code === 'runtime_resource') continue
          const menu = pageMenuOf(entry)
          if (!menu) continue
          try {
            dynamicDisposers.push(registry.register('page', {
              id: `lc_${entry.code}`,
              title: entry.menu?.name ?? entry.label ?? entry.code,
              icon: entry.menu?.icon ?? 'grid',
              menu,
              mount: mountRuntimeCrud(entry.code, resolver, i18nOf),
            }))
          } catch (error) {
            console.warn(`[runtime-crud] 页面 ${entry.code} 注册失败：${error instanceof Error ? error.message : String(error)}`)
          }
        }
      })().catch((error) => {
        console.warn(`[runtime-crud] 元数据页面自举失败：${error instanceof Error ? error.message : String(error)}`)
      }).finally(() => { refreshTask = undefined })
      return refreshTask
    }

    ctx.provide('std:runtime-crud', {
      listResources: () => service.listResources(),
      refresh,
    })
    ctx.effect(() => {
      const onChange = () => { void refresh() }
      window.addEventListener(MENUS_CHANGED_EVENT, onChange)
      return () => window.removeEventListener(MENUS_CHANGED_EVENT, onChange)
    })
    ctx.effect(() => disposeDynamic)
    void refresh()
  },
}
