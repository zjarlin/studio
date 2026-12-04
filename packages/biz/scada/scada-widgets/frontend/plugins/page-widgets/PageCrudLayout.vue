<script setup lang="ts">
import type { NodeDataRequest, SymbolNodeView } from '@zjarlin/canvas-kernel/plugin/types'
import { ElButton } from 'element-plus'
import { computed } from 'vue'
import AssetForm from './AssetForm.vue'
import DataTable from './DataTable.vue'
import FilterBar from './FilterBar.vue'
import QueryBar from './QueryBar.vue'
import { usesCrudLayoutRegions } from './page-widgets.mjs'

// 「查询 + 分页表格」布局：常见增删改查页面的上半查询、下半表格。
// 布局本身不取数，只组合已有的查询栏/表格/表单控件，并把每个请求标注所属区域。
// 这样布局与控件共用同一套渲染与配置，不产生第二份表格或查询实现。
const props = defineProps<{
    node: SymbolNodeView
    config: Record<string, unknown>
    data?: Record<string, unknown>
    editing?: boolean
}>()
const emit = defineEmits<{ request: [request: Omit<NodeDataRequest, 'nodeId'>] }>()
const linked = computed(() => usesCrudLayoutRegions(props.config))

const source = computed(() => String(props.config.source ?? 'device'))
// 与「左树右表」同一份宿主契约：宿主把「本布局的子控件数据」按区域放在
// `data.children[part]`（`ProjectDrawing` 的 `canvasPageData` 现造）。
//
// 早先这里读的是 `props.data[nodeId + '::table']` —— 那是宿主在**布局节点自身**上
// 铺平子控件状态的旧形状，早已被 `children` 取代。读不到的直接后果不是报错，而是
// 表格永远空：列没了、行没了、分页显示「共 0 条」，整张页面看起来像「查不到数据」。
// 实测症状：十张画布页打开后表格全空、也没有任何 console 错误。
const nodeId = computed(() => String(props.node?.id ?? ''))
const childData = computed(() => (props.data?.children as Record<string, unknown>) ?? {})
const regionOf = (part: string) => {
    const value = childData.value?.[part]
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}
const filterData = computed(() => regionOf('filter'))
const tableData = computed(() => regionOf('table'))
const queryData = computed(() => regionOf('query'))
const formData = computed(() => regionOf('form'))
const form = computed(() => (formData.value.form as Record<string, unknown>) ?? {})
const formVisible = computed(() => form.value.visible === true)
const status = computed(() => String(tableData.value.status ?? 'idle'))
const title = computed(() => String(props.config.title ?? ''))

// 子控件的标题交给布局统一显示，避免面板里出现两层标题。
const filterConfig = computed(() => ({
    ...props.config,
    source: source.value,
    // 筛选栏按「筛哪个来源的分类」独立配置：默认跟列表同源。
    categorySource: String(props.config.filterCategorySource ?? source.value),
    keywordPlaceholder: String(props.config.filterKeywordPlaceholder ?? ''),
    showKeyword: props.config.showFilterKeyword !== false,
    showCategory: props.config.showFilterCategory !== false,
    showManage: props.config.showFilterManage !== false,
    manageAction: String(props.config.filterManageAction ?? 'category-manage'),
    debounce: props.config.filterDebounce ?? 300,
    title: ''
}))
const queryConfig = computed(() => ({ ...props.config, source: source.value, title: '' }))
const tableConfig = computed(() => ({
    ...props.config,
    source: source.value,
    title: '',
    columns: props.config.columns ?? [],
    actions: props.config.actions ?? [],
    pagination: props.config.pagination !== false,
    rowIndex: props.config.rowIndex !== false
}))
const formConfig = computed(() => ({ ...props.config, source: source.value }))

