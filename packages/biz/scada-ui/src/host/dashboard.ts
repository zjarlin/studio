// 驾驶舱页面的宿主装配点。
//
// 包内自带一份完整的大屏工作台（`dashboard/DashboardWorkbench.vue`），宿主不注入也能用；
// 只有需要整体替换成宿主自己的驾驶舱页面时，才通过 `configureCanvasDashboard()` 覆盖。
import type { Component } from 'vue'

let dashboard: Component | undefined

export function configureCanvasDashboard(component: Component | undefined) {
  if (component) dashboard = component
}

/** 未配置时返回 undefined，调用方回落到包内默认工作台。 */
export function canvasDashboard(): Component | undefined {
  return dashboard
}
