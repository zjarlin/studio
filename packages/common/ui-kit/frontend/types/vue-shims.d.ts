/**
 * 页面包（studio/packages）不在本应用的 tsconfig include 内，
 * 这里声明公共入口的形状；包内部类型由包自身（各应用共同）负责。
 */
declare module 'virtual:page-catalog' {
    import type { Component } from 'vue'
    export const catalog: import('@zjarlin/permission-meta/menu-catalog').MenuCatalog
    export const pages: Record<string, () => Promise<{ default: Component }>>
}
// 布局插件与 Cordis 业务插件已经改成宿主真实注册模块里的显式 import
// （`ui/src/host/registrations.ts`），不再需要虚拟模块声明。
// 给不运行 Vue 语言服务的普通 tsc 提供 `.vue` 兜底；vue-tsc / Volar 能解析真实 SFC，
// 实际模块始终优先于这个通配声明，不会把组件 props / emits 退化成宽泛类型。
declare module '*.vue' {
    import type { DefineComponent } from 'vue'
    const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
    export default component
}

// 页面包通过宿主别名导入的 `.vue` 入口：
declare module '@iot-device/**/*.vue' {
    import type { DefineComponent } from 'vue'
    const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
    export default component
}
