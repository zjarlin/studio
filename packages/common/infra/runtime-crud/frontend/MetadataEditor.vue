<template>
    <!-- 查看态用同一套表单 + 表格：`inert` 落在页签内容上，页签头仍可切换；写操作与 JSON 编辑隐藏。 -->
    <div class="metadata-editor">
        <!--
            一段资源定义分三个页签：基础信息 / 字段定义 / 高级 JSON 兜底。
            高频键（标题 / 菜单 / 权限点 / 每列的必填与存储类型）走表单与表格，
            低频键（dicData / children / split / rules 里的其它校验）留在逐列 JSON
            与整份 JSON 里，保存时未知键原样保留。
        -->
        <el-tabs v-model="activeTab" class="metadata-editor__tabs">
            <el-tab-pane :label="t('basicInfo')" name="basic">
                <section v-if="activeTab === 'basic'" class="metadata-editor__section" :inert="readonly || undefined">
                    <div class="metadata-editor__section-title">{{ t('basicInfo') }}</div>
                    <el-form label-position="top" size="small" class="metadata-editor__form">
                        <el-row :gutter="12">
                            <el-col :span="12">
                                <el-form-item :label="t('code')" required>
                                    <el-input v-model="doc.code" :disabled="codeLocked" :placeholder="t('code')" />
                                    <div v-if="codeLocked && !readonly" class="metadata-editor__hint">{{ t('codeLocked') }}</div>
                                </el-form-item>
                            </el-col>
                            <el-col :span="12">
                                <el-form-item :label="t('table')" required>
                                    <el-input v-model="doc.table" :placeholder="t('table')" />
                                </el-form-item>
                            </el-col>
                            <el-col :span="12">
                                <el-form-item :label="t('pageTitle')">
                                    <el-input :model-value="doc.option.title ?? ''" :placeholder="t('pageTitle')"
                                        @update:model-value="setOptionalText(doc.option, 'title', $event)" />
                                </el-form-item>
                            </el-col>
                            <el-col :span="12">
                                <el-form-item :label="t('keyColumn')" required>
                                    <el-select :model-value="doc.id" filterable allow-create default-first-option
                                        :placeholder="t('keyColumn')" @update:model-value="changeId">
                                        <el-option v-for="column in doc.option.column" :key="rowKeyOf(column)"
                                            :label="column.prop" :value="column.prop" />
                                    </el-select>
                                </el-form-item>
                            </el-col>
                            <el-col :span="12">
                                <el-form-item :label="t('tenantColumn')">
                                    <el-input v-model="tenantColumn" :placeholder="t('tenantColumnHint')" clearable />
                                </el-form-item>
                            </el-col>
                        </el-row>

                        <div class="metadata-editor__subsection">{{ t('menuSection') }}</div>
                        <el-row :gutter="12">
                            <el-col :span="8">
                                <el-form-item :label="t('menuName')">
                                    <el-input :model-value="doc.menu.name ?? ''" :placeholder="t('menuName')"
                                        @update:model-value="setOptionalText(doc.menu, 'name', $event)" />
                                </el-form-item>
                            </el-col>
                            <el-col :span="8">
                                <el-form-item :label="t('menuPath')">
                                    <el-input :model-value="doc.menu.path ?? ''" :placeholder="t('menuPathPlaceholder')"
                                        @update:model-value="setOptionalText(doc.menu, 'path', $event)" />
                                </el-form-item>
                            </el-col>
                            <el-col :span="8">
                                <el-form-item :label="t('parentPath')">
                                    <el-input :model-value="doc.menu.parentPath ?? ''" :placeholder="t('parentPathPlaceholder')"
                                        @update:model-value="setOptionalText(doc.menu, 'parentPath', $event)" />
                                </el-form-item>
                            </el-col>
                            <el-col :span="8">
                                <el-form-item :label="t('menuIcon')">
                                    <el-input :model-value="doc.menu.icon ?? ''" :placeholder="t('menuIcon')"
                                        @update:model-value="setOptionalText(doc.menu, 'icon', $event)" />
                                </el-form-item>
                            </el-col>
                            <el-col :span="8">
                                <el-form-item :label="t('menuSort')">
                                    <el-input-number :model-value="numberOf(doc.menu.sort)" :controls="false"
                                        class="metadata-editor__number" @update:model-value="setMenuSort" />
                                </el-form-item>
                            </el-col>
                            <el-col :span="8">
                                <el-form-item :label="t('menuVisible')">
                                    <el-switch :model-value="doc.menu.visible !== false"
                                        @change="setDefaultTrueFlag(doc.menu, 'visible', $event === true)" />
                                </el-form-item>
                            </el-col>
                        </el-row>

                        <div class="metadata-editor__subsection">{{ t('permissionSection') }}</div>
                        <div class="metadata-editor__hint">{{ t('permissionHint') }}</div>
                        <el-row :gutter="12">
                            <el-col v-for="key in PERMISSION_KEYS" :key="key" :span="6">
                                <el-form-item :label="permissionLabelOf(key)">
                                    <el-input :model-value="doc.permissions[key] ?? ''"
                                        :placeholder="doc.code === '' ? key : `${doc.code}:${key}`"
                                        @update:model-value="setOptionalText(doc.permissions, key, $event)" />
                                </el-form-item>
                            </el-col>
                        </el-row>
                    </el-form>
                </section>
            </el-tab-pane>

            <el-tab-pane :label="fieldTabLabel" name="fields">
                <section v-if="activeTab === 'fields'" class="metadata-editor__section" :inert="readonly || undefined">
                    <div class="metadata-editor__section-head">
                        <div>
                            <div class="metadata-editor__section-title">{{ t('fieldColumns') }}</div>
                            <div class="metadata-editor__hint">{{ t('fieldTableHint') }}</div>
                        </div>
                        <el-button v-if="!readonly" type="primary" size="small" :icon="Plus" @click="addField">
                            {{ t('addField') }}
                        </el-button>
                    </div>
                    <el-table ref="columnTable" :data="doc.option.column" :row-key="rowKeyOf" max-height="46vh" border
                        highlight-current-row class="metadata-editor__columns" empty-text="" @current-change="selectColumn">
                        <template #empty><el-empty :description="t('schemaEmpty')" :image-size="60" /></template>
                        <el-table-column :label="t('fieldKey')" min-width="120">
                            <template #default="{ row }">
                                <el-input :model-value="row.prop" :aria-label="t('fieldKey')"
                                    @update:model-value="changeProp(row, $event)" />
                            </template>
                        </el-table-column>
                        <el-table-column :label="t('fieldLabel')" min-width="120">
                            <template #default="{ row }">
                                <el-input v-model="row.label" :aria-label="t('fieldLabel')" />
                            </template>
                        </el-table-column>
                        <el-table-column :label="t('renderType')" width="130">
                            <template #default="{ row }">
                                <el-select :model-value="row.type || ''" filterable allow-create default-first-option
                                    :aria-label="t('renderType')" @update:model-value="setRenderType(row, $event)">
                                    <el-option v-for="type in RENDER_TYPES" :key="type" :label="type" :value="type" />
                                </el-select>
                            </template>
                        </el-table-column>
                        <el-table-column :label="t('storageColumn')" min-width="120">
                            <template #default="{ row }">
                                <el-input :model-value="row.storage.column ?? ''" :placeholder="row.prop"
                                    :aria-label="t('storageColumn')" @update:model-value="setStorageText(row, 'column', $event)" />
                            </template>
                        </el-table-column>
                        <el-table-column :label="t('storageType')" width="110">
                            <template #default="{ row }">
                                <el-select :model-value="row.storage.type || ''" :aria-label="t('storageType')"
                                    @update:model-value="setStorageText(row, 'type', $event)">
                                    <el-option v-for="type in STORAGE_TYPES" :key="type" :label="type" :value="type" />
                                </el-select>
                            </template>
                        </el-table-column>
                        <el-table-column :label="t('required')" width="64" align="center">
                            <template #default="{ row }">
                                <el-switch :model-value="requiredRuleOf(row).enabled" :aria-label="`${t('required')} ${row.prop}`"
                                    @change="toggleRequired(row, $event === true)" />
                            </template>
                        </el-table-column>
                        <el-table-column :label="t('searchable')" width="64" align="center">
                            <template #default="{ row }">
                                <el-switch :model-value="row.search === true" :aria-label="`${t('searchable')} ${row.prop}`"
                                    @change="setFlag(row, 'search', $event === true)" />
                            </template>
                        </el-table-column>
                        <el-table-column :label="t('rowVisible')" width="64" align="center">
                            <template #default="{ row }">
                                <el-switch :model-value="row.hide !== true" :aria-label="`${t('rowVisible')} ${row.prop}`"
                                    @change="setRowVisible(row, $event === true)" />
                            </template>
                        </el-table-column>
                        <el-table-column v-if="!readonly" :label="t('order')" width="96" fixed="right">
                            <template #default="{ $index }">
                                <el-button link :icon="ArrowUp" :title="t('up')" :aria-label="t('up')"
                                    :disabled="$index === 0" @click="move($index, -1)" />
                                <el-button link :icon="ArrowDown" :title="t('down')" :aria-label="t('down')"
                                    :disabled="$index === doc.option.column.length - 1" @click="move($index, 1)" />
                                <el-button link type="danger" :icon="Delete" :title="t('removeField')"
                                    :aria-label="t('removeField')" @click="removeField($index)" />
                            </template>
                        </el-table-column>
                    </el-table>

                    <!-- 选中一行后展开低频键：必填提示 / 查询方式 / 宽度栅格 / 增改显示 / 整列 JSON。 -->
                    <div v-if="activeRow" class="metadata-editor__detail">
                        <div class="metadata-editor__subsection">
                            {{ t('columnDetail') }} · {{ activeField.prop || '—' }}
                        </div>
                        <el-form label-position="top" size="small" class="metadata-editor__form">
                            <el-row :gutter="12">
                                <el-col v-if="requiredRuleOf(activeField).enabled" :span="10">
                                    <el-form-item :label="t('requiredMessage')">
                                        <el-input :model-value="requiredRuleOf(activeField).message"
                                            :placeholder="`${activeField.label || activeField.prop}${t('required')}`"
                                            @update:model-value="setRequiredMessage(activeField, $event)" />
                                    </el-form-item>
                                </el-col>
                                <el-col v-if="requiredRuleOf(activeField).enabled" :span="6">
                                    <el-form-item :label="t('requiredTrigger')">
                                        <el-select :model-value="requiredRuleOf(activeField).trigger"
                                            @update:model-value="setRequiredTrigger(activeField, $event)">
                                            <el-option :label="t('triggerBlur')" value="blur" />
                                            <el-option :label="t('triggerChange')" value="change" />
                                        </el-select>
                                    </el-form-item>
                                </el-col>
                                <el-col v-if="activeField.search === true" :span="8">
                                    <el-form-item :label="t('searchOperator')">
                                        <el-select :model-value="activeField.searchOperator ?? ''"
                                            @update:model-value="setOptionalText(activeField, 'searchOperator', $event)">
                                            <el-option v-for="operator in SEARCH_OPERATORS" :key="operator"
                                                :label="operatorLabelOf(operator)" :value="operator" />
                                        </el-select>
                                    </el-form-item>
                                </el-col>
                                <el-col :span="6">
                                    <el-form-item :label="t('width')">
                                        <el-input-number :model-value="numberOf(activeField.width)" :controls="false" :min="0"
                                            class="metadata-editor__number" @update:model-value="setOptionalNumber(activeField, 'width', $event)" />
                                    </el-form-item>
                                </el-col>
                                <el-col :span="6">
                                    <el-form-item :label="t('span')">
                                        <el-input-number :model-value="numberOf(activeField.span)" :controls="false" :min="1"
                                            :max="24" class="metadata-editor__number"
                                            @update:model-value="setOptionalNumber(activeField, 'span', $event)" />
                                    </el-form-item>
                                </el-col>
                                <el-col :span="6">
                                    <el-form-item :label="t('addDisplay')">
                                        <el-switch :model-value="activeField.addDisplay !== false"
                                            @change="setDefaultTrueFlag(activeField, 'addDisplay', $event === true)" />
                                    </el-form-item>
                                </el-col>
                                <el-col :span="6">
                                    <el-form-item :label="t('editDisplay')">
                                        <el-switch :model-value="activeField.editDisplay !== false"
                                            @change="setDefaultTrueFlag(activeField, 'editDisplay', $event === true)" />
                                    </el-form-item>
                                </el-col>
                                <el-col :span="24">
                                    <el-form-item :label="t('columnJson')">
                                        <el-input v-model="columnJsonDraft" type="textarea" :rows="6" spellcheck="false"
                                            :placeholder="t('columnJsonHint')" />
                                        <div class="metadata-editor__row">
                                            <el-button size="small" @click="resetColumnJson">{{ t('jsonReset') }}</el-button>
                                            <el-button size="small" type="primary" @click="applyColumnJson">
                                                {{ t('jsonApply') }}
                                            </el-button>
                                        </div>
                                        <div v-if="columnJsonError" class="metadata-editor__error">{{ columnJsonError }}</div>
                                    </el-form-item>
                                </el-col>
                            </el-row>
                        </el-form>
                    </div>
                </section>
            </el-tab-pane>

            <el-tab-pane v-if="!readonly" :label="t('advancedJson')" name="json">
                <section v-if="activeTab === 'json'" class="metadata-editor__section">
                    <el-alert :title="t('advancedJsonHint')" type="info" :closable="false" show-icon />
                    <el-input v-model="jsonText" type="textarea" :rows="14" spellcheck="false"
                        class="metadata-editor__json" @input="syncJson" />
                    <div v-if="jsonError" class="metadata-editor__error">{{ jsonError }}</div>
                    <div class="metadata-editor__row metadata-editor__row--end">
                        <el-button size="small" @click="resetJson">{{ t('jsonReset') }}</el-button>
                    </div>
                </section>
            </el-tab-pane>
        </el-tabs>

        <el-alert v-if="errors.length" :title="t('problemsTitle')" type="error" :closable="false" show-icon
            class="metadata-editor__problems">
            <ul class="metadata-editor__problem-list">
                <li v-for="(problem, index) in errors" :key="`${problem.code}-${index}`">{{ problemTextOf(problem) }}</li>
            </ul>
        </el-alert>
        <el-alert v-if="warnings.length" :title="t('warningsTitle')" type="warning" :closable="false" show-icon
            class="metadata-editor__problems">
            <ul class="metadata-editor__problem-list">
                <li v-for="(problem, index) in warnings" :key="`${problem.code}-${index}`">{{ problemTextOf(problem) }}</li>
            </ul>
        </el-alert>
    </div>
