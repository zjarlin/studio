import type { Context } from '@deepseek-ai/cordis'
import type { RouteLocationNormalized } from 'vue-router'
import { watch } from 'vue'
import { createRegistry, findPageByPath, resolvePagePath } from '../../kernel/registry'
import PageHost from './PageHost.vue'
import { createPageRouteSync } from './pageRoutes'
import ShellHost from './ShellHost.vue'
import ProfilePage from '../auth/ProfilePage.vue'
export default {
  name: 'layout',
  inject: ['std:router', 'std:auth'],
  apply(ctx: Context) {
    const registry = createRegistry()
    const router = ctx.get('std:router')!
    ctx.provide('std:layout', registry)
    ctx.provide('std:shell', ShellHost)
    ctx.effect(() => registry.register('page', {
      id: 'user/profile',
      title: '个人中心',
      menu: { hidden: true },
      component: ProfilePage,
    }))
    ctx.effect(() =>
      router.beforeEach((to: RouteLocationNormalized) => {
        const page = findPageByPath(registry.pages, to.path)
        if (page?.layout) to.meta.layout = page.layout
        else delete to.meta.layout
      }),
    )
    const routeSync = createPageRouteSync(router, PageHost, registry.pages)
    ctx.effect(() => {
      const stop = watch(
        () =>
          Array.from(registry.pages.values())
            .map((entry) => `${entry.id}\u0000${resolvePagePath(entry)}\u0000${registry.revisions.get(entry.id) ?? 0}`)
            .join('\n'),
        () => routeSync.sync(),
        { immediate: true },
      )
      return () => {
        stop()
        routeSync.dispose()
      }
    })
  },
}