// 请求必须带 `child`：宿主的 `layoutChildRequest()` 靠 `part` + `child` 把请求改写成
// 子控件 ID（`page_0::table`），只带 `part` 的请求会被判成「不是布局内部请求」而
// 走布局节点自己那条路 —— 布局节点不在取数节点表里，请求原地丢弃，表现为
// 「点查询/翻页没反应、也不报错」。
//
// ## 模板里不能写 `@request="forward('form')"`
//
// 那是**第二份**静默丢弃，而且比漏 `child` 更隐蔽：Vue 把 `@request="forward('form')"`
// 编译成 `$event => forward('form')` —— 每次事件都调一次工厂、再把**返回的 handler
// 丢掉**，于是请求连 `emit` 都没走到。症状与漏 `child` 一模一样（查询/翻页/取消
// 全都没反应、零报错），区别只在于「谁把请求吞了」。2026-12-03 实测：画布页
// 「角色管理（画布）」点新增能弹表单、点取消关不掉，就是这一条。
//
// 静态绑定（`const forwardForm = forward('form')` + `@request="forwardForm"`，
// 或 `v-bind="listeners('form')"`，`PageSplitLayout` 用的是后者）把**handler 本身**
// 交给子控件，才不会被当成「带参数的模板表达式」重新求值。
function forward(part: 'filter' | 'query' | 'table' | 'form') {
    return (request: Omit<NodeDataRequest, 'nodeId'>) => {
        emit('request', {
            kind: request.kind,
            params: {
                ...request.params,
                source: source.value,
                part,
                child: nodeId.value + '::' + part
            }
        })
    }
}

function create() {
    if (props.editing === true) return
    emit('request', {
        kind: 'action',
        params: {
            source: source.value,
            part: 'form',
            child: nodeId.value + '::form',
            action: 'create'
        }
    })
}

function refresh() {
    if (props.editing === true) return
    emit('request', {
        kind: 'refresh',
        params: { source: source.value, part: 'table', child: nodeId.value + '::table' }
    })
}

// 四个区域的 handler 在 setup 里固定下来：模板里只接 handler 本身，不接调用表达式。
const forwardFilter = forward('filter')
const forwardQuery = forward('query')
const forwardTable = forward('table')
const forwardForm = forward('form')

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
    <section class="crud-layout" data-page-widget="crud-layout" :data-page-status="status"
        :class="{ 'crud-layout--preview': linked && editing }" :style="panelStyle">
        <section v-if="!linked || $slots.search || editing" class="crud-search" data-page-region="search" aria-label="搜索区">
            <template v-if="linked">
                <strong v-if="editing">搜索区</strong>
                <slot name="search" />
            </template>
            <template v-else>
                <FilterBar v-if="config.showFilter === true" :node="node" :config="filterConfig" :data="filterData"
                    :editing="editing" @request="forwardFilter" />
                <QueryBar class="crud-query" :node="node" :config="queryConfig" :data="queryData"
                    :editing="editing" @request="forwardQuery" />
            </template>
        </section>
        <section class="crud-content" data-page-region="content" aria-label="内容区">
            <header v-if="!linked || $slots.toolbar || editing" class="crud-toolbar">
                <template v-if="linked">
                    <strong v-if="editing">内容区</strong>
                    <span class="crud-spacer" />
                    <slot name="toolbar" />
                </template>
                <template v-else>
                    <strong class="crud-title">{{ title }}</strong>
                    <span class="crud-spacer" />
                    <ElButton v-if="config.showCreate !== false" type="primary" :disabled="editing === true" @click="create">
                        新增
                    </ElButton>
                    <ElButton :disabled="editing === true" @click="refresh">刷新</ElButton>
                </template>
            </header>
            <slot v-if="linked" name="content" />
            <div v-else class="crud-table">
                <DataTable :node="node" :config="tableConfig" :data="tableData" :editing="editing"
                    @request="forwardTable" />
            </div>
        </section>
        <AssetForm v-if="!linked && formVisible" :node="node" :config="formConfig" :data="formData" :editing="editing"
            @request="forwardForm" />
    </section>
</template>

<style scoped>
.crud-layout {
    background: var(--scada-widget-bg);
    border: 1px solid var(--scada-widget-border);
    border-radius: 4px;
    box-sizing: border-box;
    color: var(--scada-widget-text);
    display: flex;
    flex-direction: column;
    gap: 10px;
    height: 100%;
    overflow: hidden;
    padding: 10px;
    position: relative;
    width: 100%;
}

.crud-toolbar {
    align-items: center;
    display: flex;
    gap: 8px;
    min-height: 28px;
}

.crud-title {
    font-size: 16px;
}

.crud-spacer {
    flex: 1;
}

.crud-search {
    flex: none;
}

.crud-search > .crud-query {
    height: auto;
}

.crud-content {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
}

.crud-table {
    flex: 1;
    min-height: 0;
}

.crud-layout--preview > section {
    border: 1px dashed var(--scada-widget-border);
    border-radius: 4px;
    padding: 6px 10px;
}

.crud-layout--preview > .crud-search {
    height: 176px;
}
</style>
<style src="../../graphics/scada-theme.css" />
