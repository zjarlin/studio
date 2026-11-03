<!-- 用 AG Grid 渲染并编辑 WoT Thing Model；未建模字段由 thingModelDocument.ts 无损保留。 -->
<template>
  <div class="thing-model-editor">
    <el-alert v-if="parseError" :title="parseError" type="error" :closable="false" />

    <!-- 元数据：紧凑横向条，窄屏自动换行 -->
    <div class="meta-bar">
      <label class="meta-field meta-field--title">
        <span class="meta-label">模型标题</span>
        <el-input v-model="rows.title" size="small" placeholder="例如 三相电表" @change="commit" />
      </label>
      <label class="meta-field meta-field--description">
        <span class="meta-label">描述</span>
        <el-input
          v-model="rows.description"
          size="small"
          placeholder="可选，用于说明模型用途"
          @change="commit"
        />
      </label>
    </div>

    <el-tabs v-model="activeTab" class="section-tabs">
      <el-tab-pane :label="`属性 (${rows.properties.length})`" name="properties">
        <div class="grid-toolbar">
          <el-button size="small" :icon="Plus" @click="addProperty">添加属性</el-button>
          <div class="grid-toolbar__ops">
            <el-button
              size="small"
              :icon="Top"
              :disabled="!selectedProperty"
              @click="moveSelected(rows.properties, selectedProperty, -1)"
              >上移</el-button
            >
            <el-button
              size="small"
              :icon="Bottom"
              :disabled="!selectedProperty"
              @click="moveSelected(rows.properties, selectedProperty, 1)"
              >下移</el-button
            >
            <el-button
              size="small"
              type="danger"
              plain
              :icon="Delete"
              :disabled="!selectedProperty"
              @click="removeSelected(rows.properties, selectedProperty)"
              >删除</el-button
            >
          </div>
        </div>
        <AgGridVue
          class="ag-theme-quartz thing-model-grid"
          :row-data="rows.properties"
          :column-defs="propertyColumns"
          :default-col-def="defaultColDef"
          :row-selection="rowSelection"
          :context="gridContext"
          @grid-ready="(event) => (propertyApi = event.api)"
          @row-data-updated="restoreSelection"
          @cell-value-changed="commit"
          @selection-changed="onSelectionChanged('property')"
        />
      </el-tab-pane>

      <el-tab-pane :label="`动作 (${rows.actions.length})`" name="actions">
        <div class="grid-toolbar">
          <el-button size="small" :icon="Plus" @click="addAction">添加动作</el-button>
          <div class="grid-toolbar__ops">
            <el-button
              size="small"
              :icon="Top"
              :disabled="!selectedAction"
              @click="moveSelected(rows.actions, selectedAction, -1)"
              >上移</el-button
            >
            <el-button
              size="small"
              :icon="Bottom"
              :disabled="!selectedAction"
              @click="moveSelected(rows.actions, selectedAction, 1)"
              >下移</el-button
            >
            <el-button
              size="small"
              type="danger"
              plain
              :icon="Delete"
              :disabled="!selectedAction"
              @click="removeSelected(rows.actions, selectedAction)"
              >删除</el-button
            >
          </div>
        </div>
        <AgGridVue
          class="ag-theme-quartz thing-model-grid"
          :row-data="rows.actions"
          :column-defs="actionColumns"
          :default-col-def="defaultColDef"
          :row-selection="rowSelection"
          @grid-ready="(event) => (actionApi = event.api)"
          @row-data-updated="restoreSelection"
          @cell-value-changed="commit"
          @selection-changed="onSelectionChanged('action')"
        />
      </el-tab-pane>

      <el-tab-pane :label="`事件 (${rows.events.length})`" name="events">
        <div class="grid-toolbar">
          <el-button size="small" :icon="Plus" @click="addEvent">添加事件</el-button>
          <div class="grid-toolbar__ops">
            <el-button
              size="small"
              :icon="Top"
              :disabled="!selectedEvent"
              @click="moveSelected(rows.events, selectedEvent, -1)"
              >上移</el-button
            >
            <el-button
              size="small"
              :icon="Bottom"
              :disabled="!selectedEvent"
              @click="moveSelected(rows.events, selectedEvent, 1)"
              >下移</el-button
            >
            <el-button
              size="small"
              type="danger"
              plain
              :icon="Delete"
              :disabled="!selectedEvent"
              @click="removeSelected(rows.events, selectedEvent)"
              >删除</el-button
            >
          </div>
        </div>
        <AgGridVue
          class="ag-theme-quartz thing-model-grid"
          :row-data="rows.events"
          :column-defs="eventColumns"
          :default-col-def="defaultColDef"
          :row-selection="rowSelection"
          @grid-ready="(event) => (eventApi = event.api)"
          @row-data-updated="restoreSelection"
          @cell-value-changed="commit"
          @selection-changed="onSelectionChanged('event')"
        />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>
