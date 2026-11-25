<script setup lang="ts">
import type { NodeDataRequest, SymbolNodeView } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'
import { ElButton } from 'element-plus'
import { computed } from 'vue'
import AssetForm from './AssetForm.vue'
import DataTable from './DataTable.vue'
import FilterBar from './FilterBar.vue'
import QueryBar from './QueryBar.vue'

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

const source = computed(() => String(props.config.source ?? 'device'))
// 与「左树右表」同一套分发：布局只把宿主注入的各区域数据交给子控件。
const data = computed(() => (props.data ?? {}) as Record<string, unknown>)
const nodeId = computed(() => String(props.node?.id ?? ''))
const dataOf = (child: string) => (data.value[child] as Record<string, unknown>) ?? {}
const filterData = computed(() => dataOf(nodeId.value + '::filter'))
const tableData = computed(() => dataOf(nodeId.value + '::table'))
const queryData = computed(() => dataOf(nodeId.value + '::query'))
const formData = computed(() => dataOf(nodeId.value + '::form'))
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

function forward(part: string) {
    return (request: Omit<NodeDataRequest, 'nodeId'>) => {
        emit('request', {
            kind: request.kind,
            params: { ...request.params, source: source.value, part }
        })
    }
}

function create() {
    if (props.editing === true) return
    emit('request', {
        kind: 'action',
        params: { source: source.value, part: 'form', action: 'create' }
    })
}

function refresh() {
    if (props.editing === true) return
    emit('request', { kind: 'refresh', params: { source: source.value, part: 'table' } })
}
</script>

<template>
    <section class="crud-layout" data-page-widget="crud-layout" :data-page-status="status">
        <header class="crud-toolbar">
            <strong class="crud-title">{{ title }}</strong>
            <span class="crud-spacer" />
            <ElButton v-if="config.showCreate !== false" type="primary" :disabled="editing === true" @click="create">
                新增
            </ElButton>
            <ElButton :disabled="editing === true" @click="refresh">刷新</ElButton>
        </header>
        <div v-if="config.showFilter === true" class="crud-filter">
            <FilterBar :node="node" :config="filterConfig" :data="filterData" :editing="editing"
                @request="forward('filter')" />
        </div>
        <div class="crud-query">
            <QueryBar :node="node" :config="queryConfig" :data="queryData" :editing="editing"
                @request="forward('query')" />
        </div>
        <div class="crud-table">
            <DataTable :node="node" :config="tableConfig" :data="tableData" :editing="editing"
                @request="forward('table')" />
        </div>
        <div v-if="formVisible" class="crud-dialog" role="dialog" :aria-label="String(config.formTitle ?? '编辑数据')">
            <div class="crud-dialog__backdrop" />
            <div class="crud-dialog__panel">
                <AssetForm :node="node" :config="formConfig" :data="formData" :editing="editing"
                    @request="forward('form')" />
            </div>
        </div>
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

.crud-filter,
.crud-query {
    flex: none;
}

.crud-table {
    flex: 1;
    min-height: 0;
}

.crud-dialog {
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

.crud-dialog__backdrop {
    background: rgb(0 0 0 / 45%);
    bottom: 0;
    left: 0;
    position: absolute;
    right: 0;
    top: 0;
}

.crud-dialog__panel {
    max-height: 90%;
    position: relative;
    width: min(460px, 90%);
}
</style>
<style src="../../graphics/scada-theme.css" />