</template>
<script setup lang="ts">
import type { MetadataTab } from '@zjarlin/runtime-crud-ui/shared'
import { ArrowDown, ArrowUp, Delete, Plus } from '@element-plus/icons-vue'
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Row } from './controller.mjs'
import {
    addColumn, definitionProblems, definitionTextOf, emptyDefinition, isPlainObject, moveColumn,
    normalizeDefinition, parseDefinition, removeColumnAt, renameColumnProp, renameColumnReferences,
    requiredRuleOf as readRequiredRule, setDefaultTrueFlag, setDocumentId, setFlag, setOptionalNumber,
    setOptionalText, setRenderType as writeRenderType, setRequired as writeRequired,
    setRequiredMessage as writeRequiredMessage, setRequiredTrigger as writeRequiredTrigger, setStorageText,
    RENDER_TYPES, SEARCH_OPERATORS, STORAGE_TYPES,
    type DefinitionProblem, type EditorColumn, type EditorDocument
} from './metadata-editor.mjs'
import { messages } from './messages.ts'

/**
 * 资源定义的结构化编辑器：基础信息 / 字段定义 / 高级 JSON 三个页签。
 *
 * 入参是 `definition` **原文**（字符串），出参也是原文：调用方（Avue 表单槽、元数据
 * 弹窗、登记页）不需要知道这是一棵树还是一段文本，保存链路完全不变。
 *
 * 文本 → 文档的解析只在「外部文本变了」时发生（`watch` 比较上一次写回的值，
 * 避免自己 emit 出去再回来的回声把用户正在编辑的表格重置掉）。
 */
