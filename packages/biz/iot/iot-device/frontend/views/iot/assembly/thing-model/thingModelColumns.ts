// 物模型表格的列定义：属性 / 动作 / 事件三张表各自消费的字段。
// 单独成模块是为了让编辑器只负责取数、校验与行增删，列配置可以独立演进。
import type { ColDef } from 'ag-grid-community'
import ThingModelDictCell from './ThingModelDictCell.vue'
import ThingModelEnumCell from './ThingModelEnumCell.vue'

const typeOptions = ['', 'number', 'integer', 'string', 'boolean', 'object', 'array', 'null']
const numeric = (type: string) => type === 'number' || type === 'integer'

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

/**
 * 标识列：**只读**。
 *
 * 标识由「名称」自动派生（中文转拼音），且一旦写进数据库就不可更改 —— 点位、告警规则、
 * 组态绑定全都按这个字符串对齐，允许手工改会把既有绑定全部挂空。
 *
 * 新增行会带一个 `property` / `action` / `event` 临时键，只用于「表格 ↔ JSON」往返时
 * 不丢行；它不是给人看的。名称还没填时一律显示「填写名称后自动生成」，否则用户会把
 * 这个临时键当成已生效的标识（甚至以为是输入框坏了、试图双击去改它）。
 */
const keyColumn = (width: number): ColDef => ({
  field: 'key',
  headerName: '标识（按名称生成）',
  minWidth: width,
  editable: false,
  headerTooltip: '由「名称」自动转拼音生成；已保存的标识不可修改',
  valueFormatter: (params) => {
    const title = typeof params.data?.title === 'string' ? params.data.title.trim() : ''
    if (!title) return '（填写名称后自动生成）'
    return params.value ? params.value : '（填写名称后自动生成）'
  }
})

export const propertyColumns: ColDef[] = [
  keyColumn(150),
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

export const actionColumns: ColDef[] = [
  keyColumn(170),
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

export const eventColumns: ColDef[] = [
  keyColumn(170),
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
