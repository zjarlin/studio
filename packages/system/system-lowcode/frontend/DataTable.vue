<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Delete, EditPen, Plus, Refresh, Search } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { normalizeActions, type LowCodeActionDefinition } from '../shared/actions.ts'
import { loadAllResourcePages } from './page-loader.ts'
import { registerLowCodePageAgent } from './page-agent-service.ts'
import {
  recordAgentContext, recordAgentPrompt, recordAgentTools, type RecordAgentRuntime,
} from './record-agent.ts'

type ColumnDef = {
  prop: string
  label?: string
  type?: string
  width?: number | string
  display?: boolean
  hide?: boolean
  search?: boolean
  searchOperator?: string
  dicData?: readonly { label: string; value: unknown }[]
  rules?: readonly { required?: boolean }[]
  storage?: { type?: string; column?: string; create?: boolean; update?: boolean; generate?: boolean; nullable?: boolean }
}
type Split = { resource?: string; labelProp?: string; valueProp?: string; filterProp?: string; title?: string }
type Definition = { id?: string; table?: string; option?: { column?: ColumnDef[]; split?: Split }; permissions?: Record<string, unknown>; actions?: unknown }
type FixedQuery = Record<string, string>
type Resource = { code: string; name: string; definition: Definition }
type Row = Record<string, unknown>
type Auth = { isAdmin?: { value?: boolean }; principal?: { value?: { role?: string; actions?: readonly string[] } } }

const props = defineProps<{
  resource: Resource
  auth?: Auth
  fixedQuery?: FixedQuery
  readOnly?: boolean
  hostRowAction?: (action: unknown, row?: Record<string, unknown>) => Promise<boolean>
}>()

const isAdmin = computed(() => props.auth?.isAdmin?.value === true || props.auth?.principal?.value?.role === 'admin')
const definition = computed<Definition>(() => props.resource.definition ?? {})
const principalActions = computed(() => props.auth?.principal?.value?.actions ?? [])
function hasPermission(code: unknown) {
  if (code === '') return false
  if (isAdmin.value) return true
  return typeof code === 'string' && principalActions.value.includes(code)
}
const canWrite = computed(() => !props.readOnly && hasPermission(definition.value.permissions?.create))
const canUpdate = computed(() => !props.readOnly && hasPermission(definition.value.permissions?.update))
const canDelete = computed(() => !props.readOnly && hasPermission(definition.value.permissions?.delete))
const pageActions = computed(() => normalizeActions(definition.value.actions).filter(action => action.hidden !== true))
const toolbarActions = computed(() => pageActions.value.filter(action => action.scope === 'toolbar' && hasPermission(action.permission)))
const rowActions = computed(() => pageActions.value.filter(action => action.scope === 'row' && hasPermission(action.permission)))
const showOperations = computed(() => canUpdate.value || canDelete.value || rowActions.value.length > 0)
const actionBusy = ref('')
const split = computed(() => definition.value.option?.split)
const columns = computed(() => (definition.value.option?.column ?? []).map(column => ({
  ...column,
  column: column.storage?.column ?? column.prop,
})))
const idProp = computed(() => definition.value.id ?? 'id')
const idColumn = computed(() => columns.value.find(column => column.prop === idProp.value)?.column ?? idProp.value)
const displayColumns = computed(() => columns.value.filter(column => column.display !== false && column.hide !== true))
const searchColumns = computed(() => columns.value.filter(column => column.search))
const createColumns = computed(() => columns.value.filter(column => column.prop !== idProp.value && column.storage?.create !== false && !column.storage?.generate))
const editColumns = computed(() => columns.value.filter(column => column.prop !== idProp.value && column.storage?.update !== false && !column.storage?.generate))

const rows = ref<Row[]>([])
const total = ref(0)
const pageNo = ref(1)
const pageSize = ref(20)
const query = ref<Record<string, string>>({})
function applyFixedQuery() {
  const next: Record<string, string> = {}
  for (const [key, value] of Object.entries(props.fixedQuery ?? {})) {
    if (value !== undefined && value !== null && value !== '') { next[key] = String(value) }
  }
  return next
}
const loading = ref(false)
const error = ref('')
const editorOpen = ref(false)
const saving = ref(false)
const draft = ref<Row>({})
const editing = ref(false)
const splitItems = ref<{ label: string; value: string }[]>([])
const splitActive = ref('')
const splitQuery = ref('')