const props = defineProps<{
    /** definition 原文；空串表示新建。 */
    modelValue?: string
    /** 外层资源编码：新定义用它做默认 `code`，并与 `doc.code` 比对。 */
    code?: string
    /** 编码只读（编辑已有登记 / 资源管理页的编辑弹窗）。 */
    codeLocked?: boolean
    /** 查看态：表单 + 字段表照常渲染，但整棵子树不可交互，写操作与 JSON 编辑隐藏。 */
    readonly?: boolean
}>()
const emit = defineEmits<{
    'update:modelValue': [value: string]
    /** 当前是否有「有改动但还没写回」的 JSON（调用方据此拦保存）。 */
    invalid: [value: boolean]
}>()

const { t, te } = useI18n({ useScope: 'local', messages })
const PERMISSION_KEYS = ['read', 'create', 'update', 'delete'] as const

const jsonError = ref('')
const columnJsonError = ref('')
/** 新建的空定义在用户动手之前不报「表名/字段为空」：那是骨架，不是错误。 */
const problemsVisible = ref(false)
const activeTab = ref<MetadataTab>('basic')
const activeRow = ref<EditorColumn | null>(null)
const columnJsonDraft = ref('')
const columnTable = ref<{ setCurrentRow?: (row: EditorColumn) => void } | null>(null)