<script setup lang="ts">
import 'ag-grid-community/styles/ag-grid.css'
import 'ag-grid-community/styles/ag-theme-quartz.css'
import { AgGridVue } from 'ag-grid-vue3'
import type { ColDef, GridApi, RowSelectionOptions } from 'ag-grid-community'
import { ref, watch } from 'vue'
import { Plus, Top, Bottom, Delete } from '@element-plus/icons-vue'
import ThingModelDictCell from './ThingModelDictCell.vue'
import ThingModelEnumCell from './ThingModelEnumCell.vue'
import {
  buildThingModelDocument,
  createActionRow,
  createEventRow,
  createPropertyRow,
  emptyThingModelRows,
  moveRow,
  parseThingModelRows,
  uniqueKey,
  validateThingModelRows,
  type ThingActionRow,
  type ThingEventRow,
  type ThingModelRows,
  type ThingPropertyRow
} from './thingModelDocument'

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const typeOptions = ['', 'number', 'integer', 'string', 'boolean', 'object', 'array', 'null']
const rows = ref<ThingModelRows>(emptyThingModelRows())
const parseError = ref('')
const activeTab = ref('properties')
let emitted = ''

const propertyApi = ref<GridApi>()
const actionApi = ref<GridApi>()
const eventApi = ref<GridApi>()
const selectedProperty = ref<ThingPropertyRow>()
const selectedAction = ref<ThingActionRow>()
const selectedEvent = ref<ThingEventRow>()

watch(
  () => props.modelValue,
  (value) => {
    if (value === emitted) return
    try {
      rows.value = parseThingModelRows(value)
      parseError.value = ''
    } catch (error) {
      parseError.value = `无法解析当前文档：${(error as Error).message}`
    }
  },
  { immediate: true }
)

function commit() {
  if (parseError.value) return
  emitted = buildThingModelDocument(rows.value)
  emit('update:modelValue', emitted)
  refreshDerived()
}

/** 内联字典/枚举单元格已直接改写行数据；这里只回写文档，不强制刷新网格以免打断打开中的下拉。 */
function onInlineChange() {
  if (parseError.value) return
  emitted = buildThingModelDocument(rows.value)
  emit('update:modelValue', emitted)
}

const gridContext = { onInlineChange }

/** 替换 rowData 会清空选择，这里按行对象恢复，便于连续上移/下移或删除。 */
function restoreSelection() {
  propertyApi.value?.forEachNode((node) => node.setSelected(node.data === selectedProperty.value))
  actionApi.value?.forEachNode((node) => node.setSelected(node.data === selectedAction.value))
  eventApi.value?.forEachNode((node) => node.setSelected(node.data === selectedEvent.value))
}

/** 类型变化会影响最小值/最大值的可编辑性与其它派生列。 */
function refreshDerived() {
  propertyApi.value?.refreshCells({ force: true })
}

const numeric = (type: string) => type === 'number' || type === 'integer'
const defaultColDef: ColDef = {
  editable: true,
  resizable: true,
  sortable: false,
  flex: 1,
  minWidth: 90
}
const rowSelection: RowSelectionOptions = {
  mode: 'singleRow',
  enableClickSelection: true,
  checkboxes: false
}
/** 网格替换 rowData 时会短暂清空选择，此时保留上次选中行，避免操作按钮被禁用。 */
function onSelectionChanged(which: 'property' | 'action' | 'event') {
  const api =
    which === 'property' ? propertyApi.value : which === 'action' ? actionApi.value : eventApi.value
  const row = api?.getSelectedRows()[0]
  if (!row) return
  if (which === 'property') selectedProperty.value = row as ThingPropertyRow
  else if (which === 'action') selectedAction.value = row as ThingActionRow
  else selectedEvent.value = row as ThingEventRow
}

/** 下拉选择列：显示中文标签，写入原始值。 */
function selectColumn(field: string, headerName: string, options: string[], width = 120): ColDef {
  return {
    field,
    headerName,
    width,
    minWidth: width,
    flex: 0,
    cellEditor: 'agSelectCellEditor',
    cellEditorParams: { values: options },
    valueFormatter: (params) => (params.value ? params.value : '未指定')
  }
}

/** 复选框列：用 AG Grid 自带的勾选渲染器与编辑器。 */
function booleanColumn(field: string, headerName: string, width = 72): ColDef {
  return {
    field,
    headerName,
    width,
    minWidth: width,
    flex: 0,
    cellRenderer: 'agCheckboxCellRenderer',
    cellEditor: 'agCheckboxCellEditor'
  }
}

const propertyColumns: ColDef[] = [
  { field: 'key', headerName: '标识', minWidth: 150 },
  { field: 'title', headerName: '名称', minWidth: 130 },
  selectColumn('type', '类型', typeOptions),
  { field: 'unit', headerName: '单位', width: 100, minWidth: 90, flex: 0 },
  booleanColumn('readOnly', '只读'),
  booleanColumn('writeOnly', '只写'),
  {
    field: 'dictType',
    headerName: '字典',
    minWidth: 150,
    editable: false,
    cellRenderer: ThingModelDictCell,
    headerTooltip: '枚举候选取值来自该系统字典'
  },
  {
    field: 'enumText',
    headerName: '枚举（字典多选）',
    minWidth: 220,
    editable: false,
    cellRenderer: ThingModelEnumCell,
    headerTooltip: '从字典多选取值；未绑定字典时可直接输入，逗号分隔回写'
  },
  { field: 'defaultText', headerName: '默认值', minWidth: 120 },
  {
    field: 'minimum',
    headerName: '最小值',
    width: 100,
    minWidth: 90,
    flex: 0,
    editable: (params) => numeric(params.data?.type)
  },
  {
    field: 'maximum',
    headerName: '最大值',
    width: 100,
    minWidth: 90,
    flex: 0,
    editable: (params) => numeric(params.data?.type)
  },
  { field: 'description', headerName: '说明', minWidth: 150 }
]

