// 驾驶舱页面属于宿主资产：模块只接收一个组件引用，不反向 import 宿主页面。
import { defineComponent, h, type Component } from 'vue'

let dashboard: Component = defineComponent({
  name: 'CanvasDashboardFallback',
  setup: () => () => h('div', { class: 'canvas-dashboard-missing' }, '宿主未提供驾驶舱页面')
})

export function configureCanvasDashboard(component: Component | undefined) {
  if (component) dashboard = component
}

export function canvasDashboard(): Component {
  return dashboard
}