const doc = ref<EditorDocument>(emptyDefinition(props.code ?? ''))
/** 最近一次由本组件写回外部的文本：回声与它相同就不重新解析。 */
let lastEmitted = ''
/** 上一次看到的 `props.code`：判断 `doc.code` 是不是「还在跟随外层」。 */
let lastCode = typeof props.code === 'string' ? props.code : ''

const jsonText = ref('')
const requiredRuleOf = (column?: Row) => readRequiredRule(column)

/** 表格 row-key：按对象身份发号，新增行的空 prop 不会撞键，改 prop 也不会重挂行。 */
const rowIds = new WeakMap<object, number>()
let rowSequence = 0
function rowKeyOf(row: EditorColumn): number {
    let id = rowIds.get(row)
    if (id === undefined) {
        id = ++rowSequence
        rowIds.set(row, id)
    }
    return id
}

const codeLocked = computed(() => props.codeLocked === true)
const fieldTabLabel = computed(() => `${t('fieldColumns')} (${doc.value.option.column.length})`)
const tenantColumn = computed<string>({
    get: () => (typeof doc.value.tenantColumn === 'string' ? doc.value.tenantColumn : ''),
    set: (value) => {
        if (typeof value === 'string' && value.trim() !== '') {
            doc.value.tenantColumn = value.trim()
        } else {
            delete doc.value.tenantColumn
        }
    }
})
/** 当前选中的那一列；面板里始终有一个可写的对象（`v-if` 保证只在选中时渲染）。 */
const activeField = computed<EditorColumn>(() => activeRow.value ?? { prop: '', storage: {} })
const problems = computed(() =>
    problemsVisible.value ? definitionProblems(doc.value, props.code ?? '') : []
)
const errors = computed(() => problems.value.filter((problem) => problem.severity === 'error'))
const warnings = computed(() => problems.value.filter((problem) => problem.severity === 'warning'))
const invalid = computed(() => jsonError.value !== '' || columnJsonError.value !== '')

