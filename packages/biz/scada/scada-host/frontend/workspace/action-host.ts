import type { InjectionKey, Ref } from 'vue'

/**
 * 工作台顶栏的画布动作槽。
 *
 * CAD / 3D / 合成保存这些按钮属于编辑器，但常驻在画布上方会各占一行高度。
 * 宿主在顶栏放一个空容器并 provide 这个键，编辑器就把按钮 Teleport 过去；
 * 独立挂载（探针、页面设计器）没有槽，Teleport 自动退回原位，行为不变。
 */
export type DrawingActionHost = Ref<HTMLElement | null>

export const DRAWING_ACTION_HOST: InjectionKey<DrawingActionHost> = Symbol.for(
    'scada:drawing-action-host'
)
