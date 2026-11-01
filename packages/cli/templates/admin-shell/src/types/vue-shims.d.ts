/**
 * 页面包（studio/packages）不在本应用的 tsconfig include 内，
 * 这里声明公共入口的形状；包内部类型由包自身（各应用共同）负责。
 */
declare module '@iot-pages' {
  import type { Component } from 'vue'
  export const pages: Record<string, () => Promise<{ default: Component }>>
}
// 复用包（studio/packages/*）里的 .vue 组件不参与本应用的 vue-tsc 项目，
// 这里只声明「存在一个 Vue 组件」这个事实，组件内部类型由包自身负责。
declare module '@ui-kit/components/*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}

declare module '@iot-workorder/api/*' {
  const api: Record<string, (...args: never[]) => unknown>
  export default api
  export const WorkOrderApi: Record<string, (...args: never[]) => unknown>
  export const FaultReportApi: Record<string, (...args: never[]) => unknown>
  export enum WorkOrderTypeEnum { MAINTENANCE = 1, REPAIR = 2, PATROL = 3, FAULT_REPORT = 4 }
  export enum WorkOrderStatusEnum { PENDING = 0, PROCESSING = 1, COMPLETED = 2, OVERDUE = 3, CANCELLED = 4 }
  export type WorkOrderVO = Record<string, unknown>
  export type WorkOrderFileVO = Record<string, unknown>
  export type WorkOrderHandleReqVO = Record<string, unknown>
}

declare module '@iot-workorder/**/*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}

declare module '@iot/**/*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}
