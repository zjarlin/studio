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
  PAGE_WIDGET_DEFINITIONS,
  PAGE_WIDGET_SYMBOLS,
  pageSourceOptions
} from './page-widgets.mjs'

// 页面控件插件：把分类树、查询栏、按钮、数据表格做成可拖拽的组态图元。
// 几何定义来自 page-widgets.mjs，与桌面/浏览器 sidecar 共用同一份数据；
// 控件依赖宿主注入的 pageData 渲染真实数据，并把取数/动作请求上抛给宿主执行。

const sourceOptions = pageSourceOptions()

const sourceProperty: PropertyContribution = {
  key: 'source',
  label: '数据来源',
  kind: 'select',
  default: 'product',
  options: sourceOptions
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
      { key: 'subtitle', label: '副标题', kind: 'text', default: '' }
    ]),
    defineSymbol(PAGE_WIDGET_SYMBOLS.queryBar, QueryBar, [
      sourceProperty,
      { key: 'title', label: '标题', kind: 'text', default: '查询' }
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
      { key: 'pagination', label: '显示分页', kind: 'boolean', default: true }
    ]),
    defineSymbol(PAGE_WIDGET_SYMBOLS.assetForm, AssetForm, [
      sourceProperty,
      { key: 'title', label: '标题', kind: 'text', default: '资产表单' }
    ])
  ]
}
