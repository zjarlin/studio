<script setup lang="ts">
/**
 * 列表区（查询栏 + 表格 + 分页 + 编辑弹窗）：完全由 `@zjarlin/ui-overlay` 的无头组件
 * （`UiTable` / `UiPagination` / `UiForm` …）构成，option 里的列/动作/权限语义
 * 由 `crud-option.ts` 翻译，`controller.mjs` 负责取数与写回。
 *
 * 页面级扩展仍然可见：`#toolbar`（与「新增」同一排）、`#menu-before`（行内前置动作）、
 * `#<prop>`（整格替换）、`#<prop>-form`（表单字段自定义控件，例如元数据编辑器）。
 */
import {
    UiButton, UiTable, UiTableColumn, UiPagination, UiDialog, UiForm, UiFormItem,
    UiInput, UiInputNumber, UiSelect, UiOption, UiRadioGroup, UiRadio, UiSwitch,
    UiDatePicker, UiAlert, UiTag, UiMessageBox, UiCheckbox, UiEmpty,
} from '@zjarlin/ui-overlay'
import { computed, reactive, ref, useSlots, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { getDictOptions } from '@zjarlin/ui-ports/host/dict'
import type { MetadataField } from '../shared/index.ts'
import type { Row, State, Controller, Metadata as CrudMetadata } from './types.ts'
import {
    actionEnabledOf, cellLabelOf, columnAttrsOf, emptyFormRow, fieldControlOf, fieldValueOf,
    formColumnsOf, formSubmitRow, requiredMessageOf, requiredOf, searchFieldsOf, tableColumnsOf,
} from './crud-option.ts'
import { isTagColumn, tagViewOf } from './tag-display.mjs'
import { messages } from './messages.ts'
import { treeRowsOf } from './controller.mjs'

const props = defineProps<{
    resource: string
    state: State
    controller: Controller
    metadata: CrudMetadata
    split?: { filterProp: string } | null
    selection?: boolean
    tree?: boolean
    treeParentKey?: string
    defaultExpandAll?: boolean
    hiddenColumns?: readonly string[]
    columnPatch?: Record<string, Record<string, unknown>>
    actions?: Record<string, boolean>
}>()

const emit = defineEmits<{
    save: [row: Row, done: () => void, stop: () => void]
    update: [row: Row, index: number, done: () => void, stop: () => void]
    remove: [row: Row, index: number]
    'definition-draft': [value: string | null]
}>()

const slots = useSlots()
const { t } = useI18n({ useScope: 'local', messages })

/** 元数据 option 与页面 props 合成：隐藏列、列级 patch、defaultSort 翻译、动作开关。 */
const option = computed(() => mergedOptionOf(props.metadata, props))
/** 表格列（`hide: true` 与 `hide` 之外的都渲染；`#<prop>` 插槽整格替换其中一列）。 */
const columns = computed<MetadataField[]>(() => tableColumnsOf(option.value) as MetadataField[])
const searchFields = computed(() => searchFieldsOf(option.value))

/** 查询栏草稿：用户输入先落这里，点「查询」才交给控制器。 */
const searchDraft = reactive<Record<string, unknown>>({})
const searchOpen = ref(searchFields.value.length > 0)
watch(searchFields, (fields) => {
    const keys = new Set(fields.map((field) => field.prop))
    for (const key of Object.keys(searchDraft)) {
        if (!keys.has(key)) delete searchDraft[key]
    }
    for (const field of fields) {
        if (field.prop in searchDraft) continue
        searchDraft[field.prop] = field.range ? [] : ''
    }
}, { immediate: true })

// 表格刷新（搜索/排序/翻页）后清掉勾选，避免对已被过滤掉的行做批量操作。
const selectedRows = ref<Row[]>([])
watch(() => props.state.rows, () => { selectedRows.value = [] })

/** 选中行按主键记录：不依赖行对象引用（翻页/刷新后对象会换）。 */
const rowKeyOf = computed(() => String(props.metadata?.option?.rowKey ?? 'id'))
const rowKeyValue = (row: Row) => String(row?.[rowKeyOf.value] ?? '')
const toggleRowSelected = (row: Row, checked: boolean) => {
    const key = rowKeyValue(row)
    const exists = selectedRows.value.some((item) => rowKeyValue(item) === key)
    if (checked && !exists) selectedRows.value = [...selectedRows.value, row]
    if (!checked && exists) selectedRows.value = selectedRows.value.filter((item) => rowKeyValue(item) !== key)
}
const toggleAllSelected = (checked: boolean) => {
    selectedRows.value = checked ? [...props.state.rows] : []
}
const allSelected = computed(() =>
    props.state.rows.length > 0 && props.state.rows.every((row) => selectedRows.value.some((item) => rowKeyValue(item) === rowKeyValue(row))))
const someSelected = computed(() => selectedRows.value.length > 0 && !allSelected.value)
const rowClassName = ({ row }: { row: Row }) =>
    rowKeyValue(row) !== '' && selectedRows.value.some((item) => rowKeyValue(item) === rowKeyValue(row)) ? 'selected' : ''
const rowSelected = (row: Row) => selectedRows.value.some((item) => rowKeyValue(item) === rowKeyValue(row))

/** 字典取值：标签显示优先数据字典，其次静态 dicData；颜色由字典项的 colorType 决定。 */
function dictLabelOf(dictType: string, value: unknown): string | undefined {
    const hit = getDictOptions(dictType).find((item) => String(item.value) === String(value))
    return hit ? String(hit.label) : undefined
}
function cellText(column: MetadataField, row: Row): string {
    return cellLabelOf(column, row?.[column.prop], dictLabelOf)
}
function dictOptionOf(column: MetadataField, row: Row) {
    const dictType = column.dictType
    if (typeof dictType !== 'string' || dictType === '') return undefined
    const value = row?.[column.prop]
    if (value === undefined || value === null || value === '') return undefined
    return getDictOptions(dictType).find((item) => String(item.value) === String(value))
}

/** 操作列按钮：按权限位与 `option.actions` 决定显示哪些。 */
const actionsOf = computed(() => {
    const permissions = props.metadata?.permissions
    return {
        view: permissions?.read === true && actionEnabledOf(option.value, 'view'),
        update: permissions?.update === true && actionEnabledOf(option.value, 'update'),
        remove: permissions?.delete === true && actionEnabledOf(option.value, 'delete'),
    }
})
const hasRowMenu = computed(() => actionsOf.value.view || actionsOf.value.update || actionsOf.value.remove
    || slots['menu-before'] !== undefined)

/** 表格工具条：页面级 `#toolbar` 与内置新增/刷新按钮同一排。 */
const canCreate = computed(() => {
    if (props.metadata?.permissions.create !== true) return false
    if (!actionEnabledOf(option.value, 'create')) return false
    // 新增需要「归属」：无范围（左树未选中）时关掉新增。
    const split = props.split
    return !split || split.filterProp === '' || Object.keys(props.state.scope).length > 0
})

/** 分页：当前页与每页条数来自控制器；总页数交给 `UiPagination`。 */
const pager = computed(() => ({
    currentPage: props.state.page.currentPage,
    pageSize: props.state.page.pageSize,
    total: props.state.page.total,
}))
const PAGE_SIZES = [10, 20, 50, 100]

function submitSearch() {
    const raw: Row = {}
    for (const field of searchFields.value) {
        const value = searchDraft[field.prop]
        if (field.range && Array.isArray(value)) {
            const [start, end] = value
            if (start !== undefined && start !== '' && end !== undefined && end !== '') raw[field.prop] = [start, end]
            continue
        }
        if (value === undefined || value === null || value === '') continue
        raw[field.prop] = value
    }
    void props.controller.search(raw)
}
function resetSearch() {
    for (const field of searchFields.value) searchDraft[field.prop] = field.range ? [] : ''
    void props.controller.reset()
}
function onSortChange({ prop, order }: { prop?: string | null; order?: string | null }) {
    if (!prop || !order) return
    void props.controller.sort({ prop, order })
}
function onPageChange(page: number) {
    if (page === pager.value.currentPage) return
    void props.controller.current(page)
}
function onSizeChange(size: number) {
    if (size === pager.value.pageSize) return
    void props.controller.size(size)
}

/** 弹窗：新增 / 编辑 / 查看共用一份表单，字段由 `formColumnsOf` 按模式筛出。 */
type DialogMode = 'create' | 'update' | 'view'
const dialogOpen = ref(false)
const dialogMode = ref<DialogMode>('create')
const dialogRow = reactive<Row>({})
const dialogIndex = ref(-1)
const dialogSaving = ref(false)
const formColumns = computed<MetadataField[]>(() => formColumnsOf(option.value, dialogMode.value) as MetadataField[])
const dialogTitle = computed(() => dialogMode.value === 'create'
    ? t('add')
    : dialogMode.value === 'update' ? t('edit') : t('view'))

function openCreate() {
    dialogMode.value = 'create'
    dialogIndex.value = -1
    for (const key of Object.keys(dialogRow)) delete dialogRow[key]
    Object.assign(dialogRow, emptyFormRow(option.value))
    emit('definition-draft', '')
    dialogOpen.value = true
}
function openEdit(row: Row) {
    dialogMode.value = 'update'
    dialogIndex.value = props.state.rows.indexOf(row)
    for (const key of Object.keys(dialogRow)) delete dialogRow[key]
    Object.assign(dialogRow, normalizeFormRow(option.value, row))
    emit('definition-draft', '')
    dialogOpen.value = true
}
function openView(row: Row) {
    dialogMode.value = 'view'
    dialogIndex.value = props.state.rows.indexOf(row)
    for (const key of Object.keys(dialogRow)) delete dialogRow[key]
    Object.assign(dialogRow, normalizeFormRow(option.value, row))
    dialogOpen.value = true
}
/** 弹窗关闭：草稿是「当前这一行」的临时值，一起作废。 */
function resetDefinitionDraft() {
    emit('definition-draft', null)
}
function normalizeFormRow(option: Record<string, unknown>, row: Row): Row {
    const result: Row = { ...row }
    for (const column of formColumnsOf(option, 'update') as MetadataField[]) {
        result[column.prop] = fieldValueOf(column, row?.[column.prop])
    }
    return result
}

/** 必填校验：只拦空值，把第一条写回 `formError`；提交前再兜一次。 */
const formError = ref('')
function validateForm(): boolean {
    if (dialogMode.value === 'view') return true
    for (const column of formColumns.value) {
        if (!requiredOf(column)) continue
        const value = dialogRow[column.prop]
        const empty = value === undefined || value === null || value === ''
            || (Array.isArray(value) && value.length === 0)
        if (!empty) continue
        formError.value = requiredMessageOf(column) ?? `${String(column.label ?? column.prop)} ${t('requiredSuffix')}`
        return false
    }
    formError.value = ''
    return true
}

/** 自定义字段插槽（`#<prop>-form`）回写：同步推进表单模型，提交体拿得到最新值。 */
function writeFormValue(prop: string, value: unknown) {
    dialogRow[prop] = value
}

function submitDialog() {
    if (!validateForm()) return
    dialogSaving.value = true
    const done = () => {
        dialogSaving.value = false
        dialogOpen.value = false
    }
    const stop = () => { dialogSaving.value = false }
    const row = formSubmitRow(option.value, dialogMode.value === 'create' ? 'create' : 'update', dialogRow)
    if (dialogMode.value === 'create') emit('save', row, done, stop)
    else emit('update', row, dialogIndex.value, done, stop)
}
function confirmRemove(row: Row) {
    const index = props.state.rows.indexOf(row)
    UiMessageBox.confirm(t('remove'), t('confirm'), {
        confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning',
    }).then(() => emit('remove', row, index)).catch(() => {})
}

/** 表格的排序高亮跟随后端回填的 `state.sort`（不是控件自己记）。 */
const defaultSort = computed(() => {
    const sort = props.state.sort as Record<string, unknown>
    const prop = typeof sort?.orderBy === 'string' ? sort.orderBy : ''
    if (!prop) return undefined
    return { prop, order: sort.orderDirection === 'asc' ? 'ascending' : 'descending' }
})

/** 表格的 data：树表按父键折叠；非树表原样。 */
const tableRows = computed(() => {
    if (props.tree !== true) return props.state.rows
    const rowKey = props.metadata?.option?.rowKey
    return treeRowsOf(
        props.state.rows,
        props.treeParentKey ?? 'parentId',
        typeof rowKey === 'string' && rowKey !== '' ? rowKey : 'id'
    )
})

defineExpose({ openCreate })
</script>

<template>
    <div class="runtime-crud__panel">
        <div class="flex flex-wrap items-center gap-8px mb-8px">
            <slot name="toolbar" :search="state.search" :rawSearch="state.rawSearch" :selected="selectedRows" :reload="controller.load" />
            <UiButton v-if="canCreate" type="primary" :icon="'ep:plus'" @click="openCreate">{{ t('add') }}</UiButton>
            <UiButton link :icon="'ep:refresh'" :loading="state.loading" @click="void controller.load()">{{ t('refresh') }}</UiButton>
            <UiButton v-if="searchFields.length" link @click="searchOpen = !searchOpen">
                {{ searchOpen ? t('collapseSearch') : t('expandSearch') }}
            </UiButton>
        </div>

        <div v-if="searchFields.length && searchOpen" class="runtime-crud__search flex flex-wrap items-end gap-8px mb-8px">
            <div v-for="field in searchFields" :key="field.prop" class="runtime-crud__search-field">
                <div class="text-12px mb-2px text-[var(--el-text-color-secondary)]">{{ field.label }}</div>
                <UiSelect v-if="field.type === 'select'" v-model="searchDraft[field.prop]" clearable :placeholder="field.placeholder"
                    class="w-180px">
                    <UiOption v-for="item in field.dicData" :key="String(item.value)" :label="String(item.label ?? item.value)" :value="item.value" />
                </UiSelect>
                <UiDatePicker v-else-if="field.type === 'date'" v-model="searchDraft[field.prop]"
                    :type="field.range ? 'daterange' : 'date'" value-format="YYYY-MM-DD HH:mm:ss" class="w-220px" />
                <UiInputNumber v-else-if="field.type === 'number'" v-model="searchDraft[field.prop]" class="w-140px" controls-position="right" />
                <UiInput v-else v-model="searchDraft[field.prop]" clearable :placeholder="field.placeholder" class="w-180px"
                    @keyup.enter="submitSearch" />
            </div>
            <div class="flex items-center gap-6px">
                <UiButton type="primary" @click="submitSearch">{{ t('search') }}</UiButton>
                <UiButton @click="resetSearch">{{ t('reset') }}</UiButton>
            </div>
        </div>

        <UiTable :data="tableRows" :default-sort="defaultSort" :row-key="rowKeyOf" :tree-props="{ children: 'children' }"
            :row-class-name="rowClassName" @sort-change="onSortChange">
            <UiTableColumn v-if="selection === true && columns.length" width="44">
                <template #header>
                    <UiCheckbox :model-value="allSelected" :indeterminate="someSelected"
                        @update:model-value="(checked: boolean) => toggleAllSelected(checked)" />
                </template>
                <template #default="{ row }">
                    <UiCheckbox :model-value="rowSelected(row)" @update:model-value="(checked: boolean) => toggleRowSelected(row, checked)" />
                </template>
            </UiTableColumn>
            <UiTableColumn v-for="column in columns" :key="column.prop" :prop="column.prop" :label="String(column.label ?? column.prop)"
                v-bind="columnAttrsOf(column)">
                <template #default="{ row }">
                    <slot v-if="$slots[column.prop]" :name="column.prop" :row="row" :value="row[column.prop]" :column="column" />
                    <UiTag v-else-if="isTagColumn(column)" v-bind="tagViewOf(column, cellText(column, row), dictOptionOf(column, row))" size="small">
                        {{ cellText(column, row) }}
                    </UiTag>
                    <span v-else>{{ cellText(column, row) }}</span>
                </template>
            </UiTableColumn>
            <UiTableColumn v-if="hasRowMenu" :label="t('actions')" width="200">
                <template #default="{ row }">
                    <slot name="menu-before" :row="row" />
                    <UiButton v-if="actionsOf.view" link type="primary" @click="openView(row)">{{ t('view') }}</UiButton>
                    <UiButton v-if="actionsOf.update" link type="primary" @click="openEdit(row)">{{ t('edit') }}</UiButton>
                    <UiButton v-if="actionsOf.remove" link type="danger" @click="confirmRemove(row)">{{ t('delete') }}</UiButton>
                </template>
            </UiTableColumn>
            <template #empty>
                <UiEmpty :description="t('empty')" />
            </template>
        </UiTable>

        <div v-if="pager.total > 0" class="flex justify-end mt-8px">
            <UiPagination background layout="total, sizes, prev, pager, next, jumper" :total="pager.total"
                :current-page="pager.currentPage" :page-size="pager.pageSize" :page-sizes="PAGE_SIZES"
                @current-change="onPageChange" @size-change="onSizeChange" />
        </div>

        <UiDialog v-model="dialogOpen" :title="dialogTitle" width="min(900px, 94vw)" destroy-on-close
            :close-on-click-modal="false" @closed="resetDefinitionDraft">
            <UiAlert v-if="formError" :title="formError" type="error" :closable="false" show-icon class="mb-8px" />
            <UiForm label-width="120px" class="runtime-crud__form">
                <UiFormItem v-for="column in formColumns" :key="column.prop" :label="String(column.label ?? column.prop)"
                    :required="requiredOf(column)">
                    <!-- 页面给同名字段插槽就整列替换（元数据编辑器的 definition-form 就走这里） -->
                    <slot v-if="$slots[`${column.prop}-form`]" :name="`${column.prop}-form`" :value="dialogRow[column.prop]"
                        :row="dialogRow" :column="column" :mode="dialogMode" :readonly="dialogMode === 'view' || column.disabled === true"
                        @update:value="writeFormValue(column.prop, $event)">
                        {{ dialogRow[column.prop] }}
                    </slot>
                    <template v-else>
                        <UiSwitch v-if="fieldControlOf(column) === 'switch'" v-model="dialogRow[column.prop]"
                            :disabled="dialogMode === 'view' || column.disabled === true || (dialogMode === 'update' && column.editDisabled === true)" />
                        <UiRadioGroup v-else-if="fieldControlOf(column) === 'radio'" v-model="dialogRow[column.prop]"
                            :disabled="dialogMode === 'view' || column.disabled === true || (dialogMode === 'update' && column.editDisabled === true)">
                            <UiRadio v-for="item in fieldOptionsOf(column)" :key="String(item.value)"
                                :value="item.value">{{ String(item.label ?? item.value) }}</UiRadio>
                        </UiRadioGroup>
                        <UiSelect v-else-if="fieldControlOf(column) === 'select'" v-model="dialogRow[column.prop]"
                            :multiple="column.multiple === true" clearable
                            :disabled="dialogMode === 'view' || column.disabled === true || (dialogMode === 'update' && column.editDisabled === true)">
                            <UiOption v-for="item in fieldOptionsOf(column)" :key="String(item.value)"
                                :label="String(item.label ?? item.value)" :value="item.value" />
                        </UiSelect>
                        <UiDatePicker v-else-if="fieldControlOf(column) === 'date'" v-model="dialogRow[column.prop]"
                            type="date" value-format="YYYY-MM-DD HH:mm:ss"
                            :disabled="dialogMode === 'view' || column.disabled === true || (dialogMode === 'update' && column.editDisabled === true)" />
                        <UiInputNumber v-else-if="fieldControlOf(column) === 'number'" v-model="dialogRow[column.prop]"
                            :disabled="dialogMode === 'view' || column.disabled === true || (dialogMode === 'update' && column.editDisabled === true)" />
                        <UiInput v-else-if="fieldControlOf(column) === 'textarea'" v-model="dialogRow[column.prop]"
                            type="textarea" :rows="Number(column.minRows ?? 3)"
                            :disabled="dialogMode === 'view' || column.disabled === true || (dialogMode === 'update' && column.editDisabled === true)" />
                        <UiInput v-else v-model="dialogRow[column.prop]"
                            :disabled="dialogMode === 'view' || column.disabled === true || (dialogMode === 'update' && column.editDisabled === true)" />
                    </template>
                </UiFormItem>
            </UiForm>
            <template #footer>
                <UiButton @click="dialogOpen = false">{{ t('cancel') }}</UiButton>
                <UiButton v-if="dialogMode !== 'view'" type="primary" :loading="dialogSaving" @click="submitDialog">
                    {{ dialogMode === 'create' ? t('add') : t('save') }}
                </UiButton>
            </template>
        </UiDialog>
    </div>
</template>

<script lang="ts">
import type { Metadata } from './types.ts'

/** 选项列表：静态 `dicData`；没有时给空数组。 */
function fieldOptionsOf(column: Record<string, unknown>): Record<string, unknown>[] {
    return Array.isArray(column.dicData) ? (column.dicData as Record<string, unknown>[]) : []
}

/** 把元数据 option 与页面 props 合成一份：隐藏列、列级 patch、defaultSort 翻译、动作开关。 */
function mergedOptionOf(metadata: Metadata, props: {
    resource: string
    hiddenColumns?: readonly string[]
    columnPatch?: Record<string, Record<string, unknown>>
    selection?: boolean
    tree?: boolean
    treeParentKey?: string
    defaultExpandAll?: boolean
    actions?: Record<string, boolean>
}): Record<string, unknown> {
    const base = (metadata?.option ?? {}) as Record<string, unknown>
    const rawColumns = Array.isArray(base.column) ? base.column : []
    const hidden = new Set(props.hiddenColumns ?? [])
    const patch = props.columnPatch ?? {}
    const columns = rawColumns
        .map((column) => {
            const item = column as Record<string, unknown>
            const prop = String(item.prop ?? '')
            // 元数据管理自身：definition 的编辑与单元格都有自定义槽，只做查询栏用的单行输入。
            if (props.resource === 'runtime_resource' && (prop === 'code' || prop === 'definition')) {
                return item.prop === 'definition'
                    ? { ...item, searchType: 'input', span: 24 }
                    : { ...item, span: 24 }
            }
            if (item.type !== 'dynamic' || (item.children as Record<string, unknown> | undefined)?.column) return item
            return { ...item, type: 'textarea', minRows: 3, span: item.span ?? 24 }
        })
        .filter((column) => !hidden.has(String((column as Record<string, unknown>).prop ?? '')))
        .map((column) => {
            const item = column as Record<string, unknown>
            const extra = patch[String(item.prop ?? '')]
            return extra === undefined ? item : { ...item, ...extra }
        })
    const rawSort = base.defaultSort as { prop?: string; order?: string } | undefined
    const defaultSort = rawSort && typeof rawSort === 'object' && typeof rawSort.prop === 'string' && rawSort.prop !== ''
        && (rawSort.order === 'asc' || rawSort.order === 'desc')
        ? { prop: rawSort.prop, order: rawSort.order }
        : undefined
    return {
        ...base,
        column: columns,
        ...(defaultSort === undefined ? {} : { defaultSort }),
        ...(props.selection === true ? { selection: true } : {}),
        ...(props.tree === true
            ? {
                tree: true,
                treeProps: { children: 'children' },
                defaultExpandAll: props.defaultExpandAll !== false,
            }
            : {}),
        ...(props.actions ? { actions: { ...props.actions } } : {}),
    }
}
</script>
