<script setup lang="ts">
import { computed, onBeforeUnmount, provide, reactive, ref, type CSSProperties, type VNodeChild } from 'vue'
import CellRenderer from './CellRenderer'

export interface BuiTableColumnMeta {
  id: number
  type: string
  label: string
  prop: string
  width?: string | number
  minWidth?: string | number
  align?: CSSProperties['textAlign']
  fixed?: string
  sortable?: boolean | string
  index?: number | ((index: number) => number)
  cell: (row: Record<string, unknown>, index: number) => unknown
  slots: Record<string, ((scope: Record<string, unknown>) => unknown) | undefined>
}

const props = withDefaults(defineProps<{
  data?: Array<Record<string, unknown>>
  size?: 'small' | 'default' | 'large'
  stripe?: boolean
  maxHeight?: string | number
  height?: string | number
  highlightCurrentRow?: boolean
  rowClassName?: string | ((scope: { row: Record<string, unknown>; rowIndex: number }) => string)
  rowStyle?: string | CSSProperties | ((scope: { row: Record<string, unknown>; rowIndex: number }) => string | CSSProperties | undefined)
  rowKey?: string | ((row: Record<string, unknown>) => string | number)
  treeProps?: Record<string, unknown>
  defaultSort?: Record<string, unknown>
}>(), { data: () => [], size: 'default', stripe: false, highlightCurrentRow: false })
const emit = defineEmits<{
  'row-click': [row: Record<string, unknown>, column: BuiTableColumnMeta | undefined, event: Event]
  'selection-change': [rows: Array<Record<string, unknown>>]
  'sort-change': [value: { prop: string; order: string | null }]
  'current-change': [row: Record<string, unknown> | null]
}>()

const columns = reactive<BuiTableColumnMeta[]>([])
const selected = reactive(new Set<number>())
const expanded = reactive(new Set<number>())
const current = ref<number | null>(null)
provide('bui-table', {
  addColumn(column: BuiTableColumnMeta) { const index = columns.findIndex((item) => item.id === column.id); if (index >= 0) columns[index] = column; else columns.push(column) },
  removeColumn(id: number) { const index = columns.findIndex((item) => item.id === id); if (index >= 0) columns.splice(index, 1) }
})

const rows = computed(() => props.data ?? [])
const selectionColumn = computed(() => columns.find((column) => column.type === 'selection'))
const expandColumn = computed(() => columns.find((column) => column.type === 'expand'))
const visibleColumns = computed(() => columns.filter((column) => column.type !== 'selection' && column.type !== 'expand'))
const scrollStyle = computed(() => ({
  maxHeight: typeof props.maxHeight === 'number' ? `${props.maxHeight}px` : props.maxHeight,
  height: typeof props.height === 'number' ? `${props.height}px` : props.height
}))
function keyOf(row: Record<string, unknown>, index: number) {
  if (typeof props.rowKey === 'function') return String(props.rowKey(row))
  if (typeof props.rowKey === 'string' && row[props.rowKey] != null) return String(row[props.rowKey])
  return String(index)
}
function selectedRows() { return rows.value.filter((row, index) => selected.has(index)) }
function toggleRow(index: number) {
  if (selected.has(index)) selected.delete(index); else selected.add(index)
  emit('selection-change', selectedRows())
}
function toggleAll() {
  if (selected.size === rows.value.length) selected.clear(); else rows.value.forEach((_, index) => selected.add(index))
  emit('selection-change', selectedRows())
}
function clickRow(row: Record<string, unknown>, index: number, event: Event) {
  if (props.highlightCurrentRow) { current.value = index; emit('current-change', row) }
  emit('row-click', row, visibleColumns.value[0], event)
}
function sort(column: BuiTableColumnMeta) {
  if (!column.sortable) return
  const state = (column as BuiTableColumnMeta & { _sort?: string })._sort
  const next = state === 'ascending' ? 'descending' : state === 'descending' ? null : 'ascending'
  ;(column as BuiTableColumnMeta & { _sort?: string })._sort = next ?? undefined
  emit('sort-change', { prop: column.prop, order: next })
}
function cellText(column: BuiTableColumnMeta, row: Record<string, unknown>, index: number): VNodeChild {
  if (column.type === 'index') {
    return String(typeof column.index === 'function' ? column.index(index) : index + 1)
  }
  if (column.slots.default) {
    return column.cell(row, index) as VNodeChild
  }
  return String(row[column.prop] ?? '')
}
function expandCell(column: BuiTableColumnMeta, row: Record<string, unknown>, index: number): VNodeChild {
  return column.slots.default?.({ row, $index: index }) as VNodeChild
}
function rowClass(row: Record<string, unknown>, index: number) {
  return typeof props.rowClassName === 'function' ? props.rowClassName({ row, rowIndex: index }) : props.rowClassName
}
function rowStyle(row: Record<string, unknown>, index: number) {
  return typeof props.rowStyle === 'function' ? props.rowStyle({ row, rowIndex: index }) : props.rowStyle
}
defineExpose({
  clearSelection() { selected.clear(); emit('selection-change', []) },
  toggleRowSelection(row: Record<string, unknown>, value?: boolean) { const index = rows.value.indexOf(row); if (index >= 0) { if (value === false) selected.delete(index); else selected.add(index); emit('selection-change', selectedRows()) } },
  toggleAllSelection() { toggleAll() },
  getSelectionRows: selectedRows
})
onBeforeUnmount(() => { columns.splice(0) })
</script>

