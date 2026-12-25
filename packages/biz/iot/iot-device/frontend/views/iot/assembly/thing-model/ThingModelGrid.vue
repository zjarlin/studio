<!--
  物模型单张表的编辑面：工具栏（新增 / 上移 / 下移 / 删除）+ AG Grid + 选中恢复。
  三个页签（属性 / 动作 / 事件）只在列定义与数据上不同，行增删与移动仍由 ThingModelEditor 持有。
-->
<template>
  <div class="model-grid">
    <div class="grid-toolbar">
      <UiButton size="small" :icon="'ep:plus'" @click="emit('add')">{{ addLabel }}</UiButton>
      <div class="grid-toolbar__ops">
        <UiButton size="small" :icon="'ep:top'" :disabled="!selected" @click="emit('move', selected!, -1)"
          >上移</UiButton
        >
        <UiButton size="small" :icon="'ep:bottom'" :disabled="!selected" @click="emit('move', selected!, 1)"
          >下移</UiButton
        >
        <UiButton
          size="small"
          type="danger"
          plain
          :icon="'ep:delete'"
          :disabled="!selected"
          @click="emit('remove', selected!)"
          >删除</UiButton
        >
      </div>
    </div>
    <!-- `theme="legacy"`：这个组件同时引入了 ag-grid.css 与 ag-theme-quartz.css，
         必须显式关掉 v33 起默认的 Theming API，否则两套主题同时生效（AG Grid #239）。 -->
    <AgGridVue
      class="ag-theme-quartz thing-model-grid"
      theme="legacy"
      :column-defs="columns"
      :default-col-def="defaultColDef"
      :row-selection="rowSelection"
      :context="context"
      @grid-ready="onGridReady"
      @row-data-updated="restoreSelection"
      @cell-value-changed="emit('change')"
      @selection-changed="onSelectionChanged"
    />
  </div>
</template>

<script setup lang="ts" generic="T extends object">
import 'ag-grid-community/styles/ag-grid.css'
import 'ag-grid-community/styles/ag-theme-quartz.css'
import { AgGridVue } from 'ag-grid-vue3'
import type { ColDef, GridApi, RowSelectionOptions } from 'ag-grid-community'
import './agGridSetup.ts'
import { nextTick, ref, toRaw, watch } from 'vue'
import { Icon } from '@zjarlin/ui-icon/icon'
import { UiButton } from '@zjarlin/ui-overlay'

const props = defineProps<{
  /** 当前表的列定义，由调用方按属性 / 动作 / 事件给出。 */
  columns: ColDef[]
  /** 当前表的行数据；必须是整体替换的新数组，AG Grid 按引用比较刷新。 */
  rows: T[]
  /** 工具栏新增按钮的文案，例如「添加属性」。 */
  addLabel: string
  /** 透传给单元格渲染器的上下文（内联字典/枚举改动回写用）。 */
  context?: unknown
}>()

const emit = defineEmits<{
  add: []
  move: [row: T, delta: number]
  remove: [row: T]
  change: []
}>()

const api = ref<GridApi<T>>()
const selected = ref<T>()
const rowSelection: RowSelectionOptions = {
  mode: 'singleRow',
  enableClickSelection: true,
  checkboxes: false
}
const defaultColDef: ColDef = {
  editable: true,
  resizable: true,
  sortable: false,
  flex: 1,
  minWidth: 90
}

function onGridReady(event: { api: GridApi<T> }) {
  api.value = event.api
  // 不要用 `:row-data` 绑定：ag-grid-vue3 v33 起会把普通对象行**深拷贝**一份再交给网格
  // （内部 `cloneRowData()`），于是单元格编辑改的是副本，`rows` 与物模型文档永远拿不到改动
  // —— 症状是「能输入、但保存后丢失 / 名称改了标识不刷新」。
  // 直接把源数组（去掉 Vue 代理，保留对象引用）交给 API，网格与调用方共享同一批行对象。
  event.api.setGridOption('rowData', toRaw(props.rows))
}

// 行增删/移动时调用方整体替换数组：同样走 API，避免上面说的深拷贝。
watch(
  () => props.rows,
  (rows) => {
    api.value?.setGridOption('rowData', toRaw(rows))
  }
)

/** 网格替换 rowData 时会短暂清空选择，此时保留上次选中行，避免操作按钮被禁用。 */
function onSelectionChanged() {
  const row = api.value?.getSelectedRows()[0]
  if (row) selected.value = row
}

function restoreSelection() {
  // 行被删除后仍持有旧对象会让「上移 / 下移 / 删除」保持可用却点不动，这里一并清掉。
  if (selected.value && !props.rows.includes(selected.value)) selected.value = undefined
  api.value?.forEachNode((node) => node.setSelected(node.data === selected.value))
}

defineExpose({
  /** 结束正在编辑的单元格；取值/校验前必须先提交 pending 输入。 */
  stopEditing: () => api.value?.stopEditing(),
  /** AG Grid 直接改写行对象，派生展示需显式刷新单元格。 */
  refreshCells: () => api.value?.refreshCells({ force: true }),
  /**
   * 新增行后把输入焦点落到该行的「名称」列。
   * 标识列只读、由名称派生，用户要做的第一步就是填名称；自动聚焦避免出现
   * 「加了一行却停在只读标识上、以为输入框坏了」的错觉。
   */
  focusTitleOfLastRow: () => {
    void nextTick(() => {
      const count = api.value?.getDisplayedRowCount() ?? 0
      if (count > 0) api.value?.startEditingCell({ rowIndex: count - 1, colKey: 'title' })
    })
  }
})
</script>

<style scoped>
.model-grid {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.thing-model-grid {
  flex: 1 1 auto;
  /* AG Grid 的 .ag-root-wrapper 自己写死 height:100%，宿主必须是可解析的确定高度。
     宿主用 flex 容器 + wrapper 撑开，避免百分比高度在「弹窗 → 页签 → 网格」的嵌套
     flex 里退化成 auto（wrapper 塌缩到 2px 只剩边框，表头与行全被裁掉，
     表现为「属性 (8) 计数正常但列表空白」，2026-11-11 实测回归）。 */
  display: flex;
  flex-direction: column;
  /* 表格至少保留可用的行数；空间不足时由页签内容区滚动（见 ThingModelEditor 的
     .section-tabs .el-tabs__content 注释），而不是把表格压成看不见的几条像素。 */
  min-height: 320px;
  width: 100%;
}
.thing-model-grid :deep(.ag-root-wrapper) {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
}
.grid-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}
.grid-toolbar__ops {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
