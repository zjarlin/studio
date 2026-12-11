<script setup lang="ts">
import { checkPermi, message } from '@zjarlin/ui-ports/host'
import type { NodeDataRequest, SymbolNodeView } from '@zjarlin/canvas-kernel/plugin/types'
import {
    ElButton,
    ElDropdown,
    ElDropdownItem,
    ElDropdownMenu,
    ElPagination,
    ElSwitch,
    ElTable,
    ElTableColumn
} from 'element-plus'
import { computed } from 'vue'
import {
    columnKeyOf,
    effectiveColumns,
    filterActionsByPermission,
    formatColumnValue,
    isColumnSwitchDisabled,
    isColumnSwitchOn,
    nestRowsByParent,
    normalizeRows,
    pageSummary,
    resolveRowActions,
    resolveSortQuery,
    splitRowActions,
    withMetaConfig
} from './page-widgets.mjs'
import PagePanel from './PagePanel.vue'
import type { ColumnMeta, RowAction } from './types.ts'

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
/**
 * 配置的唯一入口：节点手写配置 + 宿主下发的来源登记声明。
 *
 * 登记声明（`runtime-crud/<code>/metadata` 的 `option`）在宿主那边已经拆成列/查询/表单，
 * 但它只是「资产没手抄时才用」的一层，覆盖顺序必须和 `resolvePageSource` 一致 ——
 * 所以先合进 config 再交给纯函数，而不是让控件自己判断谁优先。
 */
const effectiveConfig = computed(() =>
    withMetaConfig(props.config, { sourceDescriptor: props.data?.sourceDescriptor })
)
// 列既是渲染依据也是行归一化依据：宿主下发的运行期元数据优先，未命中回落节点配置。
const resolvedColumns = computed(() => effectiveColumns(source.value, effectiveConfig.value, props.data?.meta))

/**
 * 权限判定入口。
 *
 * 控件不自己读会话：`checkPermi` 是 `@zjarlin/ui-ports/host` 的端口函数，宿主把会话实现绑进来，
 * 换宿主（桌面端、只读大屏）时这里一行不改。设计态（`editing`）不门控 ——
 * 编排页面时要看见全部按钮，否则「配了什么」在画上根本看不出来。
 */

/** 列归一化成渲染层用的形状：功能列与数据列共用一份，类型决定走哪段模板。 */
const tableColumns = computed(() => {
    const list = (resolvedColumns.value as ColumnMeta[]) ?? []
    return list.map((column) => ({
        key: String(columnKeyOf(column) || column.key),
        label: column.label,
        width: column.width,
        type: column.type,
        options: (column.options ?? []) as { value: string; label: string }[],
        emptyText: column.emptyText ?? '—',
        sortable: column.sortable === true,
        switchAction: column.switchAction ?? '',
        switchOn: column.switchOn ?? '1',
        switchOff: column.switchOff ?? '0',
        switchDisabledFrom: column.switchDisabledFrom ?? ''
    }))
})
const selectionColumn = computed(() => tableColumns.value.find((column) => column.type === 'selection'))
const expandColumn = computed(() => tableColumns.value.find((column) => column.type === 'expand'))
// 数据列保持配置顺序：功能列与数据列各占一段，但数据列内部的顺序必须是面板里写的顺序。
const dataColumns = computed(() => tableColumns.value.filter((column) => column.type !== 'selection' && column.type !== 'expand'))

const rowActions = computed(() =>
    splitRowActions(filterActionsByPermission(resolveRowActions(props.config), props.editing === true ? undefined : checkPermi), props.config)
)
const rowKeyOf = computed(() => String(props.config.rowKey ?? 'id'))

// 列由配置决定，行归一化必须跟着同一份列定义走，否则配置出来的列取不到值。
const flatRows = computed(() =>
    normalizeRows(source.value, props.data?.rows ?? [], resolvedColumns.value) as Record<string, unknown>[]
)
/**
 * 树形行：配了 `treeParentKey` 就按自引用列收成父子结构。
 *
 * 不配置时返回原列表（同一个引用），屏幕与既有行为完全一致 —— 「变成树」是显式选择，
 * 不是所有表格的默认形态。
 */
const treeParentKey = computed(() => String(props.config.treeParentKey ?? '').trim())
const rows = computed(() =>
    treeParentKey.value ? nestRowsByParent(flatRows.value, rowKeyOf.value, treeParentKey.value) : flatRows.value
)