const actionColumns: ColDef[] = [
  { field: 'key', headerName: '标识', minWidth: 170 },
  { field: 'title', headerName: '名称', minWidth: 140 },
  { field: 'description', headerName: '说明', minWidth: 160 },
  {
    field: 'input',
    headerName: '输入参数（JSON Schema）',
    minWidth: 260,
    cellEditor: 'agLargeTextCellEditor',
    cellEditorPopup: true
  },
  {
    field: 'output',
    headerName: '输出参数（JSON Schema）',
    minWidth: 260,
    cellEditor: 'agLargeTextCellEditor',
    cellEditorPopup: true
  }
]

const eventColumns: ColDef[] = [
  { field: 'key', headerName: '标识', minWidth: 170 },
  { field: 'title', headerName: '名称', minWidth: 140 },
  { field: 'description', headerName: '说明', minWidth: 160 },
  {
    field: 'data',
    headerName: '数据定义（JSON Schema）',
    minWidth: 300,
    cellEditor: 'agLargeTextCellEditor',
    cellEditorPopup: true
  }
]

// AG Grid 按引用比较 rowData，必须整体替换数组才能刷新显示。
function addProperty() {
  rows.value.properties = [
    ...rows.value.properties,
    createPropertyRow(
      uniqueKey(
        rows.value.properties.map((row) => row.key),
        'property'
      )
    )
  ]
  commit()
}
function addAction() {
  rows.value.actions = [
    ...rows.value.actions,
    createActionRow(
      uniqueKey(
        rows.value.actions.map((row) => row.key),
        'action'
      )
    )
  ]
  commit()
}
function addEvent() {
  rows.value.events = [
    ...rows.value.events,
    createEventRow(
      uniqueKey(
        rows.value.events.map((row) => row.key),
        'event'
      )
    )
  ]
  commit()
}

function moveSelected<T>(list: T[], selected: T, delta: number) {
  const index = list.indexOf(selected)
  if (index < 0) return
  const next = [...list]
  moveRow(next, index, delta)
  replaceList(list, next)
  commit()
}
function removeSelected<T>(list: T[], selected: T) {
  const index = list.indexOf(selected)
  if (index < 0) return
  if (selectedProperty.value === selected) selectedProperty.value = undefined
  if (selectedAction.value === selected) selectedAction.value = undefined
  if (selectedEvent.value === selected) selectedEvent.value = undefined
  replaceList(list, [...list.slice(0, index), ...list.slice(index + 1)])
  commit()
}
/** 把新数组写回 rows 中对应的列表字段，保持引用变化以触发网格刷新。 */
function replaceList<T>(list: T[], next: T[]) {
  if (rows.value.properties === list) rows.value.properties = next as never
  else if (rows.value.actions === list) rows.value.actions = next as never
  else if (rows.value.events === list) rows.value.events = next as never
}

/** 结束所有网格中正在进行的单元格编辑，保证取值前 pending 输入已提交。 */
function flushEdits() {
  propertyApi.value?.stopEditing()
  actionApi.value?.stopEditing()
  eventApi.value?.stopEditing()
}

defineExpose({
  /** 先提交正在编辑的单元格，再返回校验错误列表。 */
  validate: () => {
    flushEdits()
    return validateThingModelRows(rows.value)
  },
  flushEdits
})
</script>
<style scoped>
.thing-model-editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: 1;
  min-height: 0;
}
.meta-bar {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}
.meta-field {
  display: flex;
  align-items: center;
  gap: 8px;
}
.meta-field--title {
  flex: 0 1 320px;
}
.meta-field--description {
  flex: 1 1 360px;
}
.meta-field :deep(.el-input) {
  flex: 1;
}
.meta-label {
  font-size: 13px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
}
.section-tabs {
  flex: 1;
  min-height: 0;
  display: flex;
  /* flex-direction: column; */
}
.section-tabs :deep(.el-tabs__header) {
  margin-bottom: 8px;
}
.section-tabs :deep(.el-tabs__content),
.section-tabs :deep(.el-tab-pane) {
  flex: 1;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
}
.thing-model-grid {
  width: 100%;
  flex: 1 1 auto;
  min-height: 320px;
  /* AG Grid 的外层 wrapper 用 height:100% 解析高度；网格宿主必须是确定高度，
     否则 wrapper 会塌缩到 2px 并把所有行裁掉（属性计数正常但表格空白）。 */
  height: 100%;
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
