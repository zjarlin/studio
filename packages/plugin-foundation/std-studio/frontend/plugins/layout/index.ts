import type { Context } from '@deepseek-ai/cordis'
import { createRegistry } from '../../kernel/registry'
import AdminLayout from './AdminLayout.vue'
import ProfilePage from '../auth/ProfilePage.vue'
export default {
  name: 'layout',
  inject: ['std:router', 'std:auth'],
  apply(ctx: Context) {
    const registry = createRegistry()
    ctx.provide('std:layout', registry)
    ctx.provide('std:shell', AdminLayout)
    ctx.effect(() => registry.register('page', {
      id: 'user/profile',
      title: '个人中心',
      menu: { hidden: true },
      component: ProfilePage,
    }))
  },
}