watch(invalid, (value) => emit('invalid', value), { immediate: true })

watch(() => props.modelValue, (value) => {
    const text = typeof value === 'string' ? value : ''
    if (text === lastEmitted) {
        return
    }
    loadFrom(text)
})

/**
 * 外层 `code` 变化（登记表新增时用户先填资源编码）→ 定义里的 `code` 跟进。
 *
 * 只跟进两种情况：定义里还没写编码，或定义里的编码就是上一次的外层编码。
 * 用户在高级 JSON 里显式改过编码后，不再覆盖（保存前检查会报 code-mismatch）。
 */
watch(() => props.code, (value) => {
    const next = typeof value === 'string' ? value : ''
    const previous = lastCode
    lastCode = next
    if (doc.value.code !== '' && doc.value.code !== previous) {
        return
    }
    if (doc.value.code === next) {
        return
    }
    doc.value.code = next
    if (activeTab.value === 'json' && jsonError.value === '') {
        jsonText.value = definitionTextOf(doc.value)
    }
}, { immediate: true })

/**
 * 文档变化 → 写回原文。
 *
 * `deep: true` 覆盖表格里的行内编辑；`lastEmitted` 让父组件把同一段文本回传时
 * 不触发「解析 → 重设表格」，否则每次敲一个字符都会丢焦点。
 * 不动 `jsonText`：高级 JSON 页签正在被编辑时，重排会跳光标；切到该页签时再刷新。
 */
watch(doc, () => {
    const text = definitionTextOf(doc.value)
    if (text === lastEmitted) {
        return
    }
    lastEmitted = text
    problemsVisible.value = true
    emit('update:modelValue', text)
}, { deep: true })

// 切到高级 JSON 时同步一次表单内容（若上一次输入有语法错，保留用户的原文让他继续修）。
// 切回字段定义时恢复表格选中行：页签内容用 `v-if` 卸载，重新挂载不会自己记住 current-row。
watch(activeTab, async (tab) => {
    if (tab === 'json' && jsonError.value === '') {
        jsonText.value = definitionTextOf(doc.value)
    }
    if (tab === 'fields' && activeRow.value) {
        await nextTick()
        columnTable.value?.setCurrentRow?.(activeRow.value)
    }
})

