// 用户权限页面入口；个人中心由宿主通过 props 装配，不注册旧宿主专用 Profile 页面。
export const pages = import.meta.glob('./frontend/views/system/**/index.vue')
