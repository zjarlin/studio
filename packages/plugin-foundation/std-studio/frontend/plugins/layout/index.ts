import type { Context } from '@deepseek-ai/cordis'
import type { RouteLocationNormalized } from 'vue-router'
import { createRegistry, resolvePagePath } from '../../kernel/registry'
import AdminLayout from './AdminLayout.vue'
import ProfilePage from '../auth/ProfilePage.vue'
export default {
  name: 'layout',
  inject: ['std:router', 'std:auth'],
  apply(ctx: Context) {
    const registry = createRegistry()
    const router = ctx.get('std:router')
    ctx.provide('std:layout', registry)
    ctx.provide('std:shell', AdminLayout)
    ctx.effect(() => registry.register('page', {
      id: 'user/profile',
      title: '个人中心',
      menu: { hidden: true },
      component: ProfilePage,
    }))
    ctx.effect(() =>
      router.beforeEach((to: RouteLocationNormalized) => {
        const page = Array.from(registry.pages.values()).find((entry) => resolvePagePath(entry) === to.path)
        if (page?.layout) to.meta.layout = page.layout
        else delete to.meta.layout
      }),
    )
  },
}
