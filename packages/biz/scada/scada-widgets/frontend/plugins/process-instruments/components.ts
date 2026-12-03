import type { SymbolNodeView } from '@zjarlin/canvas-kernel/plugin/types'
import { defineComponent, h, type PropType } from 'vue'

const panelStyle = {
    color: '#9fb8c9',
    fontSize: '12px',
    lineHeight: '1.4'
}

export const ProcessValueDisplay = defineComponent({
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

export const PROCESS_VALUE_COMPONENT_KEY = 'process-value-display'

/** 组件的渲染实现；注册表用它把资产里的组件键解析成真正的组件。 */
export const PROCESS_VALUE_COMPONENTS = {
    [PROCESS_VALUE_COMPONENT_KEY]: ProcessValueDisplay
}