<template>
  <div :class="['bui-table', 'el-table', `is-${size}`, { 'is-striped': stripe }]">
    <div class="bui-table__scroll" :style="scrollStyle">
      <table role="table">
        <thead><tr>
          <th v-if="selectionColumn" :style="{ width: typeof selectionColumn.width === 'number' ? `${selectionColumn.width}px` : selectionColumn.width }">
            <input type="checkbox" :checked="rows.length > 0 && selected.size === rows.length" aria-label="全选" @change="toggleAll" />
          </th>
          <th v-if="expandColumn" style="width:36px" />
          <th v-for="column in visibleColumns" :key="column.id" :style="{ width: typeof column.width === 'number' ? `${column.width}px` : column.width, minWidth: typeof column.minWidth === 'number' ? `${column.minWidth}px` : column.minWidth, textAlign: column.align || 'left' }"
            :class="{ 'is-sortable': column.sortable }" @click="sort(column)">{{ column.label }}<span v-if="column.sortable"> ↕</span></th>
        </tr></thead>
        <tbody>
          <template v-for="(row, index) in rows" :key="keyOf(row, index)">
            <tr :class="[rowClass(row, index), { 'is-current': highlightCurrentRow && current === index }]" :style="rowStyle(row, index)" @click="clickRow(row, index, $event)">
              <td v-if="selectionColumn"><input type="checkbox" :checked="selected.has(index)" aria-label="选择行" @click.stop @change="toggleRow(index)" /></td>
              <td v-if="expandColumn"><button type="button" class="bui-button is-text is-small" :aria-label="expanded.has(index) ? '收起' : '展开'" @click.stop="expanded.has(index) ? expanded.delete(index) : expanded.add(index)">{{ expanded.has(index) ? '▾' : '▸' }}</button></td>
              <td v-for="column in visibleColumns" :key="column.id" :style="{ textAlign: column.align || 'left' }"><CellRenderer :nodes="cellText(column, row, index)" /></td>
            </tr>
            <tr v-if="expandColumn && expanded.has(index)" class="bui-table__expanded"><td :colspan="visibleColumns.length + (selectionColumn ? 1 : 0) + 1"><CellRenderer :nodes="expandCell(expandColumn, row, index)" /></td></tr>
          </template>
          <tr v-if="!rows.length"><td :colspan="visibleColumns.length + (selectionColumn ? 1 : 0) + (expandColumn ? 1 : 0)" class="bui-table__empty">暂无数据</td></tr>
        </tbody>
      </table>
    </div>
    <div class="bui-table__slots" style="display:none"><slot /></div>
  </div>
</template>
