import type {
    CanvasPlugin,
    PropertyContribution,
    SymbolPlugin
} from '@zjarlin/canvas-kernel/plugin/types'
import ActionButton from './ActionButton.vue'
import AssetForm from './AssetForm.vue'
import CategoryTree from './CategoryTree.vue'
import DataTable from './DataTable.vue'
import FilterBar from './FilterBar.vue'
import PageCrudLayout from './PageCrudLayout.vue'
import PageSplitLayout from './PageSplitLayout.vue'
import ScreenTabs from './ScreenTabs.vue'
import QueryBar from './QueryBar.vue'
import {
    COLUMN_TYPES,
    CRUD_LAYOUT_REGIONS,
    MAX_INLINE_ACTIONS,
    PAGE_BINDING_INPUTS,
    PAGE_BINDING_PORTS,
    PAGE_FILTER_CATEGORY_SOURCES,
    PAGE_WIDGET_DEFINITIONS,
    PAGE_WIDGET_SYMBOLS,
    QUERY_FIELD_TYPES
} from './page-widgets.mjs'

// 页面控件插件：把分类树、查询栏、按钮、数据表格做成可拖拽的组态图元。
// 几何定义来自 page-widgets.mjs，与桌面/浏览器 sidecar 共用同一份数据；
// 控件依赖宿主注入的 pageData 渲染真实数据，并把取数/动作请求上抛给宿主执行。
// 控件可见的一切（数据来源、查询条件、左侧树数据、表格列与动作）都是配置出来的，
// 未配置时才回落到数据来源的默认定义。

/**
 * 数据来源属性：**自由标识**，不是固定下拉。
 *
 * 可编排的来源不止「产品 / 设备」两个 —— 任何登记在 `runtime_resource` 里的资源
 * （`system_user`、`system_post`、`system_tenant`……）都能当来源。写成 `select` 的话，
 * 内核的配置校验（`plugin/config.mjs`：`property.options?.some(...)`）会把名单外的
 * 标识直接判成非法，等于「加一个页面」还要回来改平台。
 *
 * 所以这里是文本输入：内置项只是提示，不是白名单。来源不合法时由
 * `shared/page-source.mjs` 的 `normalizePageSource()` 回落到默认，不静默打错端点。
 */
const sourceProperty: PropertyContribution = {
    key: 'source',
    optionSource: 'resources',
    label: '数据来源（runtime_resource 编码）',
    kind: 'text',
    default: 'product'
}

/**
 * 面板底色。
 *
 * 每个页面图元都是一块自带 `--scada-widget-bg` 的面板；这一层底色会盖住「画面背景」，
 * 于是用户改了整张画面的背景色却看不出来 —— 把底色做成一等配置项，才能
 * 「画面背景 + 面板」分别控制。**平铺的每个控件都要有它**（不只是布局图元）：
 * 页面一旦由多颗图元拼成，任意一块不透明白底都会吃掉那一角的画面背景。
 *
 * 留空＝跟随主题（深色 `#0b1620` / 浅色 `#ffffff`，与页面控件一致）；
 * 填 `transparent` 就透出画面背景。属性面板里是文本控件（Element Plus 的
 * 取色器不能表达 `transparent` 这种关键字，而它正是整页铺满时最常用的值）。
 */
const panelBackgroundProperty: PropertyContribution = {
    key: 'panelBackground',
    label: '面板底色（留空跟随主题）',
    kind: 'text',
    default: ''
}

/**
 * 面板边框。
 *
 * 页面由多颗图元拼成时，每颗图元自带一圈边框 —— 若整页要「铺成一张连续的工作台」，
 * 边框就得能各自去掉。留空＝跟随主题的 `1px solid var(--scada-widget-border)`；
 * 填 `none` 即无边框。
 */
const panelBorderProperty: PropertyContribution = {
    key: 'panelBorder',
    label: '面板边框（留空跟随主题，none 即无边框）',
    kind: 'text',
    default: ''
}

/** 平铺图元共有的外观项：底色与边框必须各自可配，否则整页背景永远被面板盖住。 */
const panelAppearanceProperties: PropertyContribution[] = [panelBackgroundProperty, panelBorderProperty]

/** 列类型的中文标签：功能列在面板里要显示人话，不能暴露 `selection` 这种机器值。 */
const COLUMN_TYPE_LABELS: Record<string, string> = {
    text: '数据列',
    selection: '多选列',
    expand: '展开行'
}

/** 筛选栏分类来源的中文标签：`none` 是「不需要分类维度」，不是「无来源」。 */
const FILTER_CATEGORY_LABELS: Record<string, string> = {
    product: '产品分类',
    device: '设备分类',
    none: '不显示分类'
}

