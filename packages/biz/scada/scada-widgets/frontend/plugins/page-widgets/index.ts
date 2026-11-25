import type {
    CanvasPlugin,
    PropertyContribution,
    SymbolPlugin
} from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'
import ActionButton from './ActionButton.vue'
import AssetForm from './AssetForm.vue'
import CategoryTree from './CategoryTree.vue'
import DataTable from './DataTable.vue'
import FilterBar from './FilterBar.vue'
import PageCrudLayout from './PageCrudLayout.vue'
import PageSplitLayout from './PageSplitLayout.vue'
import QueryBar from './QueryBar.vue'
import {
    PAGE_BINDING_INPUTS,
    PAGE_BINDING_PORTS,
    PAGE_FILTER_CATEGORY_SOURCES,
    PAGE_WIDGET_DEFINITIONS,
    PAGE_WIDGET_SYMBOLS,
    pageSourceOptions,
    QUERY_FIELD_TYPES
} from './page-widgets.mjs'

// 页面控件插件：把分类树、查询栏、按钮、数据表格做成可拖拽的组态图元。
// 几何定义来自 page-widgets.mjs，与桌面/浏览器 sidecar 共用同一份数据；
// 控件依赖宿主注入的 pageData 渲染真实数据，并把取数/动作请求上抛给宿主执行。
// 控件可见的一切（数据来源、查询条件、左侧树数据、表格列与动作）都是配置出来的，
// 未配置时才回落到数据来源的默认定义。

const sourceOptions = pageSourceOptions()

/** 筛选栏分类来源的中文标签：`none` 是「不需要分类维度」，不是「无来源」。 */
const FILTER_CATEGORY_LABELS: Record<string, string> = {
    product: '产品分类',
    device: '设备分类',
    none: '不显示分类'
}

const sourceProperty: PropertyContribution = {
    key: 'source',
    label: '数据来源',
    kind: 'select',
    default: 'product',
    options: sourceOptions
}