// 查看态没有高级 JSON 页签；若实例被复用并按只读态重挂，退回基础信息，避免落在不存在的页签上。
watch(() => props.readonly, (readonly) => {
    if (readonly === true && activeTab.value === 'json') {
        activeTab.value = 'basic'
    }
})


/** 装载一份原文（开头第一次装载与外部改写共用）。 */
function loadFrom(text: string) {
    const parsed = parseDefinition(text)
    // 空串 = 新建（骨架），不是坏原文。`parseDefinition('')` 同样返回 doc:null，
    // 所以这里必须再看 error，否则新建弹窗会被当成语法错误自动切到 JSON 页签。
    if (parsed.error !== '' || (parsed.doc === null && text.trim() !== '')) {
        // 坏原文（历史上手改 SQL 才可能出现）：表单给骨架，原文留在高级 JSON 里让用户修。
        // `lastEmitted` 记成骨架文本，于是 `watch(doc)` 不会把骨架写回外层；`jsonError`
        // 让 `invalid` 为真，保存前检查会拦住。用户修好 JSON 之前，原文一个字都不丢。
        doc.value = emptyDefinition(props.code ?? '')
        lastEmitted = definitionTextOf(doc.value)
        jsonText.value = text
        jsonError.value = parsed.error === 'shape' ? t('definitionShapeError') : t('jsonInvalid')
        activeTab.value = props.readonly ? 'basic' : 'json'
        problemsVisible.value = false
        clearSelection()
        return
    }
    doc.value = normalizeDefinition(parsed.doc, props.code ?? '')
    lastEmitted = definitionTextOf(doc.value)
    // 已有登记带着问题打开时立刻显示（坏定义要看得见）；新建的空骨架等用户动手再检查。
    problemsVisible.value = text.trim() !== ''
    resetJson()
    clearSelection()
}

function clearSelection() {
    activeRow.value = null
    columnJsonDraft.value = ''
    columnJsonError.value = ''
}

function selectColumn(row: EditorColumn | null) {
    if (row === null) {
        return
    }
    activeRow.value = row
    resetColumnJson()
}

function resetColumnJson() {
    columnJsonDraft.value = activeRow.value ? JSON.stringify(activeRow.value, null, 2) : ''
    columnJsonError.value = ''
}

function addField() {
    const column = addColumn(doc.value)
    selectColumn(column)
    void nextTick(() => columnTable.value?.setCurrentRow?.(column))
}

function removeField(index: number) {
    const removed = removeColumnAt(doc.value, index)
    if (removed !== undefined && removed === activeRow.value) {
        clearSelection()
    }
}

function move(index: number, delta: number) {
    moveColumn(doc.value, index, delta)
}

function changeProp(column: EditorColumn, value: string) {
    const previous = renameColumnProp(column, value)
    renameColumnReferences(doc.value, previous, column.prop)
}

function changeId(value: string) {
    setDocumentId(doc.value, value)
}

function setMenuSort(value: number | null | undefined) {
    // 清空 = 删键（后端缺省 0），不要把「没写」写成显式 0。
    setOptionalNumber(doc.value.menu, 'sort', value)
}

function toggleRequired(column: EditorColumn, enabled: boolean) {
    writeRequired(column, enabled, { message: `${column.label || column.prop}${t('required')}`, trigger: 'blur' })
}

function setRequiredMessage(column: Row, message: string) {
    writeRequiredMessage(column, message)
}

function setRequiredTrigger(column: Row, trigger: string) {
    writeRequiredTrigger(column, trigger)
}

function setRenderType(column: EditorColumn, value: string) {
    writeRenderType(column, value)
}

/** 表格里的「列表显示」对应 Avue 的 `hide`（缺省可见），不是列设置里的 `showColumn`。 */
function setRowVisible(column: EditorColumn, visible: boolean) {
    setFlag(column, 'hide', !visible)
}