/** 树选中后要过滤哪张列表：布局里填表格图元 ID，平铺场景可留空（退回同来源联动）。 */
const linkSourceProperty: PropertyContribution = {
    key: 'linkSource',
    optionSource: 'tables',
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
        { key: 'key', label: '字段', optionSource: 'fields', kind: 'text', default: '' },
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
        { key: 'key', label: '字段', optionSource: 'fields', kind: 'text', default: '' },
        { key: 'label', label: '标题', kind: 'text', default: '' },
        // 功能列：`selection` 多选、`expand` 展开行。它们不取行字段（`key` 仍必填，用作标识）。
        {
            key: 'type',
            label: '列类型',
            kind: 'select',
            default: 'text',
            options: COLUMN_TYPES.map((value) => ({
                label: COLUMN_TYPE_LABELS[value] ?? value,
                value
            }))
        },
        { key: 'width', label: '宽度', kind: 'number', default: 0 },
        { key: 'emptyText', label: '空值文案', kind: 'text', default: '' },
        // 排序交给后端（`orderBy` / `orderDirection`），前端排序只排当前页会骗人。
        { key: 'sortable', label: '可排序（后端排序）', kind: 'boolean', default: false },
        // 内联开关：声明动作名才有开关；开/关取值与禁用判据都是列级配置。
        { key: 'switchAction', label: '开关动作名', kind: 'text', default: '' },
        { key: 'switchOn', label: '开关-开的值', kind: 'text', default: '1' },
        { key: 'switchOff', label: '开关-关的值', kind: 'text', default: '0' },
        { key: 'switchDisabledFrom', label: '禁用判据字段', optionSource: 'fields', kind: 'text', default: '' },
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
        { key: 'label', label: '按钮文本', kind: 'text', default: '' },
        // 权限码：多个用逗号分隔，任一命中即可。判定在渲染层（宿主 `checkPermi`），
        // 配置层只存原文 —— 没有会话的宿主（设计态、只读大屏）不会因此少渲染按钮。
        { key: 'permission', label: '权限码', kind: 'text', default: '' },
        { key: 'confirm', label: '二次确认文案', kind: 'text', default: '' }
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
        { key: 'to', label: '目标控件 ID', optionSource: 'nodes', kind: 'text', default: '' },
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
                { key: 'field', label: '字段', optionSource: 'fields', kind: 'text', default: '' },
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
                { key: 'key', label: '字段', optionSource: 'fields', kind: 'text', default: '' },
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
                { key: 'key', label: '字段', optionSource: 'fields', kind: 'text', default: '' },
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

/**
 * 写路径：读走登记、写走业务端点。
 *
 * 通用资源能直接写的只有「裸表」。`/system/user`（要算密码摘要）、
 * `/system/dept`（要维护 `leaf_flag`）、`/system/tenant`（连带六张表）这类表的写侧
 * 带着不变量 —— 让 `runtime-crud` 再写一遍就是第二条写路径，两条各自漂移。
 * 这里把写动作指到**已存在的**业务端点，登记表因此不用多一种写语义。
 *
 * 三个动作都可留空：留空的那个仍走 `runtime-crud/<code>/{create,update,delete}`。
 * 路径支持 `{id}` 占位（删除常见 `?id={id}`），只认站内绝对路径。
 */
const writePathProperty: PropertyContribution = {
    key: 'writePath',
    label: '写路径（留空即走 runtime-crud）',
    // `json` 而不是 `object`：配置面板只认这九种控件，`object` 不在其中 ——
    // 写一个不存在的 kind 会让这一项在属性面板里整块消失（比报错更难发现）。
    // 值就是纯 JSON（三个键、`{id}` 占位），`json` 正是它的校验单位。
    kind: 'json',
    default: {}
}

/** 行主键：树形行与多选都按它认行；未配置按 `id`（与 `runtime_resource` 的默认主键一致）。 */
const rowKeyProperty: PropertyContribution = {
    key: 'rowKey',
    optionSource: 'fields',
    label: '行主键字段',
    kind: 'text',
    default: 'id'
}

/**
 * 树形行：填了上级字段名才把扁平列表收成树。
 *
 * 留空＝普通表格（与既有画面完全一致）；填 `parentId` 这类自引用列，
 * 表格就按「父键落在同一页里」收成父子结构，父不在本页的行当根。
 */
const treeParentProperty: PropertyContribution = {
    key: 'treeParentKey',
    optionSource: 'fields',
    label: '树形上级字段（留空即普通表格）',
    kind: 'text',
    default: ''
}

/** 行内动作折叠阈值：前 N 个直接显示，其余进「更多」下拉。 */
const actionInlineProperty: PropertyContribution = {
    key: 'actionInline',
    label: '行内直接显示的按钮数',
    kind: 'number',
    default: MAX_INLINE_ACTIONS
}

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
    ...panelAppearanceProperties,
    { key: CRUD_LAYOUT_REGIONS.search.property, label: '搜索区 · 查询栏节点 ID', kind: 'text', default: '' },
    { key: CRUD_LAYOUT_REGIONS.toolbar.property, label: '内容区 · 操作按钮节点 ID', kind: 'text', default: '' },
    { key: CRUD_LAYOUT_REGIONS.content.property, label: '内容区 · 数据表格节点 ID', kind: 'text', default: '' },
    sourceProperty,
    showCreateProperty,
    ...layoutFilterProperties,
    queryFieldsProperty,
    rowKeyProperty,
    writePathProperty,
    treeParentProperty,
    actionInlineProperty,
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
        defineSymbol(PAGE_WIDGET_SYMBOLS.screenTabs, ScreenTabs, [{
            key: 'tabs', label: '子画面页签', kind: 'list', default: [], itemLabelKey: 'label',
            itemSchema: [
                { key: 'label', label: '标题', kind: 'text', default: '' },
                { key: 'screen', label: '目标画面', kind: 'text', optionSource: 'screens', default: '' }
            ]
        }]),
        defineSymbol(PAGE_WIDGET_SYMBOLS.categoryTree, CategoryTree, [
            ...panelAppearanceProperties,
            sourceProperty,
            linkSourceProperty,
            { key: 'title', label: '标题', kind: 'text', default: '产品' },
            { key: 'subtitle', label: '副标题', kind: 'text', default: '' },
            treeProperty,
            bindsProperty
        ]),
        defineSymbol(PAGE_WIDGET_SYMBOLS.filterBar, FilterBar, filterBarProperties),
        defineSymbol(PAGE_WIDGET_SYMBOLS.queryBar, QueryBar, [
            ...panelAppearanceProperties,
            sourceProperty,
            { key: 'title', label: '标题', kind: 'text', default: '查询' },
            queryFieldsProperty,
            metaRulesProperty,
            bindsProperty
        ]),
        defineSymbol(PAGE_WIDGET_SYMBOLS.actionButton, ActionButton, [
            { key: 'text', label: '文本', kind: 'text', default: '按钮' },
            {
                key: 'buttonType', label: '按钮类型', kind: 'select', default: 'primary',
                // 空串＝Element Plus 默认按钮；缺省（已存画面）由渲染层回落 primary。
                options: [
                    { label: '默认', value: '' },
                    { label: '主要', value: 'primary' },
                    { label: '成功', value: 'success' },
                    { label: '警告', value: 'warning' },
                    { label: '危险', value: 'danger' },
                    { label: '信息', value: 'info' }
                ]
            },
            sourceProperty,
            { key: 'action', label: '动作', kind: 'text', default: '' },
            // 权限码：多个用逗号分隔，任一命中即可。判定在渲染层（宿主 `checkPermi`），
            // 没配就一律显示 —— 不给按钮加权限是绝大多数情况的正确默认。
            { key: 'permission', label: '权限码', kind: 'text', default: '' },
            { key: 'payload', label: '参数', kind: 'text', default: '{}' },
            bindsProperty
        ]),
        defineSymbol(PAGE_WIDGET_SYMBOLS.assetTable, DataTable, [
            ...panelAppearanceProperties,
            sourceProperty,
            { key: 'title', label: '标题', kind: 'text', default: '数据列表' },
            { key: 'rowIndex', label: '显示行号', kind: 'boolean', default: true },
            { key: 'pagination', label: '显示分页', kind: 'boolean', default: true },
            rowKeyProperty,
            writePathProperty,
            treeParentProperty,
            actionInlineProperty,
            columnsProperty,
            rowActionsProperty,
            metaRulesProperty,
            bindsProperty
        ]),
        defineSymbol(PAGE_WIDGET_SYMBOLS.assetForm, AssetForm, [
            ...panelAppearanceProperties,
            sourceProperty,
            { key: 'title', label: '标题', kind: 'text', default: '资产表单' },
            // 节点级开关：打开后必填字段留在主区，非必填字段收进「更多字段」折叠区，
            // 一键可展开（不是删除）。不做全局默认 —— 部门 / 岗位表单不打开就按登记原样展示。
            { key: 'requiredOnly', label: '必填优先（非必填折叠）', kind: 'boolean', default: false },
            // 表单是写动作的**发起方**（提交时把值交给宿主），所以写路径也要在这里
            // 声得出来：只画一个表单、不画表格的画面同样得能指定打到哪个业务端点。
            writePathProperty
        ]),
        defineSymbol(PAGE_WIDGET_SYMBOLS.crudLayout, PageCrudLayout, CRUD_LAYOUT_PROPERTIES),
        defineSymbol(PAGE_WIDGET_SYMBOLS.splitLayout, PageSplitLayout, [
            pageTitleProperty,
            ...panelAppearanceProperties,
            { key: 'mainTitle', label: '右侧标题', kind: 'text', default: '设备列表' },
            { key: 'leftTitle', label: '左栏标题', kind: 'text', default: '产品' },
            leftWidthProperty,
            treeProperty,
            sourceProperty,
            showCreateProperty,
            ...layoutFilterProperties,
            queryFieldsProperty,
            rowKeyProperty,
            writePathProperty,
            treeParentProperty,
            actionInlineProperty,
            columnsProperty,
            rowActionsProperty,
            paginationProperty,
            rowIndexProperty
        ])
    ]
}
