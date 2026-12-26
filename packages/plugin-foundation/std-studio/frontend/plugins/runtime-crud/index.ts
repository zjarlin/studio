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
import ElementPlus from 'element-plus'
import zhCN from 'element-plus/es/locale/lang/zh-cn'
import { createApp, h } from 'vue'
import { createI18n } from 'vue-i18n'
import { UiSkinPlugin, currentUiSkinRegistry } from '@zjarlin/ui-overlay/ui-skin'
import type { Registry } from '../../kernel/registry'
import { createRequestClient } from './client.ts'
import { ShellRuntimeCrudService } from './service.ts'

const parentSegmentNames: Record<string, string> = {
  system: '系统管理',
  platform: '平台配置',
  infra: '基础设施',
  biz: '业务管理',
  iot: '物联网',
  log: '日志管理',
  ops: '运维管理',
  assets: '资产管理',
  messages: '消息管理',
  mail: '邮件管理',
  sms: '短信管理',
  notify: '站内信管理',
  organization: '组织与权限',
  tenant: '租户管理',
}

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
  const parentNames = parentPath
    ?.split('/')
    .filter(Boolean)
    .map(segment => parentSegmentNames[segment] ?? segment)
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

function mountRuntimeCrud(code: string, resolver: ServiceResolver) {
  return (target: HTMLElement) => {
    const app = createApp({ render: () => h(RuntimeCrudView, { resource: code }) })
    app.use(createVueDiPlugin(resolver))
    app.use(UiSkinPlugin, { registry: currentUiSkinRegistry() })
    app.use(ElementPlus, { locale: zhCN })
    app.use(createI18n({ legacy: false, locale: 'zh-CN', fallbackLocale: 'zh-CN', messages: {} }))
    installRuntimeCrud(app)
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
      icon: 'ep:grid',
      menu: {
        parentName: ['系统管理', '平台配置'],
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
      mount: mountRuntimeCrud('runtime_resource', resolver),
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
              mount: mountRuntimeCrud(entry.code, resolver),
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
