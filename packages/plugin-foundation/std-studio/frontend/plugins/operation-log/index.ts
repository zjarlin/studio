import type { Context } from '@deepseek-ai/cordis'
import { contribute } from '../../kernel/registry'
import OperationLogPage from './OperationLogPage.vue'

export default {
  name: 'operation-log',
  inject: ['std:layout'],
  apply(ctx: Context) {
    contribute(ctx, {
      id: 'system-operation-log',
      title: '操作日志',
      icon: 'document',
      menu: {
        parentName: ['系统管理', '审计日志'],
        parent: '/system',
        path: 'operate-log-page',
        order: 20,
        permission: 'system:operate-log:query',
      },
      component: OperationLogPage,
    })
  },
}
