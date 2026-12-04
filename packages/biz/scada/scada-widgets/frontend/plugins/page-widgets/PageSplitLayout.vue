<script setup lang="ts">
import type { NodeDataRequest, SymbolNodeView } from '@zjarlin/canvas-kernel/plugin/types'
import { ElButton } from 'element-plus'
import { computed } from 'vue'
import AssetForm from './AssetForm.vue'
import CategoryTree from './CategoryTree.vue'
import DataTable from './DataTable.vue'
import FilterBar from './FilterBar.vue'
import QueryBar from './QueryBar.vue'

// 「左树右表」布局：左侧产品树、右侧查询 + 分页表格。
// 左右两侧复用同一批页面控件；布局只负责分栏与把请求标注区域，不复制取数逻辑。
const props = defineProps<{
    node: SymbolNodeView
    config: Record<string, unknown>
    data?: Record<string, unknown>
    editing?: boolean
}>()
const emit = defineEmits<{ request: [request: Omit<NodeDataRequest, 'nodeId'>] }>()


// 宿主为每个区域注入一份独立的页面控件数据（键为子控件 ID），布局只做分发。
// 配置与数据都是只读值：这里全部用普通常量，避免 computed 每次展开生成新对象，
// 把本组件的渲染 effect 变成自己的依赖（那会表现为 Maximum recursive updates）。
const nodeId = String(props.node?.id ?? '')
const source = String(props.config.source ?? 'device')
// 取数结果是宿主异步回填的：这里必须跟随 data 变化，否则子控件永远拿不到第一帧之后的数据。
// 宿主把「本布局的子控件数据」按区域放在 data.children 里（与平铺控件的 data 结构一致）。
const childData = computed(() => (props.data?.children as Record<string, unknown>) ?? {})
const region = (part: string) => {
    const value = childData.value?.[part]
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}
const treeData = computed(() => region('tree'))
const filterData = computed(() => region('filter'))
const queryData = computed(() => region('query'))
const tableData = computed(() => region('table'))
const formData = computed(() => region('form'))
const treeView = { ...props.node, id: nodeId + '::tree' }
const filterView = { ...props.node, id: nodeId + '::filter' }
const queryView = { ...props.node, id: nodeId + '::query' }
const tableView = { ...props.node, id: nodeId + '::table' }
const formView = { ...props.node, id: nodeId + '::form' }
const form = computed(() => (formData.value.form as Record<string, unknown>) ?? {})
const formVisible = computed(() => form.value.visible === true)
const status = computed(() => String(tableData.value.status ?? 'idle'))
const leftWidth = (() => {
    const value = Number(props.config.leftWidth)
    return Number.isFinite(value) && value >= 180 && value <= 640 ? Math.trunc(value) : 280
})()
// 左侧树永远列产品本身：标题、来源与数据都由布局统一给，避免再引入分类概念。
// 左树与右侧列表是一对联动控件：树只上报选中项，表格才带业务来源。
// 树若也声明业务来源（device），宿主会把树自己当成表格去刷新，联动反而被挡住。
const treeConfig = {
    ...props.config,
    source: 'product',
    // 树只上报选中项；真正被过滤的是右侧表格子控件。
    linkSource: nodeId + '::table',
    title: String(props.config.leftTitle ?? '产品'),
    subtitle: String(props.config.leftSubtitle ?? ''),
    showCount: props.config.showCount !== false
}
const pageTitle = String(props.config.mainTitle ?? props.config.title ?? '设备列表')

// 子控件不再各写一层标题：只保留一个面板，下方是工具栏、查询、表格与弹窗表单。
const childBase = { ...props.config, source, title: '' }
// 筛选栏的分类来源默认跟列表同源（筛设备→设备分类），与左树的产品无关。
const filterConfig = {
    ...childBase,
    categorySource: String(props.config.filterCategorySource ?? source),
    keywordPlaceholder: String(props.config.filterKeywordPlaceholder ?? ''),
    showKeyword: props.config.showFilterKeyword !== false,
    showCategory: props.config.showFilterCategory !== false,
    showManage: props.config.showFilterManage !== false,
    manageAction: String(props.config.filterManageAction ?? 'category-manage'),
    debounce: props.config.filterDebounce ?? 300
}
const queryConfig = childBase
const tableConfig = {
    ...childBase,
    columns: props.config.columns ?? [],
    actions: props.config.actions ?? [],
    pagination: props.config.pagination !== false,
    rowIndex: props.config.rowIndex !== false
}
const formConfig = childBase

/**
 * 布局内部子控件的请求：带上区域（part）与子控件类型（child），
 * 宿主按「布局节点 + 区域」维护状态；子控件自己不需要知道宿主协议。
 */
/** 子控件事件必须是「静态绑定」：模板里 @request 会被原生 DOM request 覆盖。 */
function treeListeners() {
    return { onRequest: forward('tree', nodeId + '::tree') }
}

