import { defineAsyncComponent } from 'vue'
import type { CanvasPlugin, SymbolPart } from '@zjarlin/canvas-kernel/plugin/types'

/**
 * 组件图元：实现用真实 Vue SFC，Three.js 代码放在异步块里。
 *
 * 把 `ThreeTank.vue` 做成 `defineAsyncComponent` 是这条路径的硬要求：
 * 编辑器只在「真的挂载了这个图元」时才加载 three 那一段 chunk，
 * 不允许为了图库缩略图让每个打开画布的人都付一遍 Three.js 首屏体积。
 */
const ThreeTank = defineAsyncComponent(() => import('./ThreeTank.vue'))

const parts: SymbolPart[] = [
  { id: 'frame', d: 'M0 0H260V200H0Z', fill: 'body', stroke: 'outline', strokeWidth: 1 },
  { id: 'grid', d: 'M24 160H236M130 28V172', stroke: 'outline', strokeWidth: 0.6 },
  { id: 'tank-body', d: 'M96 58H164V146H96Z', fill: 'none', stroke: 'accent', strokeWidth: 2 },
  { id: 'water', d: 'M98 104H162V144H98Z', fill: 'accent', stroke: 'none' },
  { id: 'pump', d: 'M180 118H206V144H180Z', fill: 'none', stroke: 'outline', strokeWidth: 2 },
  { id: 'label', text: 'THREE', x: 130, y: 184, fontSize: 12, fill: 'outline' }
]

export const THREE_TANK_SYMBOL: CanvasPlugin['symbols'][number] = {
  id: 'three-tank',
  name: 'Three.js 罐体（Vue 组件）',
  category: '演示图元',
  width: 260,
  height: 200,
  parts,
  ports: [],
  component: ThreeTank,
  previewComponent: true,
  properties: [
    { key: 'speed', label: '叶轮转速倍率', kind: 'number', default: 1, group: '动画' }
  ]
}

export const THREE_TANK_PLUGIN: CanvasPlugin = {
  id: 'three-tank-component',
  symbols: [THREE_TANK_SYMBOL]
}
