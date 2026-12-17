import type { Context } from '@deepseek-ai/cordis'
import { createRegistry } from '../../kernel/registry'
import AdminLayout from './AdminLayout.vue'
export default {
  name: 'layout',
  inject: ['std:router', 'std:auth'],
  apply(ctx: Context) {
    ctx.provide('std:layout', createRegistry())
    ctx.provide('std:shell', AdminLayout)
  },
}
