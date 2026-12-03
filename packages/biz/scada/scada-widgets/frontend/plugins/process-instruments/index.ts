import type { CanvasPlugin } from '@zjarlin/canvas-kernel/plugin/types'
import { PROCESS_VALUE_COMPONENT_KEY, ProcessValueDisplay } from './components.ts'

/**
 * 过程仪表组件图元：演示「组件图元」这条路径——真实 Vue 组件直接挂在画布上，
 * 拥有响应式与生命周期，而不是被截图成静态位图。
 * 组件键 `process-value-display` 由资产引用；资产本身只存键，不存源码。
 */
const PROCESS_VALUE_SYMBOL = {
    id: 'process-value',
    name: '数值显示（组件）',
    category: '过程仪表面板',
    width: 160,
    height: 72,
    // parts 是静态兜底：导出、缩略图与没有注册组件的宿主按它绘制。
    parts: [
        {
            id: 'frame',
            d: 'M0 0H160V72H0Z',
            fill: 'none',
            stroke: 'outline',
            strokeWidth: 0
        },
        { id: 'label', text: '--', x: 80, y: 42, fontSize: 20, fill: 'outline' }
    ],
    ports: [],
    signals: [],
    component: ProcessValueDisplay,
    previewComponent: true,
    properties: [
        { key: 'decimals', label: '小数位数', kind: 'number' as const, default: 1 }
    ]
}

export const PROCESS_INSTRUMENTS_PLUGIN: CanvasPlugin = {
    id: 'process-instruments',
    symbols: [PROCESS_VALUE_SYMBOL]
}

export { PROCESS_VALUE_COMPONENTS, PROCESS_VALUE_COMPONENT_KEY, ProcessValueDisplay } from './components.ts'
export { Text } from 'leafer-ui'
