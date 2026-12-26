<script setup lang="ts">
import { getCurrentInstance, inject, onBeforeUnmount, onMounted, type CSSProperties } from 'vue'
import type { BuiTableColumnMeta } from './BuiTable.vue'

const props = withDefaults(defineProps<{
  prop?: string
  label?: string
  type?: string
  width?: string | number
  minWidth?: string | number
  align?: CSSProperties['textAlign']
  headerAlign?: string
  fixed?: string
  sortable?: boolean | string
  index?: number | ((index: number) => number)
  showOverflowTooltip?: boolean
  className?: string
}>(), { prop: '', label: '', type: '', align: 'left', sortable: false, showOverflowTooltip: false })
const slots = defineSlots<{ default?: (scope: { row: Record<string, unknown>; $index: number }) => unknown }>()
const table = inject<{ addColumn: (column: BuiTableColumnMeta) => void; removeColumn: (id: number) => void } | null>('bui-table', null)
const id = getCurrentInstance()?.uid ?? Math.random()
const column = {
  id,
  get type() { return props.type },
  get label() { return props.label },
  get prop() { return props.prop },
  get width() { return props.width },
  get minWidth() { return props.minWidth },
  get align() { return props.align },
  get fixed() { return props.fixed },
  get sortable() { return props.sortable },
  get index() { return props.index },
  slots: slots as unknown as BuiTableColumnMeta['slots'],
  cell(row: Record<string, unknown>, index: number) { return slots.default?.({ row, $index: index }) ?? row[props.prop] ?? '' }
}
onMounted(() => table?.addColumn(column))
onBeforeUnmount(() => table?.removeColumn(id))
</script>

<template><span style="display:none"><slot :row="{}" :$index="0" /></span></template>
