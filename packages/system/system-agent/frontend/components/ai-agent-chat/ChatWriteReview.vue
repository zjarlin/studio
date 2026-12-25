<template>
  <section class="ai-agent-write-review" :class="{ 'is-completed': completed }">
    <header class="ai-agent-write-review__header">
      <div class="ai-agent-write-review__heading">
        <strong>{{ payload.title }}</strong>
        <p>{{ payload.message }}</p>
      </div>
      <UiTag :type="completed ? 'success' : 'warning'" effect="plain" size="small">
        {{ completed ? '已执行' : '待确认' }}
      </UiTag>
    </header>

    <UiAlert
      v-if="payload.issues.length"
      type="warning"
      :closable="false"
      show-icon
      title="部分字段需要确认"
      class="ai-agent-write-review__issues"
    >
      <ul>
        <li v-for="(issue, index) in payload.issues" :key="index">{{ issue.message }}</li>
      </ul>
    </UiAlert>

    <div v-for="table in draftTables" :key="table.key" class="ai-agent-write-review__table">
      <div class="ai-agent-write-review__table-header">
        <div>
          <strong>{{ table.title }}</strong>
          <span>{{ table.rows.length }} 行</span>
        </div>
        <UiButton
          v-if="table.allowAddRows"
          link
          type="primary"
          :disabled="locked || table.rows.length >= table.maxRows"
          @click="addRow(table)"
        >
          + 新增一行
        </UiButton>
      </div>

      <UiTable :data="table.rows" size="small" border>
        <UiTableColumn
          v-for="column in table.columns"
          :key="column.key"
          :label="column.label || column.key"
          :width="columnWidth(column)"
        >
          <template #default="{ row, $index }">
            <template v-if="!column.editable || locked">
              <span class="ai-agent-write-review__readonly">{{ displayValue(row[column.key]) }}</span>
            </template>
            <UiSwitch
              v-else-if="column.type === 'boolean'"
              :model-value="Boolean(row[column.key])"
              size="small"
              @update:model-value="(value) => (row[column.key] = value)"
            />
            <UiInputNumber
              v-else-if="column.type === 'number'"
              :model-value="row[column.key] as number | undefined"
              :controls="false"
              size="small"
              @update:model-value="(value) => (row[column.key] = value)"
            />
            <UiSelect
              v-else-if="column.type === 'select'"
              :model-value="row[column.key]"
              size="small"
              clearable
              @update:model-value="(value) => (row[column.key] = value)"
            >
              <UiOption
                v-for="option in column.options || []"
                :key="String(option.value)"
                :label="option.label"
                :value="option.value"
              />
            </UiSelect>
            <UiInput
              v-else
              :model-value="String(row[column.key] ?? '')"
              :type="column.type === 'textarea' ? 'textarea' : 'text'"
              :autosize="column.type === 'textarea' ? { minRows: 1, maxRows: 4 } : undefined"
              size="small"
              @update:model-value="(value) => (row[column.key] = value)"
            />
            <span v-if="column.required" class="ai-agent-write-review__required">*</span>
            <span v-if="cellIssue(table.key, $index, column.key)" class="ai-agent-write-review__error">
              {{ cellIssue(table.key, $index, column.key) }}
            </span>
            <UiButton
              v-if="table.allowDeleteRows && !locked"
              class="ai-agent-write-review__delete"
              link
              type="danger"
              :disabled="table.rows.length <= table.minRows"
              @click="deleteRow(table, $index)"
            >
              删除
            </UiButton>
          </template>
        </UiTableColumn>
      </UiTable>
    </div>

    <footer v-if="!completed" class="ai-agent-write-review__actions">
      <UiButton :disabled="locked" @click="resetDraft">重置</UiButton>
      <UiButton type="primary" :loading="executing" :disabled="locked" @click="confirmExecution">
        确认执行
      </UiButton>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { UiTag, UiAlert, UiButton, UiTable, UiTableColumn, UiSwitch, UiInputNumber, UiSelect, UiOption, UiInput } from '@zjarlin/ui-overlay'
