<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowDown, ArrowUp, Files, Plus, Search, Upload } from '@element-plus/icons-vue'
import type { LowCodeColumn, LowCodeDefinition, LowCodeResourceSummary, LowCodeService } from '@zjarlin/plugin-sdk/frontend'
import DataTable from './DataTable.vue'
import { request, errorText } from './api'
import {
  cloneDefinition, definitionProblems, emptyDefinition, menuFullPath, menuParentLabel,
  normalizeDefinition, parseDefinition, renameColumnReferences,
} from './metadata'
import type { LowCodeActionDefinition } from '../shared/actions.ts'

type Auth = { isAdmin?: { value?: boolean }; principal?: { value?: { role?: string } } }
type RegistrationDraft = {
  code: string
  definition: LowCodeDefinition
  schema: { table: string; columns: { name: string; type: string; nullable: boolean; primary: boolean }[] }
  excluded: { column: string; reason: string }[]
  problems: { severity: string; code: string; message: string; column?: string }[]
}

const props = defineProps<{ auth?: Auth; service?: LowCodeService }>()

/** 文档可缺省：展开区读取前统一落到空对象，模板不再逐处判空。 */
const pageOf = computed(() => doc.value.page ?? {})
const pageTree = computed(() => doc.value.page?.tree ?? {})
const pageTable = computed(() => doc.value.page?.table ?? {})
const menuOf = computed(() => doc.value.menu ?? {})
const permissionsOf = computed(() => doc.value.permissions ?? {})
const optionOf = computed(() => doc.value.option ?? {})
const columnsOf = computed(() => doc.value.option?.column ?? [])

const resources = ref<LowCodeResourceSummary[]>([])
const loading = ref(true)
const error = ref('')
const query = ref('')
const sourceFilter = ref('')
const pageTypeFilter = ref<'' | 'crud' | 'tree-table'>('')
const pageNo = ref(1)
const pageSize = ref(12)
const isAdmin = computed(() => props.auth?.isAdmin?.value === true || props.auth?.principal?.value?.role === 'admin')

const editorOpen = ref(false)
const editingCode = ref('')
const isNew = ref(false)
const activeTab = ref<'basic' | 'menu' | 'actions' | 'fields' | 'json'>('basic')
type ActionDraft = Partial<LowCodeActionDefinition> & { binding?: Partial<LowCodeActionDefinition['binding']> }
const actionRows = computed<ActionDraft[]>(() => Array.isArray(doc.value.actions) ? doc.value.actions as ActionDraft[] : [])
const doc = ref<LowCodeDefinition>(emptyDefinition())
const docText = ref('')
const jsonError = ref('')
const saving = ref(false)

const simpleOpen = ref(false)
const simpleSaving = ref(false)
const simpleDraft = ref({
  code: '', name: '', table: '',
  columns: [{ prop: '', label: '', type: 'input', required: false, search: false }] as {
    prop: string; label: string; type: string; required: boolean; search: boolean
  }[],
})

const registerOpen = ref(false)
const registerTable = ref('')
const registerCode = ref('')
const registerLoading = ref(false)
const registerDraft = ref<RegistrationDraft>()

const dataOpen = ref(false)
const dataResource = ref<LowCodeResourceSummary>()
const detailOpen = ref(false)
const detailResource = ref<LowCodeResourceSummary>()
const detailJsonOpen = ref<string[]>([])
const jsonFile = ref<HTMLInputElement>()

const filteredResources = computed(() => resources.value.filter(item => {
  if (sourceFilter.value && item.source !== sourceFilter.value) return false
  if (pageTypeFilter.value && kindOf(item) !== pageTypeFilter.value) return false
  const keyword = query.value.trim().toLowerCase()
  return !keyword || `${item.code} ${item.name}`.toLowerCase().includes(keyword)
}))

const pagedResources = computed(() => {
  const start = (pageNo.value - 1) * pageSize.value
  return filteredResources.value.slice(start, start + pageSize.value)
})

watch([query, sourceFilter, pageTypeFilter, pageSize], () => { pageNo.value = 1 })
watch(() => filteredResources.value.length, (total) => {
  const max = Math.max(1, Math.ceil(total / pageSize.value))
  if (pageNo.value > max) pageNo.value = max
})

const detailColumns = computed(() => detailResource.value?.definition.option?.column ?? [])
const detailJson = computed(() => JSON.stringify(detailResource.value?.definition ?? {}, null, 2))
const simpleReady = computed(() => {
  const draft = simpleDraft.value
  return Boolean(draft.code.trim() && draft.name.trim() && draft.table.trim())
    && draft.columns.length > 0
    && draft.columns.every(column => column.prop.trim() && column.label.trim())
})
const registerColumns = computed(() => registerDraft.value?.definition.option?.column ?? [])


const problems = computed(() => definitionProblems(doc.value, editingCode.value || doc.value.code || ''))
const errorProblems = computed(() => problems.value.filter(item => item.severity === 'error'))
const warningProblems = computed(() => problems.value.filter(item => item.severity === 'warning'))