function forward(part: string, child: string) {
    return (request: Omit<NodeDataRequest, 'nodeId'>) => {
        emit('request', {
            kind: request.kind,
            params: { ...request.params, part, child }
        })
    }
}

function crudListeners(part: 'filter' | 'query' | 'table' | 'form') {
    return { onRequest: forward(part, nodeId + '::' + part) }
}

function create() {
    if (props.editing === true) return
    emit('request', {
        kind: 'action',
        params: { source: source, part: 'form', child: nodeId + '::form', action: 'create' }
    })
}

function refresh() {
    if (props.editing === true) return
    emit('request', {
        kind: 'refresh',
        params: { source: source, part: 'table', child: nodeId + '::table' }
    })
}

/**
 * 面板外观：底色与边框。留空即不写内联样式，交给 CSS 的 `--scada-widget-*`，
 * 这样「跟随主题」是真正的「不覆盖」，而不是覆盖成一个与主题相同的值。
 */
const panelStyle = computed(() => {
    const style: Record<string, string> = {}
    const background = String(props.config.panelBackground ?? '').trim()
    if (background) style.background = background
    const border = String(props.config.panelBorder ?? '').trim()
    if (border) style.border = border
    return Object.keys(style).length ? style : undefined
})
</script>

<template>
    <section class="split-layout" data-page-widget="split-layout" :data-page-status="status"
        :style="panelStyle">
        <aside class="split-layout__left" :style="{ width: leftWidth + 'px' }">
            <CategoryTree :node="treeView" :config="treeConfig" :data="treeData" :editing="editing"
                v-bind="treeListeners()" />
        </aside>
        <main class="split-layout__main">
            <section class="split-main" data-page-widget="crud-layout" :data-page-status="status">
                <header class="split-main__toolbar">
                    <strong class="split-main__title">{{ pageTitle }}</strong>
                    <span class="split-main__spacer" />
                    <ElButton v-if="config.showCreate !== false" type="primary" :disabled="editing === true"
                        @click="create">
                        新增
                    </ElButton>
                    <ElButton :disabled="editing === true" @click="refresh">刷新</ElButton>
                </header>
                <div v-if="config.showFilter === true" class="split-main__filter">
                    <FilterBar :node="filterView" :config="filterConfig" :data="filterData" :editing="editing"
                        v-bind="crudListeners('filter')" />
                </div>
                <div class="split-main__query">
                    <QueryBar :node="queryView" :config="queryConfig" :data="queryData" :editing="editing"
                        v-bind="crudListeners('query')" />
                </div>
                <div class="split-main__table">
                    <DataTable :node="tableView" :config="tableConfig" :data="tableData" :editing="editing"
                        v-bind="crudListeners('table')" />
                </div>
                <div v-if="formVisible" class="split-main__dialog" role="dialog" aria-label="编辑数据">
                    <div class="split-main__backdrop" />
                    <div class="split-main__panel">
                        <AssetForm :node="formView" :config="formConfig" :data="formData" :editing="editing"
                            v-bind="crudListeners('form')" />
                    </div>
                </div>
            </section>
        </main>
    </section>
</template>

<style scoped>
.split-layout {
    background: var(--scada-widget-bg);
    border: 1px solid var(--scada-widget-border);
    border-radius: 8px;
    box-sizing: border-box;
    color: var(--scada-widget-text);
    display: flex;
    font-family: system-ui, sans-serif;
    gap: 10px;
    height: 100%;
    overflow: hidden;
    padding: 10px;
    width: 100%;
}

.split-layout__left,
.split-layout__main {
    min-height: 0;
}

.split-layout__left {
    flex: none;
}

.split-layout__main {
    flex: 1;
    min-width: 0;
}

.split-main {
    background: var(--scada-widget-bg);
    border: 1px solid var(--scada-widget-border);
    border-radius: 4px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 10px;
    height: 100%;
    overflow: hidden;
    padding: 10px;
    position: relative;
}

.split-main__toolbar {
    align-items: center;
    display: flex;
    gap: 8px;
    min-height: 28px;
}

.split-main__title {
    font-size: 16px;
}

.split-main__spacer {
    flex: 1;
}

.split-main__filter,
.split-main__query {
    flex: none;
}

.split-main__table {
    flex: 1;
    min-height: 0;
}

.split-main__dialog {
    align-items: center;
    bottom: 0;
    display: flex;
    justify-content: center;
    left: 0;
    position: absolute;
    right: 0;
    top: 0;
    z-index: 20;
}

.split-main__backdrop {
    background: rgb(0 0 0 / 45%);
    bottom: 0;
    left: 0;
    position: absolute;
    right: 0;
    top: 0;
}

.split-main__panel {
    max-height: 90%;
    position: relative;
    width: min(460px, 90%);
}
</style>
<style src="../../graphics/scada-theme.css" />
