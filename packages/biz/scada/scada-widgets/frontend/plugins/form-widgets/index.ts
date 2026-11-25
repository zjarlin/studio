import type { CanvasPlugin, PropertyContribution, SymbolPlugin } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'
import DynamicForm from './DynamicForm.vue'
import { FORM_WIDGET_DEFINITIONS, FORM_WIDGET_SYMBOLS } from './form-widgets.mjs'

// 表单图元插件：把「一份表单 schema」放进画布。
// 结构是资产里的配置，值只活在运行态 formStore；组件由宿主构建期打进应用，
// 因此资产被复制、导入、共享时不会带走任何可执行代码。

const properties: PropertyContribution[] = [
    { key: 'title', label: '标题', kind: 'text', default: '动态表单' },
    {
        // 一整段 form-create 规则 JSON：字段数、校验、选项都属于这块结构，拆成固定属性会失真。
        key: 'schema',
        label: '表单结构（form-create 规则 JSON）',
        kind: 'json',
        default: []
    },
    {
        key: 'initialValues',
        label: '初始值（JSON）',
        kind: 'json',
        default: {}
    },
    { key: 'submitText', label: '提交按钮文字', kind: 'text', default: '提交' },
    { key: 'showSubmit', label: '显示提交按钮', kind: 'boolean', default: true }
]

/** 按图元定义取几何，再补组件、属性与设计态预览开关。 */
function defineSymbol(code: string): SymbolPlugin {
    const definition = FORM_WIDGET_DEFINITIONS.find((item: { code: string }) => item.code === code)
    if (!definition) throw new Error('表单图元定义缺失：' + code)
    return {
        ...definition,
        id: definition.code,
        previewComponent: true,
        component: DynamicForm,
        properties
    }
}

export const FORM_WIDGETS_PLUGIN: CanvasPlugin = {
    id: 'form-widgets',
    symbols: [defineSymbol(FORM_WIDGET_SYMBOLS.dynamicForm)]
}