const pageType = computed<'crud' | 'tree-table'>({
  get: () => doc.value.page?.type === 'tree-table' ? 'tree-table' : 'crud',
  set: (value) => {
    const page = { ...(doc.value.page ?? {}), type: value }
    if (value === 'tree-table') {
      page.tree = { resource: '', labelProp: 'name', valueProp: 'id', parentProp: 'parentId', title: '部门', ...(page.tree ?? {}) }
      page.table = { resource: doc.value.code ?? '', linkProp: 'departmentId', ...(page.table ?? {}) }
    }
    doc.value.page = page
  },
})

const readOnlyPage = computed<boolean>({
  get: () => doc.value.page?.readOnly === true,
  set: (value) => { doc.value.page = { ...(doc.value.page ?? {}), readOnly: value } },
})

const parentNameText = computed<string>({
  get: () => {
    const value: unknown = doc.value.menu?.parentName
    if (Array.isArray(value)) return value.join(' / ')
    return typeof value === 'string' ? value : value == null ? '' : String(value)
  },
  set: (value: string) => {
    if (!doc.value.menu) doc.value.menu = {}
    const names = value.split('/').map(item => item.trim()).filter(Boolean)
    if (!names.length) doc.value.menu.parentName = ''
    else if (names.length === 1) doc.value.menu.parentName = names[0]
    else doc.value.menu.parentName = names
  },
})

function kindOf(item: LowCodeResourceSummary) {
  return item.definition.page?.type === 'tree-table' ? 'tree-table' : 'crud'
}

function kindLabel(item: LowCodeResourceSummary) {
  return kindOf(item) === 'tree-table' ? '左树右表' : 'CRUD'
}

function sourceLabel(source: string) {
  return source === 'lowcode' ? '低代码' : source === 'builtin' ? '内置' : '宿主'
}

function menuPathOf(item: LowCodeResourceSummary) {
  return menuFullPath(item.definition.menu) || '—'
}

function menuParentOf(item: LowCodeResourceSummary) {
  return menuParentLabel(item.definition.menu) || item.definition.menu?.parentPath || '根目录'
}

function resetFilters() {
  query.value = ''
  sourceFilter.value = ''
  pageTypeFilter.value = ''
  pageNo.value = 1
}

function openDetail(item: LowCodeResourceSummary) {
  detailResource.value = item
  detailJsonOpen.value = []
  detailOpen.value = true
}

function editFromDetail() {
  const item = detailResource.value
  detailOpen.value = false
  if (item) openEdit(item)
}

function cloneFromDetail() {
  const item = detailResource.value
  detailOpen.value = false
  if (item) openClone(item)
}

function dataFromDetail() {
  const item = detailResource.value
  detailOpen.value = false
  if (item) openData(item)
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    resources.value = [...await props.service!.listResources()]
  } catch (cause) {
    error.value = `元数据加载失败：${errorText(cause)}`
  } finally {
    loading.value = false
  }
}

async function refreshAll() {
  await load()
  await props.service?.refresh()
}

function ensureEditorShape(document: LowCodeDefinition) {
  if (!document.page || typeof document.page !== 'object') document.page = { type: 'crud' }
  if (!document.page.type) document.page.type = 'crud'
  if (document.page.type === 'tree-table') {
    document.page.tree = { resource: '', labelProp: 'name', valueProp: 'id', parentProp: 'parentId', title: '部门', ...(document.page.tree ?? {}) }
    document.page.table = { resource: document.code ?? '', linkProp: 'departmentId', ...(document.page.table ?? {}) }
  }
  return document
}

function syncDocText() {
  docText.value = JSON.stringify(doc.value, null, 2)
  jsonError.value = ''
}

function openCreate() {
  editingCode.value = ''
  isNew.value = true
  doc.value = emptyDefinition('')
  activeTab.value = 'basic'
  syncDocText()
  editorOpen.value = true
}

function openEdit(item: LowCodeResourceSummary) {
  editingCode.value = item.code
  isNew.value = false
  doc.value = ensureEditorShape(normalizeDefinition(item.definition, item.code))
  activeTab.value = 'basic'
  syncDocText()
  editorOpen.value = true
}

function nextCloneCode(code: string) {
  const used = new Set(resources.value.map(item => item.code))
  let candidate = `${code}_copy`
  let index = 2
  while (used.has(candidate)) candidate = `${code}_copy${index++}`
  return candidate
}

function openClone(item: LowCodeResourceSummary) {
  const code = nextCloneCode(item.code)
  const cloned = ensureEditorShape(cloneDefinition(item, code))
  if (cloned.menu?.name) cloned.menu.name = `${cloned.menu.name} 副本`
  if (cloned.page?.title) cloned.page.title = `${cloned.page.title} 副本`
  if (cloned.option?.title) cloned.option.title = `${cloned.option.title} 副本`
  if (cloned.menu?.path) cloned.menu.path = `${cloned.menu.path.replace(/\/+$/, '')}-copy`
  editingCode.value = code
  isNew.value = true
  doc.value = cloned
  activeTab.value = 'basic'
  syncDocText()
  editorOpen.value = true
}

function syncJsonFromForm() {
  if (!doc.value.code && editingCode.value) doc.value.code = editingCode.value
  syncDocText()
}

function switchTab(next: 'basic' | 'menu' | 'actions' | 'fields' | 'json') {
  if (activeTab.value === 'json' && next !== 'json') {
    const parsed = parseDefinition(docText.value)
    if (parsed.error === 'syntax') { jsonError.value = 'JSON 语法错误，请修正后再切换'; return }
    if (parsed.error === 'shape') { jsonError.value = '元数据必须是 JSON 对象'; return }
    if (parsed.doc) doc.value = ensureEditorShape(normalizeDefinition(parsed.doc, editingCode.value || doc.value.code || ''))
  }
  if (next === 'json') syncJsonFromForm()
  activeTab.value = next
}

