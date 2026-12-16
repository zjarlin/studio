import { contributeHostRoutes } from '@zjarlin/navigation/contributed-routes'

/**
 * 登录页属于本功能包，路由记录也由本包贡献。
 *
 * 宿主只保留守卫与兜底；`/m/login` 只是历史书签的兼容跳转。
 * 组件保持懒加载：这条登记在 `./di` 求值期执行，不能顺带把登录页拉进首包。
 */
contributeHostRoutes(
  {
    path: '/login',
    name: 'login',
    component: () => import('./LoginRoute.vue'),
    meta: { public: true, hidden: true, titleKey: 'account.login', layout: 'fullscreen' }
  },
  {
    path: '/m/login',
    name: 'mobile-login',
    redirect: (to) => ({ path: '/login', query: to.query }),
    meta: { public: true, hidden: true, titleKey: 'account.login', layout: 'fullscreen' }
  }
)
