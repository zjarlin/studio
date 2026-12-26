import { defineComponent, type PropType, type VNodeChild } from 'vue'

export default defineComponent({
  name: 'BuiCellRenderer',
  props: { nodes: { type: [Array, String, Number, Object] as PropType<VNodeChild>, default: '' } },
  setup(props) { return () => props.nodes as VNodeChild }
})
