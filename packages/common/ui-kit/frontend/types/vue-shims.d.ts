/**
 * 页面包（studio/packages）不在本应用的 tsconfig include 内，
 * 这里声明公共入口的形状；包内部类型由包自身（各应用共同）负责。
 */
declare module 'virtual:page-catalog' {
    import type { Component } from 'vue'
    export const catalog: import('@studio/common/infra-ui/permission-meta/frontend/menu-catalog').MenuCatalog
    export const pages: Record<string, () => Promise<{ default: Component }>>
}
// `virtual:layout-plugins` 与 `virtual:cordis-plugins` 的声明在
// `ui/src/virtual-modules.d.ts`：它们各自要 import 本包的上层（`@zjarlin/layout`），
// 留在 ui-kit 会成为 `ui-kit → layout` 的上行边并参与 9 包环。生成方是
// `@zjarlin/permission-meta`，形状属于「这个宿主装了什么」，由宿主声明。
// 复用包（studio/packages/*）里的 .vue 组件不参与本应用的 vue-tsc 项目，
// 这里只声明「存在一个 Vue 组件」这个事实，组件内部类型由包自身负责。
declare module '@ui-kit/components/*.vue' {
    import type { DefineComponent } from 'vue'
    const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
    export default component
}

declare module '@iot-device/**/*.vue' {
    import type { DefineComponent } from 'vue'
    const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
    export default component
}