async function loadSplit() {
  const config = split.value
  if (!config?.resource) { splitItems.value = []; return }
  try {
    const rows = await loadAllResourcePages<Row>((pageNo, pageSize) =>
      call<{ list: Row[]; total: number }>(`resources/${config.resource}/data?pageNo=${pageNo}&pageSize=${pageSize}`))
    splitItems.value = rows.map(row => ({
      label: String(row[config.labelProp ?? 'name'] ?? ''),
      value: String(row[config.valueProp ?? 'id'] ?? ''),
    })).filter(item => item.value !== '')
  } catch { splitItems.value = [] }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/plugins/lowcode/${path}`, init)
  const body = await response.json().catch(() => null)
  if (!response.ok) { throw Error(body?.msg ?? body?.message ?? `请求失败（${response.status}）`) }
  return body as T
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const params = new URLSearchParams({ pageNo: String(pageNo.value), pageSize: String(pageSize.value) })
    for (const [key, value] of Object.entries(query.value)) { if (value) { params.set(key, value) } }
    const result = await call<{ total: number; list: Row[] }>(`resources/${props.resource.code}/data?${params}`)
    rows.value = result.list
    total.value = result.total
  } catch (cause) {
    error.value = `数据加载失败：${cause instanceof Error ? cause.message : String(cause)}`
    rows.value = []
    total.value = 0
  } finally { loading.value = false }
}

function reset() {
  pageNo.value = 1
  query.value = applyFixedQuery()
  void load()
}

function labelOf(column: ColumnDef, value: unknown) {
  if (value === null || value === undefined || value === '') { return '—' }
  if (column.dicData) {
    const hit = column.dicData.find(item => String(item.value) === String(value))
    if (hit) { return hit.label }
  }
  if (column.type === 'datetime' || column.storage?.type === 'datetime') {
    const time = Date.parse(String(value))
    if (Number.isFinite(time)) { return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'medium', hour12: false }).format(time) }
  }
  return String(value)
}

function openCreate() {
  editing.value = false
  draft.value = Object.fromEntries(createColumns.value.map(column => [column.prop, column.storage?.type === 'long' || column.type === 'number' ? 0 : '']))
  if (split.value?.filterProp && splitActive.value) { draft.value[split.value.filterProp] = splitActive.value }
  Object.assign(draft.value, applyFixedQuery())
  editorOpen.value = true
}

function applySplit(value: string) {
  splitActive.value = value
  pageNo.value = 1
  query.value = applyFixedQuery()
  if (split.value?.filterProp && value) { query.value[split.value.filterProp] = value }
  void load()
}

function openEdit(row: Row) {
  editing.value = true
  draft.value = { ...row }
  editorOpen.value = true
}

async function save() {
  if (saving.value) { return }
  const fields = editing.value ? editColumns.value : createColumns.value
  for (const column of fields) {
    if (!column.rules?.some(rule => rule.required)) { continue }
    const value = draft.value[column.prop]
    if (value === undefined || value === null || value === '') {
      ElMessage.error(`${column.label ?? column.prop}不能为空`)
      return
    }
  }
  saving.value = true
  try {
    const body: Row = { ...draft.value, ...applyFixedQuery() }
    if (editing.value) { body[idProp.value] = draft.value[idProp.value] }
    await call(`resources/${props.resource.code}/data`, {
      method: editing.value ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    ElMessage.success(editing.value ? '记录已更新' : '记录已新增')
    editorOpen.value = false
    await load()
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : String(cause))
  } finally { saving.value = false }
}

async function runCustomAction(action: LowCodeActionDefinition, row?: Row) {
  if (actionBusy.value) { return }
  if (row && props.hostRowAction && await props.hostRowAction(action, row)) { return }
  if (action.confirm) {
    const confirmed = await ElMessageBox.confirm(action.confirm, action.name, {
      type: 'warning', confirmButtonText: '确定', cancelButtonText: '取消',
    }).then(() => true, () => false)
    if (!confirmed) { return }
  }
  actionBusy.value = action.id
  try {
    const body = action.scope === 'row' ? { row, query: query.value } : { query: query.value }
    const result = await call<{ message?: string; refresh?: boolean }>(
      `resources/${props.resource.code}/actions/${encodeURIComponent(action.id)}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    )
    ElMessage.success(result.message || `${action.name}已完成`)
    if (result.refresh !== false) { await load() }
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : String(cause))
  } finally {
    actionBusy.value = ''
  }
}