import { computed, ref, watch } from 'vue'
import type { WriteColumn, WriteOperationReview, WriteTable } from './types'

const props = defineProps<{
  payload: WriteOperationReview
  executing?: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{
  confirm: [tables: Array<{ key: string; rows: Array<Record<string, unknown>> }>]
}>()

const draftTables = ref<WriteTable[]>(cloneTables(props.payload.tables))

const completed = computed(() => !props.payload.confirmationRequired || props.payload.phase === 'executed')
const locked = computed(() => Boolean(props.executing || props.disabled || completed.value))

watch(
  () => props.payload.reviewId,
  () => {
    draftTables.value = cloneTables(props.payload.tables)
  },
)

function cloneTables(tables: WriteTable[]): WriteTable[] {
  return tables.map((table) => ({
    ...table,
    columns: table.columns.map((column) => ({ ...column, options: [...(column.options || [])] })),
    rows: table.rows.map((row) => ({ ...row })),
  }))
}

function columnWidth(column: WriteColumn): number {
  if (column.type === 'textarea') return 220
  if (column.type === 'boolean') return 100
  return 150
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '-'
  if (typeof value === 'boolean') return value ? '是' : '否'
  return String(value)
}

function cellIssue(tableKey: string, rowIndex: number, field: string): string | undefined {
  return props.payload.issues.find(
    (issue) => issue.tableKey === tableKey && issue.rowIndex === rowIndex && issue.field === field,
  )?.message
}

function addRow(table: WriteTable): void {
  if (table.rows.length >= table.maxRows) return
  const row: Record<string, unknown> = {}
  for (const column of table.columns) {
    row[column.key] = column.editable ? (column.type === 'boolean' ? false : null) : null
  }
  table.rows.push(row)
}

function deleteRow(table: WriteTable, index: number): void {
  if (table.rows.length <= table.minRows) return
  table.rows.splice(index, 1)
}

function resetDraft(): void {
  draftTables.value = cloneTables(props.payload.tables)
}

function confirmExecution(): void {
  emit(
    'confirm',
    draftTables.value.map((table) => ({
      key: table.key,
      rows: table.rows.map((row) => ({ ...row })),
    })),
  )
}
</script>

<style scoped>
.ai-agent-write-review {
  margin-top: 10px;
  border: 1px solid var(--ai-agent-border);
  border-radius: 10px;
  background: var(--ai-agent-surface-raised);
  padding: 12px;
  display: grid;
  gap: 12px;
}
.ai-agent-write-review.is-completed {
  border-color: #b7dfca;
}
.ai-agent-write-review__header,
.ai-agent-write-review__table-header,
.ai-agent-write-review__actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.ai-agent-write-review__heading strong {
  display: block;
  font-size: 14px;
}
.ai-agent-write-review__heading p {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--ai-agent-muted);
}
.ai-agent-write-review__issues {
  margin: 0;
}
.ai-agent-write-review__issues ul {
  margin: 0;
  padding-left: 18px;
}
.ai-agent-write-review__table-header {
  margin-bottom: 6px;
}
.ai-agent-write-review__table-header > div {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.ai-agent-write-review__table-header strong {
  font-size: 13px;
}
.ai-agent-write-review__table-header span {
  font-size: 11px;
  color: var(--ai-agent-muted);
}
.ai-agent-write-review__readonly {
  display: block;
  min-height: 24px;
  line-height: 24px;
  overflow-wrap: anywhere;
}
.ai-agent-write-review__required {
  margin-left: 3px;
  color: #d93025;
}
.ai-agent-write-review__error {
  display: block;
  margin-top: 3px;
  font-size: 11px;
  line-height: 16px;
  color: #d93025;
}
.ai-agent-write-review__delete {
  margin-top: 4px;
}
.ai-agent-write-review__actions {
  justify-content: flex-end;
}
</style>
