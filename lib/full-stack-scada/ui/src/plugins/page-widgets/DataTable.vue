<script setup lang="ts">
import { computed } from 'vue'
import type { NodeDataRequest, SymbolNodeView } from '../../../../../canvas-kernel/ui/src/plugin/types.d.mts'
import {
  effectiveColumns,
  formatColumnValue,
  normalizeRows,
  pageSummary,
  resolveRowActions
} from './page-widgets.mjs'
import PagePanel from './PagePanel.vue'

// 数据表格控件：列与行内动作都来自节点配置（未配置才回落到来源默认列）；
// 只渲染宿主给的 rows，动作上抛给宿主执行。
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
  resolvedColumns.value.map((column) => ({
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
  <PagePanel
    kind="asset-table"
    :title="String(config.title ?? '数据列表')"
    :status="String(data?.status ?? 'idle')"
    :error="data?.error ? String(data.error) : ''"
  >
    <table class="data-table">
      <thead>
        <tr>
          <th v-if="config.rowIndex !== false">#</th>
          <th
            v-for="column in columns"
            :key="column.prop"
            :style="column.width ? { width: column.width + 'px' } : undefined"
          >
            {{ column.label }}
          </th>
          <th v-if="rowActions.length">操作</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="(row, index) in rows"
          :key="String(row.id ?? index)"
          :class="{ selected: selectedKey !== '' && selectedKey === rowKey(row, index) }"
          @click="pickRow(row, index)"
        >
          <td v-if="config.rowIndex !== false">{{ index + 1 }}</td>
          <td v-for="column in columns" :key="column.prop">{{ cellValue(row, column) }}</td>
          <td v-if="rowActions.length">
            <button
              v-for="action in rowActions"
              :key="action.action"
              type="button"
              class="row-action"
              :disabled="editing === true"
              @click.stop="runAction(action, row)"
            >
              {{ action.label ?? action.action }}
            </button>
          </td>
        </tr>
      </tbody>
    </table>
    <p v-if="!rows.length" class="table-empty">暂无数据</p>
    <footer v-if="showPagination" class="table-pager">
      <span>共 {{ summary.total }} 条 · 第 {{ summary.pageNo }}/{{ summary.pages }} 页</span>
      <span class="table-pager__actions">
        <button type="button" :disabled="editing === true || summary.pageNo <= 1" @click="gotoPage(1)">首页</button>
        <button type="button" :disabled="editing === true || summary.pageNo <= 1" @click="gotoPage(summary.pageNo - 1)">上一页</button>
        <button type="button" :disabled="editing === true || summary.pageNo >= summary.pages" @click="gotoPage(summary.pageNo + 1)">下一页</button>
        <button type="button" :disabled="editing === true || summary.pageNo >= summary.pages" @click="gotoPage(summary.pages)">末页</button>
      </span>
    </footer>
  </PagePanel>
</template>

<style scoped>
.data-table {
  border-collapse: collapse;
  font-size: 12px;
  min-width: 100%;
  width: 100%;
}
.data-table th,
.data-table td {
  border: 1px solid var(--scada-widget-border);
  padding: 4px 6px;
  text-align: left;
  white-space: nowrap;
}
.data-table th {
  background: var(--scada-widget-head);
  color: var(--scada-widget-accent);
}
.data-table td {
  color: var(--scada-widget-text);
}
.row-action {
  background: transparent;
  border: 0;
  color: var(--scada-widget-accent);
  cursor: pointer;
  margin-right: 6px;
  padding: 0;
}
.data-table tbody tr.selected {
  background: var(--scada-widget-active);
}
.data-table tbody tr {
  cursor: pointer;
}
.row-action:disabled {
  cursor: default;
  opacity: 0.85;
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
  gap: 8px;
  justify-content: space-between;
  margin-top: 6px;
}
.table-pager__actions {
  display: flex;
  gap: 4px;
}
.table-pager button {
  background: var(--scada-widget-button);
  border: 1px solid var(--scada-widget-button-border);
  border-radius: 4px;
  color: var(--scada-widget-text);
  cursor: pointer;
  padding: 2px 8px;
}
.table-pager button:disabled {
  cursor: default;
  opacity: 0.5;
}
</style>
