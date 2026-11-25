<script setup lang="ts">
import type { NodeDataRequest, SymbolNodeView } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'
import { ElButton, ElPagination, ElTable, ElTableColumn } from 'element-plus'
import { computed } from 'vue'
import {
    effectiveColumns,
    formatColumnValue,
    normalizeRows,
    pageSummary,
    resolveRowActions
} from './page-widgets.mjs'
import PagePanel from './PagePanel.vue'
import type { ColumnMeta } from './types.ts'

// 数据表格控件：列与行内动作都来自节点配置（未配置才回落到来源默认列）；
// 只渲染宿主给的 rows，动作上抛给宿主执行。
// 组件统一用 Element Plus，与生成页同一套表格/分页外观；数据与事件契约不变。
const props = defineProps<{
    node: SymbolNodeView
    config: Record<string, unknown>
    data?: Record<string, unknown>
    editing?: boolean
}>()
const emit = defineEmits<{ request: [request: Omit<NodeDataRequest, 'nodeId'>] }>()


const source = computed(() => String(props.config.source ?? 'product'))
// 列既是渲染依据也是行归一化依据：宿主下发的运行期元数据优先，未命中回落节点配置。
const resolvedColumns = computed(() => effectiveColumns(source.value, props.config, props.data?.meta))
const columns = computed(() =>
    (resolvedColumns.value as ColumnMeta[]).map((column) => ({
        prop: column.key,
        label: column.label,
        width: column.width,
        options: column.options ?? [],
        emptyText: column.emptyText ?? '—'
    }))
)
const rowActions = computed(() => resolveRowActions(props.config))
// 列由配置决定，行归一化必须跟着同一份列定义走，否则配置出来的列取不到值。
const rows = computed(() => normalizeRows(source.value, props.data?.rows ?? [], resolvedColumns.value))
// 分页摘要由共享纯函数计算，越界页码按总数夹取，不在控件里各写一套。
const summary = computed(() =>
    pageSummary(props.data?.total ?? 0, props.data?.pageNo ?? 1, props.data?.pageSize ?? 10)
)
const showPagination = computed(() => props.config.pagination !== false)
// 行选中：行数据是联动源；选中态由宿主回填的 selectedKey 决定，控件不自己记状态。
const selectedKey = computed(() => String(props.data?.selectedKey ?? ''))

function rowKey(row: Record<string, unknown>, index: number) {
    return String(row?.id ?? row?.key ?? index)
}

/** 行点击只上抛选中意图；没配任何绑定时宿主不会做任何事。 */
function pickRow(row: Record<string, unknown>, index: number) {
    if (props.editing === true) {
        return
    }
    emit('request', {
        kind: 'select',
        params: { source: source.value, row: { ...row }, rowKey: rowKey(row, index) }
    })
}

/** el-table 的 row-click 签名是 (row, column, event)：行序号要回查一次，保证 rowKey 与旧实现一致。 */
function onRowClick(row: unknown) {
    const record = (row ?? {}) as Record<string, unknown>
    // normalizeRows 给每行挂了内部索引字段，这里只按对象身份找位置，不需要那份内部类型。
    const list = rows.value as unknown as Record<string, unknown>[]
    pickRow(record, list.indexOf(record))
}

// 选中态沿用既有的 `selected` 类名：宿主/E2E 都按它判断，不因为换了组件库就改名。
function rowClassName({ row, rowIndex }: { row: Record<string, unknown>; rowIndex: number }) {
    if (selectedKey.value === '') return ''
    return selectedKey.value === rowKey(row, rowIndex) ? 'selected' : ''
}

// 单元格按列声明翻译：枚举值显示标签，空值显示占位符，脏值原样展示。
function cellValue(row: Record<string, unknown>, column: { prop: string; options: unknown[]; emptyText: string }) {
    return formatColumnValue(row?.[column.prop], column.options, column.emptyText)
}

function gotoPage(pageNo: number) {
    if (props.editing === true) return
    const target = Math.min(Math.max(1, pageNo), summary.value.pages)
    if (target === summary.value.pageNo) return
    emit('request', {
        kind: 'query',
        params: {
            source: source.value,
            pageNo: target,
            pageSize: summary.value.pageSize
        }
    })
}

/** 改每页条数回到第 1 页，避免停在越界页码上显示空表。 */
function changePageSize(pageSize: number) {
    if (props.editing === true) return
    if (pageSize === summary.value.pageSize) return
    emit('request', {
        kind: 'query',
        params: { source: source.value, pageNo: 1, pageSize }
    })
}

function runAction(action: { action: string; label?: string }, row: unknown) {
    if (props.editing === true) return
    emit('request', {
        kind: 'action',
        params: {
            source: source.value,
            action: action.action,
            payload: { row }
        }
    })
}
</script>

<template>
    <PagePanel kind="asset-table" :title="String(config.title ?? '数据列表')" :status="String(data?.status ?? 'idle')"
        :error="data?.error ? String(data.error) : ''">
        <ElTable :data="rows" class="data-table" highlight-current-row :row-class-name="rowClassName"
            @row-click="onRowClick">
            <ElTableColumn v-if="config.rowIndex !== false" type="index" label="#" width="56" align="center" />
            <ElTableColumn v-for="column in columns" :key="column.prop" :prop="column.prop" :label="column.label"
                :width="column.width || undefined" :min-width="column.width ? undefined : 120" show-overflow-tooltip>
                <template #default="{ row }">{{ cellValue(row, column) }}</template>
            </ElTableColumn>
            <ElTableColumn v-if="rowActions.length" label="操作" width="150" fixed="right">
                <template #default="{ row }">
                    <ElButton v-for="action in rowActions" :key="action.action" link type="primary"
                        :disabled="editing === true" @click.stop="runAction(action, row)">
                        {{ action.label ?? action.action }}
                    </ElButton>
                </template>
            </ElTableColumn>
            <template #empty>
                <p class="table-empty">暂无数据</p>
            </template>
        </ElTable>
        <footer v-if="showPagination" class="table-pager" :data-total="summary.total" :data-page-no="summary.pageNo"
            :data-pages="summary.pages">
            <ElPagination background layout="total, sizes, prev, pager, next, jumper" :total="summary.total"
                :current-page="summary.pageNo" :page-size="summary.pageSize" :page-sizes="[10, 20, 30, 50, 100]"
                :disabled="editing === true" @current-change="gotoPage" @size-change="changePageSize" />
        </footer>
    </PagePanel>
</template>

<style scoped>
.data-table {
    width: 100%;
}

.table-empty {
    color: var(--scada-widget-muted);
    margin: 8px 0 0;
    text-align: center;
}

.table-pager {
    align-items: center;
    color: var(--scada-widget-muted);
    display: flex;
    justify-content: flex-end;
    margin-top: 6px;
}

/* 选中行跟随组态皮肤：Element Plus 只给了 current-row 的默认色，深色皮肤下要可读。 */
.data-table :deep(.el-table__row.selected > td) {
    background: var(--scada-widget-active);
}

.data-table :deep(.el-table__row) {
    cursor: pointer;
}
</style>
