import { createRouter, createWebHashHistory } from 'vue-router'
import type { Context } from '@deepseek-ai/cordis'
import PageHost from '../layout/PageHost.vue'
import Login from '../auth/Login.vue'

export default {
  name: 'router',
  apply(ctx: Context) {
    const url = new URL(location.href)
    const route = new URL('/' + url.hash.slice(1).replace(/^\/+/, ''), url.origin)
    for (const key of ['status', 'q', 'view']) {
      if (url.searchParams.has(key)) {
        route.searchParams.set(key, url.searchParams.get(key)!)
        url.searchParams.delete(key)
      }
    }
    url.hash = route.pathname + route.search
    history.replaceState(history.state, '', url)
    const historyAdapter = createWebHashHistory()
    ctx.effect(() => () => historyAdapter.destroy())
    ctx.provide(
      'std:router',
      createRouter({
        history: historyAdapter,
        routes: [
          { path: '/login', name: 'login', component: Login, meta: { public: true } },
          { path: '/:id?', name: 'page', component: PageHost },
          { path: '/:pathMatch(.*)*', name: 'not-found', component: PageHost },
        ],
      }),
    )
  },
}
