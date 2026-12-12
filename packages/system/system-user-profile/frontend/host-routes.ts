import { contributeHostRoutes } from '@zjarlin/navigation/contributed-routes'

/** 个人中心是固定路由页，由本包贡献给宿主路由表；组件保持懒加载。 */
contributeHostRoutes({
  path: '/user/profile',
  name: 'profile',
  component: () => import('./ProfilePage.vue'),
  meta: { hidden: true, titleKey: 'account.personalCenter' }
})
