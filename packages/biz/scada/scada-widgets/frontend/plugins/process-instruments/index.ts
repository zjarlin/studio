import type {
    CanvasPlugin,
    SymbolNodeView
} from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'
import { Text } from 'leafer-ui'
import { defineComponent, h, type PropType } from 'vue'

const panelStyle = {
    color: '#9fb8c9',
    fontSize: '12px',
    lineHeight: '1.4'
}

const ProcessValueDisplay = defineComponent({
    name: 'ProcessValueDisplay',
    props: {
        node: { type: Object as PropType<SymbolNodeView>, required: true },
        config: { type: Object as PropType<Record<string, unknown>>, required: true }
    },
    setup(props) {
        return () => {
            const decimals = Math.max(0, Math.min(6, Number(props.config.decimals ?? 1)))
            const value = typeof props.node.value === 'number'
                ? props.node.value.toFixed(decimals)
                : '--'
            return h('div', {
                class: 'process-value-display',
                'data-process-component': props.node.id,
                style: {
                    alignItems: 'center',
                    background: 'transparent',
                    color: 'var(--sym-outline, #b8d2e4)',
                    display: 'flex',
                    flexDirection: 'column',
                    fontFamily: 'var(--font-mono, ui-monospace, monospace)',
                    height: '100%',
                    justifyContent: 'center',
                    width: '100%'
                }
            }, [
                h('span', { style: { fontSize: 'clamp(16px, 22%, 40px)', fontWeight: '700' } }, value),
                h('span', { style: panelStyle }, props.node.label ?? '')
            ])
        }
    }
})

/**
 * 过程仪表组件图元：演示「组件图元」这条路径——真实 Vue 组件直接挂在画布上，
 * 拥有响应式与生命周期，而不是被截图成静态位图。
 * 组件键 `process-value-display` 由资产引用；资产本身只存键，不存源码。
 */
export const PROCESS_VALUE_COMPONENT_KEY = 'process-value-display'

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

/** 组件的渲染实现；注册表用它把资产里的组件键解析成真正的组件。 */
export const PROCESS_VALUE_COMPONENTS = {
    [PROCESS_VALUE_COMPONENT_KEY]: ProcessValueDisplay
}

// 保留旧的导出名，避免宿主侧引用断裂。
export { ProcessValueDisplay, Text }
