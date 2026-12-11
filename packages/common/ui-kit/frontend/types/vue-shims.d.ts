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
declare module '@iot-device/**/*.vue' {
    import type { DefineComponent } from 'vue'
    const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
    export default component
}
