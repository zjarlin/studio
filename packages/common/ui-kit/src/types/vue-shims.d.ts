/**
 * 页面包（studio/packages）不在本应用的 tsconfig include 内，
 * 这里声明公共入口的形状；包内部类型由包自身（各应用共同）负责。
 */
declare module 'virtual:page-catalog' {
  import type { Component } from 'vue'
  export const catalog: import('@zjarlin/permission-meta/menu-catalog').MenuCatalog
  export const pages: Record<string, () => Promise<{ default: Component }>>
}
// 复用包（studio/packages/*）里的 .vue 组件不参与本应用的 vue-tsc 项目，
// 这里只声明「存在一个 Vue 组件」这个事实，组件内部类型由包自身负责。
declare module '@ui-kit/components/*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}

declare module '@iot/**/*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}

declare module '@zjarlin/system-user-ui/src/views/Profile/PersonalCenter.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent
  export default component
}

// 系统页面包里的菜单表单：侧栏右键快捷管理复用同一张表单（open/getTree 由包自身维护），
// 这里只声明「存在一个带 open(type, id?, parentId?) 的 Vue 组件」。
declare module '@zjarlin/system-user-ui/src/views/system/menu/MenuForm.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown> & {
    open: (type: string, id?: number, parentId?: number) => Promise<void>
  }
  export default component
}