function numberOf(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function permissionLabelOf(key: string): string {
    return t(`permission${key.charAt(0).toUpperCase()}${key.slice(1)}`)
}

function operatorLabelOf(operator: string): string {
    if (operator === '') return t('operatorEq')
    if (operator === 'like') return t('operatorLike')
    if (operator === 'gte') return t('operatorGte')
    if (operator === 'lte') return t('operatorLte')
    if (operator === 'in') return t('operatorIn')
    return operator
}

/** 诊断码 → 词条：参数由纯逻辑层给，文案只在这里拼，两种语言各一份。 */
function problemTextOf(problem: DefinitionProblem): string {
    const key = `problem${problem.code.charAt(0).toUpperCase()}${problem.code.slice(1)}`
    if (!te(key)) {
        return problem.code
    }
    return t(key, { index: problem.index ?? '', value: problem.value ?? '', actual: problem.actual ?? '' })
}

/** 高级 JSON 写回：只有合法对象才替换表单文档；语法错误只提示、不丢用户原文。 */
function syncJson() {
    const parsed = parseDefinition(jsonText.value)
    if (parsed.error === 'syntax') {
        jsonError.value = t('jsonInvalid')
        return
    }
    if (parsed.error === 'shape') {
        jsonError.value = t('definitionShapeError')
        return
    }
    jsonError.value = ''
    if (parsed.doc === null) {
        return
    }
    clearSelection()
    doc.value = normalizeDefinition(parsed.doc, props.code ?? '')
}

function resetJson() {
    jsonText.value = definitionTextOf(doc.value)
    jsonError.value = ''
}

/** 逐列 JSON 写回：整列替换（低频键都在这份 JSON 里），坏 JSON 不落表。 */
function applyColumnJson() {
    const column = activeRow.value
    if (!column) {
        return
    }
    let parsed: unknown
    try {
        parsed = JSON.parse(columnJsonDraft.value)
    } catch {
        columnJsonError.value = t('jsonInvalid')
        return
    }
    if (!isPlainObject(parsed)) {
        columnJsonError.value = t('definitionShapeError')
        return
    }
    const columns = doc.value.option.column
    const index = columns.indexOf(column)
    if (index < 0) {
        return
    }
    columnJsonError.value = ''
    const normalized = normalizeDefinition({ option: { column: [parsed] } }, '').option.column[0]
    columns.splice(index, 1, normalized)
    activeRow.value = normalized
    resetColumnJson()
    void nextTick(() => columnTable.value?.setCurrentRow?.(normalized))
}

// 首次装载放在所有状态与函数就绪之后：坏原文的 JSON 页签、错误提示与 invalid 都走同一条路径。
loadFrom(props.modelValue ?? '')

defineOptions({ name: 'RuntimeMetadataEditor' })
</script>
<style scoped>
.metadata-editor {
    display: flex;
    flex-direction: column;
    gap: 12px;
    /*
     * Avue 把弹窗按钮做成 `position: absolute` 贴在 `.el-dialog__body` 底部，
     * 而 `.el-dialog__body` 自己滚动；字段表格粘性表头的 z-index 是 1，会盖到
     * 按钮上并拦掉点击。这里把整棵编辑器做成独立层叠上下文，内部 z-index
     * 再高也不会越过同一容器里后绘制的按钮。
     */
    isolation: isolate;
}
.metadata-editor__tabs :deep(.el-tabs__header) {
    margin-bottom: 12px;
}
.metadata-editor__section {
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
    padding: 12px 14px;
}
.metadata-editor__section-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 8px;
}
.metadata-editor__section-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--el-text-color-primary);
}
.metadata-editor__subsection {
    margin: 4px 0 8px;
    font-size: 13px;
    font-weight: 600;
    color: var(--el-text-color-regular);
}
.metadata-editor__form {
    margin-top: 4px;
}
.metadata-editor__hint {
    font-size: 12px;
    line-height: 1.6;
    color: var(--el-text-color-secondary);
}
.metadata-editor__table-hint {
    margin-top: 6px;
}
.metadata-editor__number {
    width: 100%;
}
.metadata-editor__number :deep(.el-input__inner) {
    text-align: left;
}
.metadata-editor__detail {
    margin-top: 12px;
    padding-top: 8px;
    border-top: 1px dashed var(--el-border-color-lighter);
}
.metadata-editor__row {
    display: flex;
    gap: 8px;
    margin-top: 8px;
}
.metadata-editor__row--end {
    justify-content: flex-end;
}
.metadata-editor__json {
    margin-top: 8px;
}
.metadata-editor__error {
    margin-top: 4px;
    font-size: 12px;
    color: var(--el-color-danger);
}
.metadata-editor__problems {
    margin-top: 4px;
}
.metadata-editor__problem-list {
    margin: 4px 0 0;
    padding-left: 18px;
    font-size: 12px;
    line-height: 1.8;
}
</style>
