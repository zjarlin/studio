import { createApp, type Component } from 'vue'
import type { Context } from '@deepseek-ai/cordis'
import ElementPlus from 'element-plus'
import zhCN from 'element-plus/es/locale/lang/zh-cn'
import type { AuthService, PageAction, PageMenu } from '@zjarlin/plugin-sdk/frontend'
import ResourcePage from './ResourcePage.vue'
import MetadataPage from './MetadataPage.vue'
import TreeTablePage from './TreeTablePage.vue'
import { createLowCodeService, request } from './api'
import { attachLowCodePageAgentService } from './page-agent-service'
import './style.css'
import './detail.css'
import './pages.css'

type PageDescriptor = {
  code: string
  id: string
  title: string
  icon?: string
  kind: 'crud' | 'tree-table'
  source: string
  menu?: PageMenu
  actions?: readonly PageAction[]
  page: {
    type: 'crud' | 'tree-table'
    title: string
    readOnly?: boolean
    tree?: { resource: string; labelProp: string; valueProp: string; parentProp: string; title?: string }
    table?: { resource: string; linkProp: string }
  }
}

/** 低代码页面是独立挂载的子应用：宿主的全局注册不会流进来，所以每个页面自己装插件。 */
function mountComponent(component: Component, props: Record<string, unknown>) {
  return (target: HTMLElement) => {
    const app = createApp(component, props)
    app.use(ElementPlus, { locale: zhCN })
    app.mount(target)
    return () => {
      app.unmount()
      target.replaceChildren()
    }
  }
}

export default {
  name: 'lowcode',
  inject: ['std:layout', 'std:auth'],
  apply(ctx: Context) {
    const layout = ctx.get('std:layout') as { register(kind: 'page', entry: Record<string, unknown>): () => void }
    const auth = ctx.get('std:auth') as AuthService | undefined
    const runHostRowAction = async (action: unknown, row?: Record<string, unknown>) => {
      if (!row) return false
      const gateway = ctx.get('host:row-action') as
        { run?: (action: unknown, row: Record<string, unknown>) => boolean | Promise<boolean> } | undefined
      return await gateway?.run?.(action, row) === true
    }

    let dynamicDisposers: (() => void)[] = []
    let refreshTask: Promise<void> | undefined

    const disposeDynamic = () => {
      for (const dispose of dynamicDisposers.splice(0).reverse()) {
        try { dispose() } catch { /* 卸载顺序由上层决定，单项失败不该拦住其余页面 */ }
      }
    }

    async function bootstrapPages() {
      const pages = await request<{ list: PageDescriptor[] }>('pages')
      disposeDynamic()
      for (const descriptor of pages.list) {
        const component = descriptor.kind === 'tree-table' ? TreeTablePage : ResourcePage
        const entry = {
          id: descriptor.id,
          title: descriptor.title,
          ...(descriptor.icon ? { icon: descriptor.icon } : {}),
          ...(descriptor.menu ? { menu: descriptor.menu } : {}),
          ...(descriptor.actions?.length ? { actions: descriptor.actions } : {}),
          mount: mountComponent(component, {
            descriptor,
            service: ctx.get('std:lowcode'),
            auth: ctx.get('std:auth'),
            hostRowAction: runHostRowAction,
          }),
        }
        try {
          dynamicDisposers.push(layout.register('page', entry))
        } catch (error) {
          console.warn(`[lowcode] 页面 ${descriptor.code} 自举失败：${error instanceof Error ? error.message : String(error)}`)
        }
      }
    }

    // 页面助手服务由壳提供；本包只把页面挂载时暂存的工具接到同一份注册表。
    ctx.inject(['std:page-agent'], pageContext => {
      pageContext.effect(() => attachLowCodePageAgentService(pageContext.get('std:page-agent')!))
    })

    const service = createLowCodeService({
      auth,
      onRefresh: () => {
        refreshTask ??= bootstrapPages().finally(() => { refreshTask = undefined })
        return refreshTask
      },
    })
    ctx.provide('std:lowcode', service)
    ctx.effect(() => () => disposeDynamic())

    layout.register('page', {
      id: 'metadata',
      title: '元数据管理',
      icon: 'ep:grid',
      menu: {
        parentName: '系统管理',
        parent: '/system',
        path: '/system/metadata',
        order: 90,
        permission: 'lowcode:metadata:view',
      },
      actions: [
        { id: 'create', name: '新增元数据', permission: 'lowcode:metadata:create' },
        { id: 'update', name: '编辑元数据', permission: 'lowcode:metadata:update' },
        { id: 'delete', name: '删除元数据', permission: 'lowcode:metadata:delete' },
      ],
      mount: mountComponent(MetadataPage, { auth: ctx.get('std:auth'), service }),
    })

    // 后端元数据就绪后异步自举 CRUD / 左树右表页面；注册表是响应式的，无需刷新整页。
    void bootstrapPages().catch(cause => {
      console.warn(`[lowcode] 元数据页面自举失败：${cause instanceof Error ? cause.message : String(cause)}`)
    })
  },
}