function applyJson() {
  const parsed = parseDefinition(docText.value)
  if (parsed.error) {
    jsonError.value = parsed.error === 'syntax' ? 'JSON 语法错误' : '元数据必须是 JSON 对象'
    return
  }
  if (parsed.doc) doc.value = ensureEditorShape(normalizeDefinition(parsed.doc, editingCode.value))
  syncDocText()
  ElMessage.success('已同步 JSON 到表单')
}

function formatJson() {
  const parsed = parseDefinition(docText.value)
  if (parsed.error) {
    jsonError.value = parsed.error === 'syntax' ? 'JSON 语法错误' : '元数据必须是 JSON 对象'
    return
  }
  if (parsed.doc) doc.value = ensureEditorShape(normalizeDefinition(parsed.doc, editingCode.value))
  syncDocText()
}

function triggerJsonImport() {
  jsonFile.value?.click()
}

async function importJsonFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    docText.value = await file.text()
    const parsed = parseDefinition(docText.value)
    if (parsed.error) throw Error(parsed.error === 'syntax' ? 'JSON 语法错误' : '元数据必须是 JSON 对象')
    if (parsed.doc) doc.value = ensureEditorShape(normalizeDefinition(parsed.doc, editingCode.value))
    syncDocText()
    ElMessage.success('JSON 已导入')
  } catch (cause) {
    jsonError.value = errorText(cause)
    ElMessage.error(jsonError.value)
  } finally {
    input.value = ''
  }
}

function downloadJson() {
  const blob = new Blob([docText.value || JSON.stringify(doc.value, null, 2)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${editingCode.value || doc.value.code || 'metadata'}.json`
  anchor.click()
  URL.revokeObjectURL(url)
}

function addColumn() {
  const columns = doc.value.option!.column!
  if (columns.length >= 100) { ElMessage.error('最多 100 个字段'); return }
  columns.push({
    prop: '', label: '', type: 'input', search: false, display: true,
    storage: { column: '', type: 'string', nullable: true, create: true, update: true },
  })
}

function removeColumn(index: number) {
  doc.value.option!.column!.splice(index, 1)
}

function moveColumn(index: number, offset: number) {
  const columns = doc.value.option?.column
  if (!columns) return
  const target = index + offset
  if (target < 0 || target >= columns.length) return
  const [column] = columns.splice(index, 1)
  if (column) columns.splice(target, 0, column)
}

function syncColumnName(column: LowCodeColumn) {
  column.storage ??= {}
  if (!column.storage.column && column.prop) {
    column.storage.column = column.prop.replace(/[A-Z]/g, match => `_${match.toLowerCase()}`).replace(/^_/, '')
  }
}

function toggleRequired(column: LowCodeColumn, checked: boolean) {
  const rules = [...(column.rules ?? [])]
  const index = rules.findIndex(rule => rule.required)
  if (checked) {
    if (index >= 0) rules[index] = { ...rules[index], required: true }
    else rules.push({ required: true, message: `${column.label ?? column.prop}不能为空`, trigger: 'blur' })
    column.rules = rules
  } else {
    column.rules = rules.filter(rule => !rule.required)
    if (!column.rules.length) delete column.rules
  }
}

function isRequired(column: LowCodeColumn) {
  return column.rules?.some(rule => rule.required) === true
}

function prepareDocForSave() {
  const code = editingCode.value || doc.value.code || ''
  doc.value.code = code
  for (const column of doc.value.option?.column ?? []) syncColumnName(column)
  if (!doc.value.id) doc.value.id = 'id'
  if (!doc.value.option?.rowKey) {
    doc.value.option ??= {}
    doc.value.option.rowKey = doc.value.id
  }
  if (!doc.value.permissions) doc.value.permissions = {}
  if (!doc.value.menu) doc.value.menu = {}
  if (doc.value.menu.visible === undefined) doc.value.menu.visible = true
  return code
}

async function saveEditor() {
  if (saving.value) return
  if (activeTab.value === 'json') {
    const parsed = parseDefinition(docText.value)
    if (parsed.error) { jsonError.value = parsed.error === 'syntax' ? 'JSON 语法错误' : '元数据必须是 JSON 对象'; return }
    if (parsed.doc) doc.value = ensureEditorShape(normalizeDefinition(parsed.doc, editingCode.value))
  }
  const code = prepareDocForSave()
  const errors = definitionProblems(doc.value, code).filter(item => item.severity === 'error')
  if (!code) { ElMessage.error('请填写资源标识'); return }
  if (errors.length) { ElMessage.error(errors[0]!.message); return }
  saving.value = true
  try {
    const definition = structuredClone(doc.value)
    if (isNew.value) {
      await request('resources', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, definition }),
      })
    } else {
      await request(`resources/${encodeURIComponent(code)}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ definition }),
      })
    }
    ElMessage.success(isNew.value ? '元数据已创建' : '元数据已保存')
    editorOpen.value = false
    await refreshAll()
  } catch (cause) {
    ElMessage.error(errorText(cause))
  } finally {
    saving.value = false
  }
}

