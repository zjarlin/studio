import { Text } from 'leafer-ui'
import { defineComponent, h, type PropType } from 'vue'
import type {
  CanvasPlugin,
  SymbolNodeView
} from '../../../../../canvas-kernel/ui/src/plugin/types.d.mts'

type DrawingSceneView = {
  nodes?: Array<{ symbol?: string }>
}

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
          background: '#08131d',
          border: `2px solid ${props.node.state === 'alarm' ? '#fb7185' : '#38bdf8'}`,
          color: '#e5f5ff',
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          justifyContent: 'center',
          overflow: 'hidden',
          width: '100%'
        }
      }, [
        h('span', { style: { ...panelStyle, color: '#7dd3fc' } }, String(props.config.title ?? props.node.id)),
        h('strong', { style: { fontSize: '28px', fontVariantNumeric: 'tabular-nums' } }, `${value} ${String(props.config.unit ?? '')}`.trim())
      ])
    }
  }
})

function processNodeCount(scene?: DrawingSceneView) {
  return scene?.nodes?.filter((node) => node.symbol?.startsWith('process-')).length ?? 0
}

const ProcessPaletteSummary = defineComponent({
  name: 'ProcessPaletteSummary',
  props: { scene: Object as PropType<DrawingSceneView> },
  setup(props) {
    return () => h('output', {
      'data-process-slot': 'leftPanel',
      style: panelStyle
    }, `过程仪表 ${processNodeCount(props.scene)} 个`)
  }
})

const ProcessToolbarSummary = defineComponent({
  name: 'ProcessToolbarSummary',
  props: { scene: Object as PropType<DrawingSceneView> },
  setup(props) {
    return () => h('output', {
      'data-process-slot': 'toolbar',
      style: panelStyle
    }, `过程仪表 ${processNodeCount(props.scene)} 个`)
  }
})

const ProcessInspector = defineComponent({
  name: 'ProcessInspector',
  props: {
    node: Object as PropType<SymbolNodeView>,
    editing: Boolean,
    update: Function as PropType<(patch: Record<string, unknown>) => void>
  },
  setup(props) {
    return () => {
      if (!props.node?.symbol.startsWith('process-')) {
        return null
      }
      return h('button', {
        type: 'button',
        disabled: !props.editing,
        'data-process-slot': 'inspector',
        onClick: () => props.update?.({
          config: { ...props.node?.config, decimals: 1, unit: '' }
        })
      }, '恢复仪表显示格式')
    }
  }
})

const ProcessRuntimeSummary = defineComponent({
  name: 'ProcessRuntimeSummary',
  props: { node: Object as PropType<SymbolNodeView> },
  setup(props) {
    return () => {
      if (!props.node?.symbol.startsWith('process-')) {
        return null
      }
      return h('output', {
        'data-process-slot': 'rightPanel',
        style: panelStyle
      }, `状态 ${props.node.quality ?? props.node.state ?? 'idle'}`)
    }
  }
})

export const PROCESS_INSTRUMENTS_PLUGIN: CanvasPlugin = {
  id: 'process-instruments',
  symbols: [
    {
      id: 'process-value-display',
      name: '数值显示器',
      category: '仪表',
      width: 160,
      height: 88,
      parts: [
        { id: 'body', d: 'M 2 2 H 158 V 86 H 2 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 },
        { id: 'value', text: '00.0', y: 58, fontSize: 28, fill: 'accent' }
      ],
      ports: [],
      component: ProcessValueDisplay,
      properties: [
        { key: 'title', label: '标题', kind: 'text', default: '过程值' },
        { key: 'unit', label: '单位', kind: 'text', default: '' },
        { key: 'decimals', label: '小数位', kind: 'number', default: 1 }
      ],
      events: [
        {
          id: 'show-process-value',
          kind: 'DOUBLE_CLICK',
          label: '双击显示过程值',
          onEvent(_payload, node) {
            return [{ type: 'SHOW_MESSAGE', message: `${node.id}：${node.value ?? '--'}` }]
          }
        }
      ],
      render({ group, node, palette }) {
        const label = new Text({
          text: String(node.config?.title ?? '过程值'),
          x: 8,
          y: 6,
          width: 144,
          fontSize: 12,
          textAlign: 'center',
          fill: palette.accent ?? '#38bdf8',
          hittable: false
        })
        group.add(label)
        return () => label.remove()
      }
    }
  ],
  slots: {
    leftPanel: [ProcessPaletteSummary],
    toolbar: [ProcessToolbarSummary],
    inspector: [ProcessInspector],
    rightPanel: [ProcessRuntimeSummary]
  }
}
