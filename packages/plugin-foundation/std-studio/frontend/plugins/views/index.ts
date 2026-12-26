import { ref, watch, type Ref } from 'vue'
import { UiSkinPlugin, currentUiSkinRegistry } from '@zjarlin/ui-overlay/ui-skin'
import { createApp } from 'vue'
import type { Context } from '@deepseek-ai/cordis'
import ElementPlus from 'element-plus'
import type { Registry } from '../../kernel/registry'
import type { Session } from '../auth'
import ViewManagement from './ViewManagement.vue'
import RoleViewsDialog from './RoleViewsDialog.vue'
import RolePermissionsDialog from './RolePermissionsDialog.vue'
import type { RoleRef, ViewOverride } from './model'

export type ViewsService = {
  overrides: Ref<Record<string, ViewOverride>>
  permissions: Ref<string[] | null | undefined>
  load(): Promise<void>
  saveOverride(input: ViewOverride): Promise<void>
  removeOverride(viewId: string): Promise<void>
  roleViews(role: string): Promise<string[] | null>
  saveRoleViews(role: string, views: string[]): Promise<void>
  refresh(): Promise<void>
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/${path}`, init)
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const text = typeof body === 'string' ? body : String(body?.msg ?? body?.message ?? `请求失败（${response.status}）`)
    throw Error(text)
  }
  return body as T
}

export function createViewsService(ctx: Context, session?: Session): ViewsService {
  const overrides = ref<Record<string, ViewOverride>>({})
  const permissions = ref<string[] | null | undefined>(undefined)

  async function loadOverrides() {
    const list = await request<ViewOverride[]>('views')
    overrides.value = Object.fromEntries((Array.isArray(list) ? list : []).map((item) => [item.viewId, item]))
  }

  async function loadPermissions() {
    const principal = session?.principal?.value
    if (!principal || principal.role === 'admin') { permissions.value = null; return }
    try {
      const result = await request<{ role: string; views: string[] | null }>(`role-views?role=${encodeURIComponent(principal.role)}`)
      permissions.value = result.views
    } catch {
      permissions.value = null
    }
  }

  const service: ViewsService = {
    overrides,
    permissions,
    async load() {
      await Promise.all([
        loadOverrides().catch(() => undefined),
        loadPermissions(),
      ])
    },
    async saveOverride(input) {
      await request<ViewOverride>('views', jsonInit('PUT', input))
      await loadOverrides()
    },
    async removeOverride(viewId) {
      await request('views?viewId=' + encodeURIComponent(viewId), { method: 'DELETE' })
      await loadOverrides()
    },
    async roleViews(role) {
      const result = await request<{ role: string; views: string[] | null }>(`role-views?role=${encodeURIComponent(role)}`)
      return result.views
    },
    async saveRoleViews(role, views) {
      await request('role-views', jsonInit('PUT', { role, views }))
      await loadPermissions()
    },
    async refresh() {
      await service.load()
      const runtimeCrud = (ctx as unknown as { get?: (name: string) => unknown }).get?.('std:runtime-crud') as { refresh?: () => Promise<void> } | undefined
      if (typeof runtimeCrud?.refresh === 'function') await runtimeCrud.refresh()
    },
  }
  return service
}

/** 从角色管理行按钮或视图管理页打开「视图权限」弹窗（独立挂载，主壳与运行期页面都可调用）。 */
export function openRoleViewsDialog(views: ViewsService, registry: Registry, role: RoleRef, onSaved?: () => void) {
  const mount = document.createElement('div')
  document.body.append(mount)
  const app = createApp(RoleViewsDialog, {
    views, registry, role, onSaved,
    onClosed: () => {
      queueMicrotask(() => { app.unmount(); mount.remove() })
    },
  })
  app.use(UiSkinPlugin, { registry: currentUiSkinRegistry() })
  app.use(ElementPlus)
  app.mount(mount)
}

/** 从角色管理行按钮或视图管理页打开「权限码」弹窗（独立挂载）。 */
export function openRolePermissionsDialog(role: RoleRef, onSaved?: () => void) {
  const mount = document.createElement('div')
  document.body.append(mount)
  const app = createApp(RolePermissionsDialog, {
    role, onSaved,
    onClosed: () => {
      queueMicrotask(() => { app.unmount(); mount.remove() })
    },
  })
  app.use(UiSkinPlugin, { registry: currentUiSkinRegistry() })
  app.use(ElementPlus)
  app.mount(mount)
}

export default {
  name: 'views',
  inject: ['std:layout', 'std:auth'],
  apply(ctx: Context) {
    const registry = ctx.get('std:layout') as Registry
    const session = ctx.get('std:auth') as Session | undefined
    const views = createViewsService(ctx, session)
    ctx.provide('std:views', views)
    ctx.effect(() => registry.register('page', {
      id: 'system/views',
      title: '视图管理',
      icon: 'ep:grid',
      menu: { parentName: ['系统管理', '平台配置'], parent: '/system', path: '/system/views', order: 89 },
      component: ViewManagement,
    }))
    if (session) {
      watch(() => session.principal?.value?.role, () => { void views.load() }, { immediate: true })
    } else {
      void views.load()
    }
    ctx.provide('host:row-action', {
      async run(action: { binding?: { kind?: string; target?: string } }, row: Record<string, unknown>) {
        const target = action?.binding?.kind === 'host-action' ? action.binding.target : undefined
        if (target !== 'system:role-views' && target !== 'system:role-permissions') return false
        const code = typeof row.code === 'string' ? row.code : ''
        if (!code || code === 'admin') return false
        const name = typeof row.name === 'string' && row.name ? row.name : code
        if (target === 'system:role-permissions') openRolePermissionsDialog({ code, name })
        else openRoleViewsDialog(views, registry, { code, name })
        return true
      },
    })
  },
}