async function removeResource(item: LowCodeResourceSummary) {
  if (item.source !== 'lowcode') { ElMessage.warning('内置/宿主元数据不能直接删除，请先复制为低代码元数据'); return }
  const confirmed = await ElMessageBox.confirm(`确定删除元数据「${item.name}」（${item.code}）？业务数据表会保留。`, '删除元数据', {
    type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消',
  }).then(() => true, () => false)
  if (!confirmed) return
  try {
    await request(`resources/${encodeURIComponent(item.code)}`, { method: 'DELETE' })
    ElMessage.success('元数据已删除')
    await refreshAll()
  } catch (cause) {
    ElMessage.error(errorText(cause))
  }
}

function openSimple() {
  simpleDraft.value = {
    code: '', name: '', table: '',
    columns: [{ prop: '', label: '', type: 'input', required: false, search: false }],
  }
  simpleOpen.value = true
}

function addSimpleColumn() {
  if (simpleDraft.value.columns.length >= 50) { ElMessage.error('最多 50 个字段'); return }
  simpleDraft.value.columns.push({ prop: '', label: '', type: 'input', required: false, search: false })
}

function removeSimpleColumn(index: number) {
  if (simpleDraft.value.columns.length === 1) { ElMessage.error('至少保留一个字段'); return }
  simpleDraft.value.columns.splice(index, 1)
}

async function saveSimple() {
  if (simpleSaving.value) return
  if (!simpleReady.value) {
    ElMessage.error('请补全资源标识、名称、数据表和字段')
    return
  }
  simpleSaving.value = true
  try {
    await request('resources', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(simpleDraft.value),
    })
    ElMessage.success('数据表与 CRUD 元数据已创建')
    simpleOpen.value = false
    await refreshAll()
  } catch (cause) {
    ElMessage.error(errorText(cause))
  } finally {
    simpleSaving.value = false
  }
}

function openRegister() {
  registerTable.value = ''
  registerCode.value = ''
  registerDraft.value = undefined
  registerOpen.value = true
}

async function loadRegistrationDraft() {
  if (!registerTable.value.trim()) { ElMessage.error('请输入数据表名'); return }
  registerLoading.value = true
  try {
    const params = new URLSearchParams({ table: registerTable.value.trim() })
    if (registerCode.value.trim()) params.set('code', registerCode.value.trim())
    registerDraft.value = await request<RegistrationDraft>(`metadata/introspect?${params}`)
    if (registerDraft.value.problems.some(item => item.code === 'table-missing')) {
      ElMessage.warning('表不存在或没有可读列，草案仅供参考')
    }
  } catch (cause) {
    ElMessage.error(errorText(cause))
  } finally {
    registerLoading.value = false
  }
}

function editRegistrationDraft() {
  const draft = registerDraft.value
  if (!draft) return
  editingCode.value = draft.code
  isNew.value = true
  doc.value = ensureEditorShape(normalizeDefinition(draft.definition, draft.code))
  activeTab.value = 'fields'
  syncDocText()
  registerOpen.value = false
  editorOpen.value = true
}

function openData(item: LowCodeResourceSummary) {
  dataResource.value = item
  dataOpen.value = true
}

async function refreshPages() {
  await props.service?.refresh()
  ElMessage.success('页面自举已刷新')
}

function addAction() {
  const rows = actionRows.value.map(item => ({ ...item }))
  rows.push({ id: '', name: '', permission: '', scope: 'row', binding: { kind: 'online-code', target: '' }, confirm: '' })
  doc.value.actions = rows
}

function removeAction(index: number) {
  doc.value.actions = actionRows.value.filter((_, current) => current !== index)
}

function setActionBinding(action: ActionDraft, patch: Partial<NonNullable<ActionDraft['binding']>>) {
  action.binding = { kind: 'online-code', target: '', ...(action.binding ?? {}), ...patch }
}

onMounted(load)
</script>

