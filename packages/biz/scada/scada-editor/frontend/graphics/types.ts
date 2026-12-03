/**
 * 画面编辑器切片内的私有形状。
 *
 * 这些类型依赖组件与内核实现（实时 iframe 的缩放框、组件参数表的字段形态），
 * 不属于跨包契约，所以留在同切片的 `types.ts`，不进任何 `shared/`：
 * 把实现细节搬进 `shared` 会让共享层反向依赖 `frontend/`。
 */

/**
 * 实时 iframe 的框：整页源码按设计视口开框（`width/height`）再缩进图元盒子
 * （`scale/x/y`）；普通片段就是图元盒子本身。
 */
export interface LiveFrame {
  width: number
  height: number
  scale: number
  x: number
  y: number
}

/**
 * 组件参数面板的一行：来自图元入口 SFC 的 `defineProps` / `withDefaults`
 * 解析结果（见 `props-contract.mjs`），只覆盖能直接渲染成标量输入的字段。
 */
export interface Field {
  name: string
  type: 'string' | 'number' | 'boolean' | 'unknown'
  required: boolean
  default?: string | number | boolean | null
}

/**
 * 几何面板可编辑的标量字段：与 `DrawingShape` 的同名字段一一对应，
 * `geometryUnits` 之类的表只对这几个键取值。
 */
export type GeometryKey = 'x' | 'y' | 'width' | 'height' | 'scale' | 'rotation' | 'strokeWidth'

/** 装饰段：直接取内核默认表定义的那三块，避免页面再手写一份字符串联合。 */
export type DecorationSection = 'background' | 'border' | 'shadow'

/**
 * 资产引用下拉的一项：只带选择器需要的标识与显示名。
 *
 * 事件动作里的 `screenKey` / `flowKey` / `scriptCode` 都要求「当前租户下真实存在的
 * 资产标识」，作者看不到标识就只能猜。宿主按种类把资产清单交给编辑器，形状收敛成
 * 这一份，避免每个组件各写一遍 `{ code, name }[]`。
 */
export interface ScadaAssetChoice {
  code: string
  name: string
}