/** 树选中后要过滤哪张列表：布局里填表格图元 ID，平铺场景可留空（退回同来源联动）。 */
const linkSourceProperty: PropertyContribution = {
    key: 'linkSource',
    label: '联动列表节点 ID',
    kind: 'text',
    default: ''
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

/**
 * 表格列：列顺序、标题与宽度都来自配置，空配置代表沿用来源默认列。
 * 枚举列还必须带 options，否则保存一次图纸就会把「在线/离线」翻译表裁掉，
 * 表格只能显示机器值（这是图元设备页 E2E 抓到的真实回归）。
 */
const columnsProperty: PropertyContribution = {
    key: 'columns',
    label: '表格列',
    kind: 'list',
    default: [],
    itemLabelKey: 'label',
    itemSchema: [
        { key: 'key', label: '字段', kind: 'text', default: '' },
        { key: 'label', label: '标题', kind: 'text', default: '' },
        { key: 'width', label: '宽度', kind: 'number', default: 0 },
        { key: 'emptyText', label: '空值文案', kind: 'text', default: '' },
        {
            key: 'options',
            label: '枚举选项',
            kind: 'list',
            default: [],
            itemLabelKey: 'label',
            itemSchema: [
                { key: 'value', label: '值', kind: 'text', default: '' },
                { key: 'label', label: '显示文本', kind: 'text', default: '' }
            ]
        }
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

/** 左侧树数据：配了静态数据就不再请求产品接口，parentId 留空表示根节点。 */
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

/** 绑定词表的中文标签：端口名是协议值，面板里要显示人话。 */
const BINDING_PORT_LABELS: Record<string, string> = {
    row: '行选中',
    categoryId: '分类选中',
    query: '查询提交'
}
const BINDING_INPUT_LABELS: Record<string, string> = {
    params: '查询参数（提交给接口）',
    meta: '只参与元数据选择'
}
function bindingOption(labels: Record<string, string>, value: string) {
    return { label: labels[value] ?? value, value }
}

/**
 * 控件间绑定（输出侧）：把「哪个端口、推给哪个控件、传什么值」写进配置。
 *
 * 目标用控件 ID 指认；取值支持 `row.<路径>`（取选中行字段）、`value`（取端口标量）
 * 与常量文本，与行内动作的方言一致。目标是 `params` 时值会提交给接口，`meta` 时只参与元数据选择。
 */
const bindsProperty: PropertyContribution = {
    key: 'binds',
    label: '联动（推给别的控件）',
    kind: 'list',
    default: [],
    itemLabelKey: 'to',
    itemSchema: [
        { key: 'port', label: '触发', kind: 'select', default: 'row', options: PAGE_BINDING_PORTS.map((value) => bindingOption(BINDING_PORT_LABELS, value)) },
        { key: 'to', label: '目标控件 ID', kind: 'text', default: '' },
        {
            key: 'input',
            label: '目标端口',
            kind: 'select',
            default: 'params',
            options: PAGE_BINDING_INPUTS.map((value) => bindingOption(BINDING_INPUT_LABELS, value))
        },
        {
            // 映射写成键值对列表：canvas-kernel 的 list 属性统一按 itemSchema 的 `key` 取标题。
            // 图纸上手写 `{ 字段: 表达式 }` 也合法，内核按 objectEntry 收敛成同一份列表。
            key: 'map',
            label: '传值',
            kind: 'list',
            default: [],
            itemLabelKey: 'key',
            objectEntry: ['key', 'value'],
            itemSchema: [
                { key: 'key', label: '目标字段', kind: 'text', default: '' },
                { key: 'value', label: '取值（row.字段 / value / 常量）', kind: 'text', default: '' }
            ]
        }
    ]
}

/**
 * 元数据规则：命中条件时替换这个控件自己渲染的列与查询字段。
 * 不配置或未命中都回落节点配置，因此不配就等于既有行为。
 */
const metaRulesProperty: PropertyContribution = {
    key: 'metaRules',
    label: '元数据规则',
    kind: 'list',
    default: [],
    itemSchema: [
        {
            key: 'when',
            label: '条件（全部满足）',
            kind: 'list',
            default: [],
            itemLabelKey: 'field',
            itemSchema: [
                { key: 'field', label: '字段', kind: 'text', default: '' },
                { key: 'equals', label: '等于', kind: 'text', default: '' }
            ]
        },
        {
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
        },
        {
            key: 'queryFields',
            label: '查询字段',
            kind: 'list',
            default: [],
            itemLabelKey: 'label',
            itemSchema: [
                { key: 'key', label: '字段', kind: 'text', default: '' },
                { key: 'label', label: '名称', kind: 'text', default: '' },
                { key: 'placeholder', label: '占位提示', kind: 'text', default: '' }
            ]
        }
    ]
}

/** 页面标题：布局里统一显示，子控件不再各写一层标题。 */
const pageTitleProperty: PropertyContribution = {
    key: 'title',
    label: '页面标题',
    kind: 'text',
    default: '设备管理'
}

/** 左栏宽度：左右布局的最小可用单位为像素，越界由控件夹取。 */
const leftWidthProperty: PropertyContribution = {
    key: 'leftWidth',
    label: '左栏宽度（px）',
    kind: 'number',
    default: 280
}

/**
 * 筛选栏属性：这一行里「分类 / 关键词 / 维护入口」三件事各自可关，
 * 关掉的那件不是隐藏按钮，而是整行重排（关键词吃掉剩下的宽度）。
 */
const filterBarProperties: PropertyContribution[] = [
    sourceProperty,
    {
        key: 'categorySource',
        label: '分类来源',
        kind: 'select',
        // 留空＝跟随数据来源（设备页筛设备分类、产品页筛产品分类）。
        // 不能把默认值写成 'device'：面板补默认值发生在保存前，写死会把产品页也钉成设备分类。
        default: '',
        options: [
            { label: '跟随数据来源', value: '' },
            ...PAGE_FILTER_CATEGORY_SOURCES.map((value) => ({
                label: FILTER_CATEGORY_LABELS[value] ?? value,
                value
            }))
        ]
    },
    { key: 'keywordPlaceholder', label: '搜索占位提示', kind: 'text', default: '' },
    { key: 'showCategory', label: '显示分类筛选', kind: 'boolean', default: true },
    { key: 'showKeyword', label: '显示关键词搜索', kind: 'boolean', default: true },
    { key: 'showManage', label: '显示分类维护入口', kind: 'boolean', default: true },
    { key: 'manageLabel', label: '维护入口提示', kind: 'text', default: '管理分类' },
    { key: 'manageAction', label: '维护动作名', kind: 'text', default: 'category-manage' },
    {
        key: 'debounce',
        label: '输入防抖（毫秒）',
        kind: 'number',
        // 0 = 每次按键都查；上限由契约夹到 2000，面板不重复声明边界。
        default: 300
    },
    { key: 'title', label: '标题', kind: 'text', default: '' }
]

const showCreateProperty: PropertyContribution = {
    key: 'showCreate',
    label: '显示新增按钮',
    kind: 'boolean',
    default: true
}

/**
 * 布局里的筛选栏：默认关闭。
 *
 * 打开后布局多一行「分类 + 关键词 + 分类维护」，其分类来源与列表同源；
 * 关闭时布局结构与既有画面完全一致（不多一行空输入框）。
 */
const layoutFilterProperties: PropertyContribution[] = [
    {
        key: 'showFilter',
        label: '显示筛选栏',
        kind: 'boolean',
        default: false
    },
    {
        key: 'filterCategorySource',
        label: '筛选分类来源',
        kind: 'select',
        default: '',
        options: [
            { label: '跟随列表来源', value: '' },
            ...PAGE_FILTER_CATEGORY_SOURCES.map((value) => ({
                label: FILTER_CATEGORY_LABELS[value] ?? value,
                value
            }))
        ]
    },
    { key: 'filterKeywordPlaceholder', label: '搜索占位提示', kind: 'text', default: '' },
    { key: 'showFilterCategory', label: '显示分类筛选', kind: 'boolean', default: true },
    { key: 'showFilterKeyword', label: '显示关键词搜索', kind: 'boolean', default: true },
    { key: 'showFilterManage', label: '显示分类维护入口', kind: 'boolean', default: true },
    { key: 'filterManageAction', label: '维护动作名', kind: 'text', default: 'category-manage' },
    { key: 'filterDebounce', label: '输入防抖（毫秒）', kind: 'number', default: 300 }
]

const paginationProperty: PropertyContribution = {
    key: 'pagination',
    label: '显示分页',
    kind: 'boolean',
    default: true
}

const rowIndexProperty: PropertyContribution = {
    key: 'rowIndex',
    label: '显示行号',
    kind: 'boolean',
    default: true
}

/** 查询分页表格：查询在上、表格与分页在下的常见增删改查布局。 */
const CRUD_LAYOUT_PROPERTIES: PropertyContribution[] = [
    pageTitleProperty,
    sourceProperty,
    showCreateProperty,
    ...layoutFilterProperties,
    queryFieldsProperty,
    columnsProperty,
    rowActionsProperty,
    paginationProperty,
    rowIndexProperty
]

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
            linkSourceProperty,
            { key: 'title', label: '标题', kind: 'text', default: '产品' },
            { key: 'subtitle', label: '副标题', kind: 'text', default: '' },
            treeProperty,
            bindsProperty
        ]),
        defineSymbol(PAGE_WIDGET_SYMBOLS.filterBar, FilterBar, filterBarProperties),
        defineSymbol(PAGE_WIDGET_SYMBOLS.queryBar, QueryBar, [
            sourceProperty,
            { key: 'title', label: '标题', kind: 'text', default: '查询' },
            queryFieldsProperty,
            metaRulesProperty,
            bindsProperty
        ]),
        defineSymbol(PAGE_WIDGET_SYMBOLS.actionButton, ActionButton, [
            { key: 'text', label: '文本', kind: 'text', default: '按钮' },
            sourceProperty,
            { key: 'action', label: '动作', kind: 'text', default: '' },
            { key: 'payload', label: '参数', kind: 'text', default: '{}' },
            bindsProperty
        ]),
        defineSymbol(PAGE_WIDGET_SYMBOLS.assetTable, DataTable, [
            sourceProperty,
            { key: 'title', label: '标题', kind: 'text', default: '数据列表' },
            { key: 'rowIndex', label: '显示行号', kind: 'boolean', default: true },
            { key: 'pagination', label: '显示分页', kind: 'boolean', default: true },
            columnsProperty,
            rowActionsProperty,
            metaRulesProperty,
            bindsProperty
        ]),
        defineSymbol(PAGE_WIDGET_SYMBOLS.assetForm, AssetForm, [
            sourceProperty,
            { key: 'title', label: '标题', kind: 'text', default: '资产表单' }
        ]),
        defineSymbol(PAGE_WIDGET_SYMBOLS.crudLayout, PageCrudLayout, CRUD_LAYOUT_PROPERTIES),
        defineSymbol(PAGE_WIDGET_SYMBOLS.splitLayout, PageSplitLayout, [
            pageTitleProperty,
            { key: 'mainTitle', label: '右侧标题', kind: 'text', default: '设备列表' },
            { key: 'leftTitle', label: '左栏标题', kind: 'text', default: '产品' },
            leftWidthProperty,
            treeProperty,
            sourceProperty,
            showCreateProperty,
            ...layoutFilterProperties,
            queryFieldsProperty,
            columnsProperty,
            rowActionsProperty,
            paginationProperty,
            rowIndexProperty
        ])
    ]
}