async function remove(row: Row) {
  const confirmed = await ElMessageBox.confirm(`确定删除「${labelOf({ prop: idProp.value } as ColumnDef, row[idProp.value])}」？`, '删除记录', {
    type: 'warning', confirmButtonText: '确定', cancelButtonText: '取消',
  }).then(() => true, () => false)
  if (!confirmed) { return }
  try {
    await call(`resources/${props.resource.code}/data?id=${encodeURIComponent(String(row[idProp.value]))}`, { method: 'DELETE' })
    ElMessage.success('记录已删除')
    await load()
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : String(cause))
  }
}

function confirmAgentAction(message: string, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted === true) return Promise.reject(new DOMException('Request cancelled', 'AbortError'))
  return new Promise<boolean>((resolve, reject) => {
    let settled = false
    const settle = (value: boolean) => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', onAbort)
      resolve(value)
    }
    const onAbort = () => {
      ElMessageBox.close()
      if (settled) return
      settled = true
      reject(new DOMException('Request cancelled', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    ElMessageBox.confirm(message, '页面助手', {
      type: 'warning', confirmButtonText: '确定', cancelButtonText: '取消',
    }).then(() => settle(true), () => settle(false))
  })
}

/**
 * 页面助手工具的执行环境：与页面共用权限判断、固定筛选、左树范围与同一批接口。
 * 工具只操作当前资源，不把记录塞进上下文；记录由 list_records 按需查询。
 */
const recordAgentRuntime: RecordAgentRuntime = {
  code: () => props.resource.code,
  title: () => props.resource.name || props.resource.code,
  idProp: () => idProp.value,
  columns: () => columns.value,
  fixedQuery: () => applyFixedQuery(),
  splitFilter: () => (split.value?.filterProp && splitActive.value ? { [split.value.filterProp]: splitActive.value } : {}),
  canCreate: () => canWrite.value,
  canUpdate: () => canUpdate.value,
  canDelete: () => canDelete.value,
  currentRows: () => rows.value,
  view: () => ({
    query: { ...query.value }, pageNo: pageNo.value, pageSize: pageSize.value, total: total.value,
    ...(splitActive.value ? { split: splitActive.value } : {}),
  }),
  list: async (search, targetPageNo, targetPageSize) => {
    const params = new URLSearchParams({ pageNo: String(targetPageNo), pageSize: String(targetPageSize) })
    for (const [key, value] of Object.entries(search)) {
      if (value !== undefined && value !== null && value !== '') params.set(key, value)
    }
    return await call<{ total: number; list: Row[] }>(
      `resources/${encodeURIComponent(props.resource.code)}/data?${params}`)
  },
  get: async id => await call<Row>(
    `resources/${encodeURIComponent(props.resource.code)}/data?id=${encodeURIComponent(String(id))}`),
  create: async data => await call(
    `resources/${encodeURIComponent(props.resource.code)}/data`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
  update: async data => await call(
    `resources/${encodeURIComponent(props.resource.code)}/data`,
    { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
  remove: async id => await call(
    `resources/${encodeURIComponent(props.resource.code)}/data?id=${encodeURIComponent(String(id))}`,
    { method: 'DELETE' }),
  reload: async () => { await load() },
  confirm: confirmAgentAction,
}

let disposePageAgent: (() => void) | undefined
function mountPageAgent() {
  if (disposePageAgent) return
  disposePageAgent = registerLowCodePageAgent({
    id: () => `lowcode:${props.resource.code}`,
    prompt: () => recordAgentPrompt,
    getContext: () => recordAgentContext(recordAgentRuntime),
    tools: () => recordAgentTools(recordAgentRuntime),
  })
}
onMounted(mountPageAgent)
onBeforeUnmount(() => {
  disposePageAgent?.()
  disposePageAgent = undefined
})

watch(() => props.resource.code, () => {
  pageNo.value = 1
  query.value = applyFixedQuery()
  splitActive.value = ''
  splitQuery.value = ''
  void loadSplit()
  void load()
}, { immediate: true })
watch(() => props.fixedQuery, () => {
  pageNo.value = 1
  query.value = applyFixedQuery()
  void load()
}, { deep: true })
</script>

<template>
  <div class="data-view" :class="{split:split}">
    <aside v-if="split" class="split-panel">
      <div class="split-title">{{ split.title ?? '分类' }}</div>
      <input v-model="splitQuery" class="data-search split-search" :aria-label="`搜索${split.title ?? '分类'}`" :placeholder="`搜索${split.title ?? '分类'}`">
      <button type="button" class="split-item" :class="{active:!splitActive}" @click="applySplit('')">全部</button>
      <button v-for="item in splitItems.filter(item => item.label.toLowerCase().includes(splitQuery.trim().toLowerCase()))" :key="item.value"
        type="button" class="split-item" :class="{active:splitActive===item.value}" @click="applySplit(item.value)">{{ item.label }}</button>
      <div v-if="!splitItems.length" class="split-empty">暂无分类</div>
    </aside>
    <div class="data-main">
    <div class="data-toolbar">
      <template v-for="column in searchColumns" :key="column.prop">
        <input v-model="query[column.prop]" class="data-search" :aria-label="`搜索${column.label ?? column.prop}`" :placeholder="column.label ?? column.prop" @keyup.enter="pageNo = 1; load()">
      </template>
      <ElButton :icon="Search" @click="pageNo = 1; load()">查询</ElButton>
      <ElButton :icon="Refresh" @click="reset">重置</ElButton>
      <span class="data-toolbar-spacer" />
      <ElButton v-for="action in toolbarActions" :key="action.id" plain
        :loading="actionBusy === action.id" :disabled="Boolean(actionBusy)" @click="runCustomAction(action)">
        {{ action.name }}
      </ElButton>
      <ElButton v-if="canWrite" type="primary" :icon="Plus" @click="openCreate">新增</ElButton>
    </div>
    <div v-if="error" class="error" role="alert">{{ error }}</div>
    <ElTable v-loading="loading" :data="rows" :row-key="idProp" :height="'calc(100dvh - 330px)'" empty-text="暂无数据">
      <ElTableColumn v-for="column in displayColumns" :key="column.prop" :label="column.label ?? column.prop" :min-width="column.width ?? 120">
        <template #default="{ row }">{{ labelOf(column, row[column.prop]) }}</template>
      </ElTableColumn>
      <ElTableColumn v-if="showOperations" label="操作" fixed="right" :width="Math.max(150, 40 + rowActions.length * 72 + (canUpdate ? 36 : 0) + (canDelete ? 36 : 0))">
        <template #default="{ row }">
          <ElButton v-if="canUpdate" link type="primary" :icon="EditPen" title="编辑" aria-label="编辑" @click="openEdit(row)" />
          <ElButton v-for="action in rowActions" :key="action.id" size="small" link
            :loading="actionBusy === action.id" :disabled="Boolean(actionBusy)" @click="runCustomAction(action, row)">
            {{ action.name }}
          </ElButton>
          <ElButton v-if="canDelete" link type="danger" :icon="Delete" title="删除" aria-label="删除" @click="remove(row)" />
        </template>
      </ElTableColumn>
    </ElTable>
    <div class="data-footer">
      <ElPagination v-model:current-page="pageNo" v-model:page-size="pageSize" :total="total" :page-sizes="[10, 20, 50]"
        layout="total, sizes, prev, pager, next" background size="small" @current-change="load" @size-change="pageNo = 1; load()" />
    </div>
    <ElDialog v-model="editorOpen" :title="editing ? '编辑记录' : '新增记录'" width="min(560px,94vw)" append-to-body :close-on-click-modal="false">
      <ElForm label-position="top">
        <ElFormItem v-for="column in editing ? editColumns : createColumns" :key="column.prop" :label="column.label ?? column.prop"
          :required="column.rules?.some(rule => rule.required)">
          <ElSelect v-if="column.dicData" v-model="draft[column.prop]" placeholder="请选择" class="w-full">
            <ElOption v-for="item in column.dicData" :key="String(item.value)" :label="item.label" :value="item.value" />
          </ElSelect>
          <ElInputNumber v-else-if="column.storage?.type === 'long' || column.type === 'number'" v-model="draft[column.prop] as number" class="w-full" controls-position="right" />
          <ElInput v-else-if="column.type === 'textarea'" v-model="draft[column.prop] as string" type="textarea" :rows="3" />
          <ElInput v-else v-model="draft[column.prop] as string" />
        </ElFormItem>
      </ElForm>
      <template #footer>
        <ElButton @click="editorOpen = false">取消</ElButton>
        <ElButton type="primary" :loading="saving" @click="save">保存</ElButton>
      </template>
    </ElDialog>
  </div>
  </div>
</template>
