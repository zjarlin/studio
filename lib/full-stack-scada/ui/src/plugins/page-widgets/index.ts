import type {
  CanvasPlugin,
  PropertyContribution,
  SymbolPlugin
} from '../../../../../canvas-kernel/ui/src/plugin/types.d.mts'
import CategoryTree from './CategoryTree.vue'
import QueryBar from './QueryBar.vue'
import ActionButton from './ActionButton.vue'
import DataTable from './DataTable.vue'
import AssetForm from './AssetForm.vue'
import {
  QUERY_FIELD_TYPES,
  PAGE_WIDGET_DEFINITIONS,
  PAGE_WIDGET_SYMBOLS,
  pageSourceOptions
} from './page-widgets.mjs'

// 页面控件插件：把分类树、查询栏、按钮、数据表格做成可拖拽的组态图元。
// 几何定义来自 page-widgets.mjs，与桌面/浏览器 sidecar 共用同一份数据；
// 控件依赖宿主注入的 pageData 渲染真实数据，并把取数/动作请求上抛给宿主执行。
// 控件可见的一切（数据来源、查询条件、左侧树数据、表格列与动作）都是配置出来的，
// 未配置时才回落到数据来源的默认定义。

const sourceOptions = pageSourceOptions()

const sourceProperty: PropertyContribution = {
  key: 'source',
  label: '数据来源',
  kind: 'select',
  default: 'product',
  options: sourceOptions
}

/** 查询条件：查询区域按这份配置循环渲染，空配置代表沿用来源默认字段。 */
const queryFieldsProperty: PropertyContribution = {
  key: 'queryFields',
  label: '查询条件',
  kind: 'list',
  default: [],
  itemLabelKey: 'label',
  itemSchema: [
    { key: 'key', label: '字段', kind: 'text', default: '' },
    { key: 'label', label: '名称', kind: 'text', default: '' },
    { key: 'placeholder', label: '占位提示', kind: 'text', default: '' },
    { key: 'type', label: '控件', kind: 'select', default: 'text', options: QUERY_FIELD_TYPES.map(toOption) },
    {
      key: 'options',
      label: '下拉选项',
      kind: 'list',
      default: [],
      itemLabelKey: 'label',
      itemSchema: [
        { key: 'value', label: '值', kind: 'text', default: '' },
        { key: 'label', label: '名称', kind: 'text', default: '' }
      ]
    }
  ]
}

/** 表格列：列顺序、标题与宽度都来自配置，空配置代表沿用来源默认列。 */
const columnsProperty: PropertyContribution = {
  key: 'columns',
  label: '表格列',
  kind: 'list',
  default: [],
  itemLabelKey: 'label',
  itemSchema: [
    { key: 'key', label: '字段', kind: 'text', default: '' },
    { key: 'label', label: '标题', kind: 'text', default: '' },
    { key: 'width', label: '宽度', kind: 'number', default: 0 }
  ]
}

/** 行内动作：表格每行的操作按钮，动作名交给宿主解释。 */
const rowActionsProperty: PropertyContribution = {
  key: 'actions',
  label: '行内动作',
  kind: 'list',
  default: [],
  itemLabelKey: 'label',
  itemSchema: [
    { key: 'action', label: '动作', kind: 'text', default: '' },
    { key: 'label', label: '按钮文本', kind: 'text', default: '' }
  ]
}

/** 左侧树数据：配了静态分类就不再取接口分类树，parentId 留空表示根节点。 */
const treeProperty: PropertyContribution = {
  key: 'tree',
  label: '树数据',
  kind: 'list',
  default: [],
  itemLabelKey: 'label',
  itemSchema: [
    // 标识用 id 类型：接口返回的分类 id 常是数字，字符串同样允许。
    { key: 'id', label: '标识', kind: 'id', default: '' },
    { key: 'label', label: '名称', kind: 'text', default: '' },
    { key: 'parentId', label: '上级标识', kind: 'id', default: '' }
  ]
}

function toOption(value: string): { label: string; value: string } {
  return { label: value === 'select' ? '下拉' : '文本框', value }
}

/** 按图元定义取几何，再补充组件、属性与设计态预览开关。 */
function defineSymbol(
  code: string,
  component: SymbolPlugin['component'],
  properties: PropertyContribution[]
): SymbolPlugin {
  const definition = PAGE_WIDGET_DEFINITIONS.find((item: { code: string }) => item.code === code)
  if (!definition) {
    throw new Error('页面控件定义缺失：' + code)
  }
  return {
    ...definition,
    // 图元标识与定义里的 code 一致：前端注册用 id，sidecar 校验用 code。
    id: definition.code,
    previewComponent: true,
    component,
    properties
  }
}

export const PAGE_WIDGETS_PLUGIN: CanvasPlugin = {
  id: 'page-widgets',
  symbols: [
    defineSymbol(PAGE_WIDGET_SYMBOLS.categoryTree, CategoryTree, [
      sourceProperty,
      { key: 'title', label: '标题', kind: 'text', default: '分类' },
      { key: 'subtitle', label: '副标题', kind: 'text', default: '' },
      treeProperty
    ]),
    defineSymbol(PAGE_WIDGET_SYMBOLS.queryBar, QueryBar, [
      sourceProperty,
      { key: 'title', label: '标题', kind: 'text', default: '查询' },
      queryFieldsProperty
    ]),
    defineSymbol(PAGE_WIDGET_SYMBOLS.actionButton, ActionButton, [
      { key: 'text', label: '文本', kind: 'text', default: '按钮' },
      sourceProperty,
      { key: 'action', label: '动作', kind: 'text', default: '' },
      { key: 'payload', label: '参数', kind: 'text', default: '{}' }
    ]),
    defineSymbol(PAGE_WIDGET_SYMBOLS.assetTable, DataTable, [
      sourceProperty,
      { key: 'title', label: '标题', kind: 'text', default: '数据列表' },
      { key: 'rowIndex', label: '显示行号', kind: 'boolean', default: true },
      { key: 'pagination', label: '显示分页', kind: 'boolean', default: true },
      columnsProperty,
      rowActionsProperty
    ]),
    defineSymbol(PAGE_WIDGET_SYMBOLS.assetForm, AssetForm, [
      sourceProperty,
      { key: 'title', label: '标题', kind: 'text', default: '资产表单' }
    ])
  ]
}