<template>
  <section class="lc-page lc-metadata-page">
    <header class="lc-page-head">
      <h1>元数据管理</h1>
      <div class="lc-header-actions">
        <ElButton @click="refreshAll">刷新</ElButton>
        <ElButton v-if="isAdmin" :icon="Plus" type="primary" @click="openCreate">新建元数据</ElButton>
      </div>
    </header>

    <div v-if="error" class="error" role="alert">{{ error }}</div>

    <div class="lc-toolbar">
      <ElInput v-model="query" :prefix-icon="Search" clearable placeholder="搜索资源标识或名称" class="lc-search" />
      <ElSelect v-model="sourceFilter" clearable placeholder="来源" class="lc-source-select">
        <ElOption label="低代码" value="lowcode" />
        <ElOption label="内置" value="builtin" />
        <ElOption label="宿主" value="runtime" />
      </ElSelect>
      <ElSelect v-model="pageTypeFilter" clearable placeholder="页面类型" class="lc-type-select">
        <ElOption label="CRUD 表格页" value="crud" />
        <ElOption label="左树右表" value="tree-table" />
      </ElSelect>
      <ElButton v-if="sourceFilter || pageTypeFilter || query" link type="primary" @click="resetFilters">清空筛选</ElButton>
      <span class="lc-toolbar-space" />
      <ElButton v-if="isAdmin" :icon="Files" @click="openSimple">新建数据表</ElButton>
      <ElButton v-if="isAdmin" :icon="Upload" @click="openRegister">从表登记</ElButton>
    </div>

    <div v-loading="loading" class="lc-table-wrap">
      <ElTable :data="pagedResources" row-key="code" class="lc-table" empty-text="暂无数据" @row-click="openDetail">
        <ElTableColumn prop="name" label="名称" min-width="160" />
        <ElTableColumn label="资源标识" min-width="180"><template #default="{ row }"><code>{{ row.code }}</code></template></ElTableColumn>
        <ElTableColumn label="来源" width="90"><template #default="{ row }">{{ sourceLabel(row.source) }}</template></ElTableColumn>
        <ElTableColumn label="页面类型" width="110"><template #default="{ row }">{{ kindLabel(row) }}</template></ElTableColumn>
        <ElTableColumn label="数据表" min-width="180"><template #default="{ row }">{{ row.definition.table || '—' }}</template></ElTableColumn>
        <ElTableColumn label="页面路径" min-width="220"><template #default="{ row }"><code>{{ menuPathOf(row) }}</code></template></ElTableColumn>
        <ElTableColumn label="操作" width="250" fixed="right">
          <template #default="{ row }">
            <ElButton v-if="(row.source === 'lowcode' || row.source === 'runtime') && isAdmin" size="small" link type="primary" @click.stop="openEdit(row)">编辑</ElButton>
            <ElButton v-if="isAdmin" size="small" link @click.stop="openClone(row)">复制</ElButton>
            <ElButton v-if="row.definition.table && row.definition.page?.type !== 'tree-table'" size="small" link @click.stop="openData(row)">数据</ElButton>
            <ElButton v-if="row.source === 'lowcode' && isAdmin" size="small" link type="danger" @click.stop="removeResource(row)">删除</ElButton>
            <ElButton size="small" link @click.stop="openDetail(row)">详情</ElButton>
          </template>
        </ElTableColumn>
      </ElTable>
    </div>

    <div class="lc-pagination">
      <ElPagination background layout="prev, pager, next" :total="filteredResources.length"
        v-model:current-page="pageNo" v-model:page-size="pageSize" />
    </div>

    <ElDrawer v-model="detailOpen" size="720px" class="lc-detail-drawer" :with-header="false">
      <div v-if="detailResource" class="lc-detail">
        <header class="lc-detail-hero">
          <h2>{{ detailResource.name }}</h2>
          <code>{{ detailResource.code }}</code>
        </header>

        <ElDescriptions :column="2" border class="lc-descriptions">
          <ElDescriptionsItem label="数据表">{{ detailResource.definition.table || '—' }}</ElDescriptionsItem>
          <ElDescriptionsItem label="主键字段">{{ detailResource.definition.id || 'id' }}</ElDescriptionsItem>
          <ElDescriptionsItem label="租户列">{{ detailResource.definition.tenantColumn || '无' }}</ElDescriptionsItem>
          <ElDescriptionsItem label="页面类型">{{ kindLabel(detailResource) }}</ElDescriptionsItem>
          <ElDescriptionsItem label="父目录" :span="2">{{ menuParentOf(detailResource) }}</ElDescriptionsItem>
          <ElDescriptionsItem label="页面路径" :span="2"><code>{{ menuPathOf(detailResource) }}</code></ElDescriptionsItem>
        </ElDescriptions>

        <section class="lc-detail-section">
          <h3>字段</h3>
          <ElTable :data="detailColumns" size="small" border max-height="270">
            <ElTableColumn prop="prop" label="字段" min-width="120" />
            <ElTableColumn prop="label" label="名称" min-width="120" />
            <ElTableColumn label="类型" width="96"><template #default="{ row }">{{ row.type || row.storage?.type || '—' }}</template></ElTableColumn>
            <ElTableColumn label="物理列" min-width="120"><template #default="{ row }">{{ row.storage?.column || row.prop }}</template></ElTableColumn>
            <ElTableColumn label="必填" width="72"><template #default="{ row }">{{ isRequired(row) ? '是' : '否' }}</template></ElTableColumn>
            <ElTableColumn label="查询" width="72"><template #default="{ row }">{{ row.search ? '是' : '否' }}</template></ElTableColumn>
          </ElTable>
        </section>

        <section class="lc-detail-section">
          <h3>权限点</h3>
          <div class="lc-permission-grid">
            <div v-for="key in ['read', 'create', 'update', 'delete'] as const" :key="key" class="lc-permission-item">
              <span>{{ ({ read: '读取', create: '新增', update: '更新', delete: '删除' } as const)[key] }}</span>
              <code>{{ detailResource.definition.permissions?.[key] || '未配置' }}</code>
            </div>
          </div>
        </section>

        <ElCollapse v-model="detailJsonOpen" class="lc-json-collapse">
          <ElCollapseItem title="完整 JSON" name="json"><pre>{{ detailJson }}</pre></ElCollapseItem>
        </ElCollapse>

        <footer class="lc-detail-actions">
          <ElButton v-if="(detailResource.source === 'lowcode' || detailResource.source === 'runtime') && isAdmin" type="primary" @click="editFromDetail">编辑</ElButton>
          <ElButton v-if="isAdmin" @click="cloneFromDetail">复制</ElButton>
          <ElButton v-if="detailResource.definition.table && detailResource.definition.page?.type !== 'tree-table'" @click="dataFromDetail">数据预览</ElButton>
          <ElButton @click="detailOpen = false">关闭</ElButton>
        </footer>
      </div>
    </ElDrawer>

    <ElDialog v-model="editorOpen" :title="isNew ? '新建元数据' : `编辑元数据 · ${editingCode}`" width="min(1120px, 96vw)" append-to-body :close-on-click-modal="false">
      <div class="lc-editor-tabs">
        <button v-for="tab in ([['basic','基础信息'],['menu','菜单与权限'],['actions','页面动作'],['fields','字段'],['json','高级 JSON']] as const)" :key="tab[0]"
          type="button" :class="{ active: activeTab === tab[0] }" @click="switchTab(tab[0])">{{ tab[1] }}</button>
      </div>

      <div v-if="errorProblems.length || warningProblems.length" class="lc-problems">
        <div v-for="item in errorProblems" :key="'e-' + item.code + item.message" class="lc-problem error">{{ item.message }}</div>
        <div v-for="item in warningProblems" :key="'w-' + item.code + item.message" class="lc-problem warning">{{ item.message }}</div>
      </div>

      <ElForm v-if="activeTab === 'basic'" label-position="top" class="lc-form-grid">
        <ElFormItem label="资源标识" required><ElInput v-model.trim="editingCode" :disabled="!isNew" /></ElFormItem>
        <ElFormItem label="数据表"><ElInput v-model.trim="doc.table" /></ElFormItem>
        <ElFormItem label="主键字段"><ElInput v-model.trim="doc.id" /></ElFormItem>
        <ElFormItem label="租户列"><ElInput v-model.trim="doc.tenantColumn" /></ElFormItem>
        <ElFormItem label="页面类型">
          <ElSelect v-model="pageType" class="w-full">
            <ElOption label="CRUD 表格页" value="crud" />
            <ElOption label="左树右表" value="tree-table" />
          </ElSelect>
        </ElFormItem>
        <ElFormItem label="页面标题"><ElInput v-model.trim="pageOf.title" /></ElFormItem>
        <ElFormItem label="只读页面"><ElSwitch v-model="readOnlyPage" /></ElFormItem>
        <template v-if="pageType === 'tree-table'">
          <ElFormItem label="左树资源编码" required><ElInput v-model.trim="pageTree.resource" /></ElFormItem>
          <ElFormItem label="左树标题字段"><ElInput v-model.trim="pageTree.labelProp" /></ElFormItem>
          <ElFormItem label="左树值字段"><ElInput v-model.trim="pageTree.valueProp" /></ElFormItem>
          <ElFormItem label="左树父级字段"><ElInput v-model.trim="pageTree.parentProp" /></ElFormItem>
          <ElFormItem label="右表资源编码"><ElInput v-model.trim="pageTable.resource" /></ElFormItem>
          <ElFormItem label="右表关联字段"><ElInput v-model.trim="pageTable.linkProp" /></ElFormItem>
        </template>
      </ElForm>

      <ElForm v-if="activeTab === 'menu'" label-position="top" class="lc-form-grid">
        <ElFormItem label="菜单名称"><ElInput v-model.trim="menuOf.name" /></ElFormItem>
        <ElFormItem label="路由路径"><ElInput v-model.trim="menuOf.path" /></ElFormItem>
        <ElFormItem label="父目录路径"><ElInput v-model.trim="menuOf.parentPath" /></ElFormItem>
        <ElFormItem label="父目录名称"><ElInput v-model="parentNameText" /></ElFormItem>
        <ElFormItem label="图标"><ElInput v-model.trim="menuOf.icon" /></ElFormItem>
        <ElFormItem label="排序"><ElInputNumber v-model="menuOf.sort" class="w-full" /></ElFormItem>
        <ElFormItem label="显示在侧栏"><ElSwitch v-model="menuOf.visible" /></ElFormItem>
        <ElFormItem label="页面权限码"><ElInput v-model.trim="menuOf.permission" /></ElFormItem>
        <ElFormItem label="读取权限码"><ElInput v-model.trim="permissionsOf.read" /></ElFormItem>
        <ElFormItem label="新增权限码"><ElInput v-model.trim="permissionsOf.create" /></ElFormItem>
        <ElFormItem label="更新权限码"><ElInput v-model.trim="permissionsOf.update" /></ElFormItem>
        <ElFormItem label="删除权限码"><ElInput v-model.trim="permissionsOf.delete" /></ElFormItem>
      </ElForm>

      <div v-if="activeTab === 'actions'">
        <ElAlert :closable="false" type="info"
          title="按钮必须声明权限码并绑定处理器。online-code 填在线代码制品标识，不在元数据内嵌源码。" />
        <div v-for="(action, index) in actionRows" :key="index" class="lc-action-row">
          <ElForm label-position="top">
            <div class="lc-form-grid">
              <ElFormItem label="动作标识" required><ElInput v-model.trim="action.id" /></ElFormItem>
              <ElFormItem label="按钮名称" required><ElInput v-model.trim="action.name" /></ElFormItem>
              <ElFormItem label="权限码" required><ElInput v-model.trim="action.permission" /></ElFormItem>
              <ElFormItem label="位置">
                <ElSelect v-model="action.scope"><ElOption label="行操作" value="row" /><ElOption label="工具栏" value="toolbar" /></ElSelect>
              </ElFormItem>
              <ElFormItem label="处理器类型">
                <ElSelect :model-value="action.binding?.kind ?? 'online-code'" @update:model-value="(value: unknown) => setActionBinding(action, { kind: value as 'online-code' | 'host-action' })"><ElOption label="在线 TypeScript" value="online-code" /><ElOption label="宿主动作" value="host-action" /></ElSelect>
              </ElFormItem>
              <ElFormItem label="处理器标识" required><ElInput :model-value="action.binding?.target ?? ''" @update:model-value="(value: unknown) => setActionBinding(action, { target: String(value) })" /></ElFormItem>
              <ElFormItem label="确认文案"><ElInput v-model.trim="action.confirm" /></ElFormItem>
            </div>
            <ElButton size="small" type="danger" plain @click="removeAction(index)">删除动作</ElButton>
          </ElForm>
        </div>
        <ElButton @click="addAction">添加动作</ElButton>
      </div>

      <div v-if="activeTab === 'fields'">
        <div class="lc-fields-head"><strong>字段</strong><ElButton size="small" type="primary" plain :icon="Plus" @click="addColumn">添加字段</ElButton></div>
        <ElTable :data="columnsOf" size="small" max-height="430" row-key="prop" class="lc-fields-table">
          <ElTableColumn type="expand" width="42">
            <template #default="{ row }">
              <div class="lc-field-detail">
                <div class="lc-field-detail-item"><label>存储类型</label><ElSelect v-model="row.storage.type" size="small"><ElOption label="string" value="string" /><ElOption label="long" value="long" /><ElOption label="decimal" value="decimal" /><ElOption label="boolean" value="boolean" /><ElOption label="datetime" value="datetime" /><ElOption label="json" value="json" /></ElSelect></div>
                <div class="lc-field-detail-item"><label>查询方式</label><ElSelect v-model="row.searchOperator" size="small" clearable :disabled="!row.search"><ElOption label="等于" value="" /><ElOption label="包含" value="like" /><ElOption label="大于等于" value="gte" /><ElOption label="小于等于" value="lte" /><ElOption label="包含于" value="in" /></ElSelect></div>
                <div class="lc-field-detail-item"><label>允许为空</label><ElSwitch v-model="row.storage.nullable" size="small" /></div>
                <div class="lc-field-detail-item"><label>新增可写</label><ElSwitch :model-value="row.storage.create !== false" size="small" @change="(value: unknown) => row.storage.create = !!value" /></div>
                <div class="lc-field-detail-item"><label>更新可写</label><ElSwitch :model-value="row.storage.update !== false" size="small" @change="(value: unknown) => row.storage.update = !!value" /></div>
                <div class="lc-field-detail-item"><label>自动生成</label><ElSwitch v-model="row.storage.generate" size="small" /></div>
              </div>
            </template>
          </ElTableColumn>
          <ElTableColumn label="排序" width="82">
            <template #default="{ $index }">
              <div class="lc-order-actions">
                <ElButton :icon="ArrowUp" size="small" text circle :disabled="$index === 0" @click="moveColumn($index, -1)" />
                <ElButton :icon="ArrowDown" size="small" text circle :disabled="$index === columnsOf.length - 1" @click="moveColumn($index, 1)" />
              </div>
            </template>
          </ElTableColumn>
          <ElTableColumn label="字段标识" min-width="130"><template #default="{ row }"><ElInput v-model.trim="row.prop" size="small" @blur="syncColumnName(row)" /></template></ElTableColumn>
          <ElTableColumn label="显示名" min-width="120"><template #default="{ row }"><ElInput v-model.trim="row.label" size="small" /></template></ElTableColumn>
          <ElTableColumn label="渲染类型" width="120">
            <template #default="{ row }"><ElSelect v-model="row.type" size="small"><ElOption label="文本" value="input" /><ElOption label="多行文本" value="textarea" /><ElOption label="数字" value="number" /><ElOption label="开关" value="switch" /><ElOption label="日期时间" value="datetime" /><ElOption label="下拉" value="select" /><ElOption label="JSON" value="json" /></ElSelect></template>
          </ElTableColumn>
          <ElTableColumn label="物理列" min-width="120"><template #default="{ row }"><ElInput v-model.trim="row.storage.column" size="small" /></template></ElTableColumn>
          <ElTableColumn label="查询" width="64"><template #default="{ row }"><ElCheckbox v-model="row.search" /></template></ElTableColumn>
          <ElTableColumn label="必填" width="64"><template #default="{ row }"><ElCheckbox :model-value="isRequired(row)" @change="(value: unknown) => toggleRequired(row, !!value)" /></template></ElTableColumn>
          <ElTableColumn label="显示" width="64"><template #default="{ row }"><ElCheckbox :model-value="row.display !== false" @change="(value: unknown) => { row.display = !!value }" /></template></ElTableColumn>
          <ElTableColumn label="操作" width="70" fixed="right"><template #default="{ $index }"><ElButton size="small" link type="danger" @click="removeColumn($index)">移除</ElButton></template></ElTableColumn>
        </ElTable>
      </div>

      <div v-if="activeTab === 'json'">
        <div class="lc-json-actions">
          <ElButton size="small" @click="triggerJsonImport">导入文件</ElButton>
          <ElButton size="small" @click="downloadJson">导出</ElButton>
          <ElButton size="small" @click="formatJson">格式化</ElButton>
          <ElButton size="small" type="primary" plain @click="applyJson">解析并同步</ElButton>
        </div>
        <input ref="jsonFile" class="lc-file-input" type="file" accept=".json,application/json" @change="importJsonFile">
        <ElInput v-model="docText" type="textarea" :rows="24" spellcheck="false" class="lc-json-editor" />
        <div v-if="jsonError" class="lc-problem error">{{ jsonError }}</div>
      </div>

      <template #footer>
        <ElButton @click="editorOpen = false">取消</ElButton>
        <ElButton type="primary" :loading="saving" :disabled="!isAdmin || errorProblems.length > 0" @click="saveEditor">保存元数据</ElButton>
      </template>
    </ElDialog>

    <ElDialog v-model="simpleOpen" title="新建数据表与 CRUD 元数据" width="min(860px,96vw)" append-to-body :close-on-click-modal="false">
      <ElForm label-position="top" class="lc-form-grid lc-form-grid-3">
        <ElFormItem label="资源标识" required><ElInput v-model.trim="simpleDraft.code" /></ElFormItem>
        <ElFormItem label="资源名称" required><ElInput v-model.trim="simpleDraft.name" /></ElFormItem>
        <ElFormItem label="数据表" required><ElInput v-model.trim="simpleDraft.table" /></ElFormItem>
      </ElForm>
      <div class="lc-fields-head"><strong>字段</strong><ElButton size="small" type="primary" plain :icon="Plus" @click="addSimpleColumn">添加字段</ElButton></div>
      <div v-for="(column, index) in simpleDraft.columns" :key="index" class="column-row lc-simple-column-row">
        <ElInput v-model.trim="column.prop" placeholder="字段标识" />
        <ElInput v-model.trim="column.label" placeholder="显示名称" />
        <ElSelect v-model="column.type" class="column-type"><ElOption label="文本" value="input" /><ElOption label="多行文本" value="textarea" /><ElOption label="数字" value="number" /><ElOption label="开关" value="boolean" /><ElOption label="时间" value="datetime" /></ElSelect>
        <ElCheckbox v-model="column.required">必填</ElCheckbox>
        <ElCheckbox v-model="column.search">查询</ElCheckbox>
        <ElButton size="small" text type="danger" @click="removeSimpleColumn(index)">移除</ElButton>
      </div>
      <template #footer>
        <ElButton @click="simpleOpen = false">取消</ElButton>
        <ElButton type="primary" :loading="simpleSaving" :disabled="!isAdmin || !simpleReady" @click="saveSimple">创建</ElButton>
      </template>
    </ElDialog>

    <ElDialog v-model="registerOpen" title="从数据库表登记元数据" width="min(820px,96vw)" append-to-body :close-on-click-modal="false">
      <ElForm label-position="top" class="lc-form-grid lc-form-grid-2">
        <ElFormItem label="数据表名" required><ElInput v-model.trim="registerTable" /></ElFormItem>
        <ElFormItem label="资源标识（可选）"><ElInput v-model.trim="registerCode" /></ElFormItem>
      </ElForm>
      <ElButton type="primary" :loading="registerLoading" @click="loadRegistrationDraft">生成草案</ElButton>
      <template v-if="registerDraft">
        <div v-if="registerDraft.problems.length" class="lc-problems">
          <div v-for="item in registerDraft.problems" :key="item.code + item.message" class="lc-problem" :class="item.severity">{{ item.message }}</div>
        </div>
        <ElTable v-if="registerColumns.length" :data="registerColumns" size="small" border max-height="240">
          <ElTableColumn prop="prop" label="字段" min-width="120" />
          <ElTableColumn prop="label" label="名称" min-width="120" />
          <ElTableColumn label="类型" width="110"><template #default="{ row }">{{ row.type || row.storage?.type || '—' }}</template></ElTableColumn>
          <ElTableColumn label="物理列" min-width="130"><template #default="{ row }">{{ row.storage?.column || row.prop }}</template></ElTableColumn>
          <ElTableColumn label="必填" width="72"><template #default="{ row }">{{ isRequired(row) ? '是' : '否' }}</template></ElTableColumn>
          <ElTableColumn label="查询" width="72"><template #default="{ row }">{{ row.search ? '是' : '否' }}</template></ElTableColumn>
        </ElTable>
        <div v-if="registerDraft.excluded.length" class="lc-excluded">
          <div v-for="item in registerDraft.excluded" :key="item.column"><code>{{ item.column }}</code><span>{{ item.reason }}</span></div>
        </div>
      </template>
      <template #footer>
        <ElButton @click="registerOpen = false">取消</ElButton>
        <ElButton type="primary" :disabled="!registerDraft" @click="editRegistrationDraft">用草案编辑元数据</ElButton>
      </template>
    </ElDialog>

    <ElDialog v-model="dataOpen" :title="`数据预览 · ${dataResource?.name ?? ''}`" width="min(1120px,96vw)" append-to-body>
      <DataTable v-if="dataResource" :resource="dataResource" :auth="auth" :read-only="dataResource.definition.page?.readOnly || dataResource.source === 'builtin'" />
    </ElDialog>
  </section>
</template>