// 分页摘要由共享纯函数计算，越界页码按总数夹取，不在控件里各写一套。
const summary = computed(() =>
    pageSummary(props.data?.total ?? 0, props.data?.pageNo ?? 1, props.data?.pageSize ?? 10)
)
const showPagination = computed(() => props.config.pagination !== false)
/**
 * 排序箭头的高亮跟宿主回填的状态走（不是控件自己记）。
 *
 * 翻页/刷新后控件会被重新渲染，自己记的排序会丢；宿主把 `sortProp` / `sortOrder`
 * 一起下发，箭头才和实际请求的参数一致 —— 否则表头显示「按名称升序」，
 * 而数据其实是按 id 排的。
 */
const defaultSort = computed(() => {
    const prop = String(props.data?.sortProp ?? '')
    const order = String(props.data?.sortOrder ?? '')
    if (!prop || (order !== 'ascending' && order !== 'descending')) return undefined
    return { prop, order: order as 'ascending' | 'descending' }
})
// 行选中：行数据是联动源；选中态由宿主回填的 selectedKey 决定，控件不自己记状态。
const selectedKey = computed(() => String(props.data?.selectedKey ?? ''))

function rowKey(row: Record<string, unknown>, index: number) {
    return String(row?.[rowKeyOf.value] ?? row?.id ?? row?.key ?? index)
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

/**
 * 行序号回查：树形行是 `nestRowsByParent` 复制出来的对象，对象身份已经不能当索引用。
 *
 * 所以按主键回查（同一份 `rowKeyOf`），找不到就回 -1 —— 只影响「没配主键」的兜底
 * rowKey，不会改变已有画面的 rowKey 取值。
 */
function indexOfRow(record: Record<string, unknown>) {
    const field = rowKeyOf.value
    const key = String(record?.[field] ?? '')
    if (!key) return -1
    return flatRows.value.findIndex((row) => String(row?.[field] ?? '') === key)
}

/** el-table 的 row-click 签名是 (row, column, event)：行序号要回查一次，保证 rowKey 与旧实现一致。 */
function onRowClick(row: unknown) {
    const record = (row ?? {}) as Record<string, unknown>
    pickRow(record, indexOfRow(record))
}

/** 多选：宿主只需要「选了哪些行」的键，不为每行各发一次 select。 */
function onSelectionChange(selection: unknown[]) {
    if (props.editing === true) return
    const keys = (Array.isArray(selection) ? selection : []).map(
        (row, index) => rowKey((row ?? {}) as Record<string, unknown>, index)
    )
    emit('request', {
        kind: 'select',
        params: { source: source.value, rows: (selection ?? []).map((row) => ({ ...(row as Record<string, unknown>) })), keys }
    })
}

/**
 * 排序：`sort-change` 的 `prop` 是列的 key，`order` 是 `ascending|descending|null`。
 *
 * 走的是后端 `orderBy` / `orderDirection`（`runtime-crud` 与 `iot` 端点都认），
 * 不是前端 sortable —— 前端排序只能排当前这一页，用户会以为「第 1 页的最大值就是最大值」。
 * 取消排序回空对象：后端默认顺序接管，不发空 `orderBy` 换一条 400。
 */
function onSortChange({ prop, order }: { prop?: string | null; order?: string | null }) {
    if (props.editing === true) return
    const params = resolveSortQuery(prop, order, tableColumns.value)
    emit('request', {
        kind: 'query',
        params: {
            source: source.value,
            pageNo: 1,
            pageSize: summary.value.pageSize,
            ...params
        }
    })
}

/**
 * 内联开关：值翻转后把新状态交给宿主，行数据不在这里就地改。
 *
 * 就地改会出现「请求失败但开关已经翻过去」的假状态；宿主拿到 `field` / `value`
 * 后按来源发写请求，成功再刷新列表，失败把错误留在 `data.error` 上。
 */
function toggleSwitch(column: { key: string; switchOn: string; switchOff: string; switchAction: string; switchDisabledFrom: string }, row: unknown) {
    if (props.editing === true) return
    const record = (row ?? {}) as Record<string, unknown>
    // 禁用判据由契约层算：控件不自己解释 `switchDisabledFrom` 的取值表达式。
    if (isColumnSwitchDisabled(column, record)) return
    const next = isColumnSwitchOn(column, record) ? column.switchOff : column.switchOn
    emit('request', {
        kind: 'action',
        params: {
            source: source.value,
            action: column.switchAction,
            payload: { row: { ...record }, field: column.key, value: next }
        }
    })
}

// 选中态沿用既有的 `selected` 类名：宿主/E2E 都按它判断，不因为换了组件库就改名。
function rowClassName({ row, rowIndex }: { row: Record<string, unknown>; rowIndex: number }) {
    if (selectedKey.value === '') return ''
    return selectedKey.value === rowKey(row, rowIndex) ? 'selected' : ''
}

// 单元格按列声明翻译：枚举值显示标签，空值显示占位符，脏值原样展示。
function cellValue(row: Record<string, unknown>, column: { key: string; options: unknown[]; emptyText: string }) {
    return formatColumnValue(row?.[column.key], column.options, column.emptyText)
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

async function runAction(action: RowAction, row: unknown) {
    if (props.editing === true) return
    if (action.action === 'delete' || action.confirm) {
        try {
            if (action.action === 'delete') {
                await message.delConfirm(action.confirm)
            } else if (action.confirm) {
                await message.confirm(action.confirm)
            }
        } catch (error) {
            if (error === 'cancel' || error === 'close') {
                return
            }
            throw error
        }
    }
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
    <PagePanel kind="asset-table" :background="String(config.panelBackground ?? '')" :border="String(config.panelBorder ?? '')"
        :title="String(config.title ?? '数据列表')" :status="String(data?.status ?? 'idle')"
        :error="data?.error ? String(data.error) : ''">
        <!-- 树形行必须给 row-key，否则 Element Plus 不会按 id 分组，展开与选中都会串行。 -->
        <ElTable :data="rows" class="data-table" highlight-current-row :row-class-name="rowClassName"
            :row-key="rowKeyOf" :tree-props="{ children: 'children' }" :default-sort="defaultSort"
            @row-click="onRowClick" @selection-change="onSelectionChange" @sort-change="onSortChange">
            <ElTableColumn v-if="selectionColumn" type="selection" :width="selectionColumn.width || 48" />
            <ElTableColumn v-if="expandColumn" type="expand" :width="expandColumn.width || 48">
                <template #default="{ row }">
                    <dl class="table-expand">
                        <template v-for="column in dataColumns" :key="column.key">
                            <dt>{{ column.label }}</dt>
                            <dd>{{ cellValue(row, column) }}</dd>
                        </template>
                    </dl>
                </template>
            </ElTableColumn>
            <ElTableColumn v-if="config.rowIndex !== false" type="index" label="#" width="56" align="center" />
            <ElTableColumn v-for="column in dataColumns" :key="column.key" :prop="column.key" :label="column.label"
                :width="column.width || undefined" :min-width="column.width ? undefined : 120"
                :sortable="column.sortable ? 'custom' : false" show-overflow-tooltip>
                <template #default="{ row }">
                    <!-- 内联开关列：配置了 switchAction 才渲染开关，否则按普通文本列显示。 -->
                    <ElSwitch v-if="column.switchAction" :model-value="isColumnSwitchOn(column, row)"
                        :disabled="editing === true || isColumnSwitchDisabled(column, row)" size="small"
                        @update:model-value="toggleSwitch(column, row)" />
                    <template v-else>{{ cellValue(row, column) }}</template>
                </template>
            </ElTableColumn>
            <ElTableColumn v-if="rowActions.inline.length || rowActions.more.length" label="操作" width="150"
                fixed="right">
                <template #default="{ row }">
                    <ElButton v-for="action in rowActions.inline" :key="action.action" link
                        :type="action.action === 'delete' ? 'danger' : 'primary'"
                        :disabled="editing === true" @click.stop="runAction(action, row)">
                        {{ action.label ?? action.action }}
                    </ElButton>
                    <!-- 折叠动作走下拉：一行里挤太多链接按钮会把操作列挤成两行。 -->
                    <ElDropdown v-if="rowActions.more.length" trigger="click" @command="(action) => runAction(action, row)">
                        <ElButton link type="primary" :disabled="editing === true" @click.stop>更多</ElButton>
                        <template #dropdown>
                            <ElDropdownMenu>
                                <ElDropdownItem v-for="action in rowActions.more" :key="action.action" :command="action">
                                    {{ action.label ?? action.action }}
                                </ElDropdownItem>
                            </ElDropdownMenu>
                        </template>
                    </ElDropdown>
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

.table-expand {
    display: grid;
    gap: 2px 12px;
    grid-template-columns: auto 1fr;
    margin: 4px 0 6px;
    padding: 0 12px;
}

.table-expand dt {
    color: var(--scada-widget-muted);
    font-weight: 400;
}

.table-expand dd {
    margin: 0;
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
