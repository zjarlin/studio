<template>
    <div class="metadata-editor w-full min-w-0">
        <div ref="panelTarget" class="metadata-editor__assistant"></div>
        <div v-if="undo && !readonly" role="status" class="flex items-center gap-3 text-sm text-primary">
            {{ t('aiDraft') }}
            <UiButton link type="primary" :icon="'ep:refresh-left'" @click="undoFill">{{ t('undoFill') }}</UiButton>
        </div>
        <div v-if="!readonly && (openAssistant || activeTab === 'fields')" class="metadata-editor__actions">
            <UiButton v-if="openAssistant" type="primary" plain :icon="'ep:magic-stick'" @click="openAssistant()">{{ t('aiFill') }}</UiButton>
            <UiButton v-if="activeTab === 'fields'" type="primary" :icon="'ep:plus'" @click="fieldIndex = doc.option.column.length">
                {{ t('addField') }}
            </UiButton>
        </div>
        <UiTabs v-model="activeTab" class="metadata-editor__tabs">
            <UiTabPane :label="t('basicInfo')" name="basic">
                <section v-if="activeTab === 'basic'" :inert="readonly || undefined">
                    <UiForm label-position="top" size="small" class="metadata-editor__form">
                        <UiRow :gutter="12">
                            <UiCol :span="12">
                                <UiFormItem :label="t('code')" required>
                                    <UiInput v-model="doc.code" :disabled="codeLocked" :placeholder="t('code')"
                                        :title="codeLocked ? t('codeLocked') : undefined" />
                                </UiFormItem>
                            </UiCol>
                            <UiCol :span="12">
                                <UiFormItem :label="t('table')" required>
                                    <UiInput v-model="doc.table" :placeholder="t('table')" />
                                </UiFormItem>
                            </UiCol>
                            <UiCol :span="12">
                                <UiFormItem :label="t('pageTitle')">
                                    <UiInput :model-value="doc.option.title ?? ''" :placeholder="t('pageTitle')"
                                        @update:model-value="setOptionalText(doc.option, 'title', $event)" />
                                </UiFormItem>
                            </UiCol>
                            <UiCol :span="12">
                                <UiFormItem :label="t('keyColumn')" required>
                                    <UiSelect :model-value="doc.id" filterable allow-create default-first-option
                                        :placeholder="t('keyColumn')" @update:model-value="changeId">
                                        <UiOption v-for="column in doc.option.column" :key="rowKeyOf(column)"
                                            :label="column.prop" :value="column.prop" />
                                    </UiSelect>
                                </UiFormItem>
                            </UiCol>
                            <UiCol :span="12">
                                <UiFormItem :label="t('tenantColumn')">
                                    <UiInput v-model="tenantColumn" :placeholder="t('tenantColumnHint')" clearable />
                                </UiFormItem>
                            </UiCol>
                        </UiRow>

                        <div class="metadata-editor__subsection">{{ t('menuSection') }}</div>
                        <UiRow :gutter="12">
                            <UiCol :span="8">
                                <UiFormItem :label="t('menuName')">
                                    <UiInput :model-value="doc.menu.name ?? ''" :placeholder="t('menuName')"
                                        @update:model-value="setOptionalText(doc.menu, 'name', $event)" />
                                </UiFormItem>
                            </UiCol>
                            <UiCol :span="8">
                                <UiFormItem :label="t('menuPath')">
                                    <UiInput :model-value="doc.menu.path ?? ''" :placeholder="t('menuPathPlaceholder')"
                                        @update:model-value="setOptionalText(doc.menu, 'path', $event)" />
                                </UiFormItem>
                            </UiCol>
                            <UiCol :span="8">
                                <UiFormItem :label="t('parentPath')">
                                    <UiInput :model-value="doc.menu.parentPath ?? ''" :placeholder="t('parentPathPlaceholder')"
                                        @update:model-value="setOptionalText(doc.menu, 'parentPath', $event)" />
                                </UiFormItem>
                            </UiCol>
                            <UiCol :span="8">
                                <UiFormItem :label="t('menuIcon')">
                                    <UiInput :model-value="doc.menu.icon ?? ''" :placeholder="t('menuIcon')"
                                        @update:model-value="setOptionalText(doc.menu, 'icon', $event)" />
                                </UiFormItem>
                            </UiCol>
                            <UiCol :span="8">
                                <UiFormItem :label="t('menuSort')">
                                    <UiInputNumber :model-value="numberOf(doc.menu.sort)" :controls="false"
                                        class="metadata-editor__number" @update:model-value="setMenuSort" />
                                </UiFormItem>
                            </UiCol>
                            <UiCol :span="8">
                                <UiFormItem :label="t('menuVisible')">
                                    <UiSwitch :model-value="doc.menu.visible !== false"
                                        @change="setDefaultTrueFlag(doc.menu, 'visible', $event === true)" />
                                </UiFormItem>
                            </UiCol>
                        </UiRow>

                        <div class="metadata-editor__subsection flex items-center gap-1">{{ t('permissionSection') }}
                            <UiTooltip :content="t('permissionHint')"><UiIcon tabindex="0"><Icon name="ep:question-filled" /></UiIcon></UiTooltip>
                        </div>
                        <!--
                            四个权限点是「这个操作提不提供」的开关，不是一个要背下来的字符串：
                            勾上 = 写入缺省权限点（`<资源编码>:<操作>`），取消 = 写空串。
                            勾选后把实际生效的权限点原样显示在下面：线上有资源用路由权限
                            （`GET:/system/login-log/**`）做读权限，勾选框不能把它藏起来。
                        -->
                        <div class="metadata-editor__permissions">
                            <div v-for="key in PERMISSION_KEYS" :key="key" class="metadata-editor__permission">
                                <UiCheckbox :model-value="permissionChecked(key)"
                                    @change="togglePermission(key, $event === true)">
                                    {{ permissionLabelOf(key) }}
                                </UiCheckbox>
                                <div class="metadata-editor__hint metadata-editor__permission-code"
                                    :class="{ 'metadata-editor__permission-code--pending': !permissionChecked(key) }">
                                    {{ permissionChecked(key)
                                        ? permissionTextOf(key)
                                        : permissionBackup[key] ?? defaultPermissionPoint(doc.code, key) }}
                                </div>
                            </div>
                        </div>
                    </UiForm>
                </section>
            </UiTabPane>

            <UiTabPane :label="fieldTabLabel" name="fields">
                <UiTable v-if="activeTab === 'fields'" :data="doc.option.column" :row-key="rowKeyOf" max-height="52vh"
                    class="metadata-editor__fields" :empty-text="t('schemaEmpty')">
                    <UiTableColumn type="index" width="46" align="center" />
                    <UiTableColumn :label="t('fieldLabel')" min-width="200">
                        <template #default="{ row }">
                            <span v-if="readonly">{{ row.label }}</span>
                            <UiInput v-else v-model="row.label" :placeholder="t('fieldPlaceholder')" :aria-label="`${t('fieldLabel')} ${row.prop}`" />
                        </template>
                    </UiTableColumn>
                    <UiTableColumn :label="t('fieldKey')" min-width="146" show-overflow-tooltip>
                        <template #default="{ row }"><code class="text-xs">{{ row.prop }}</code></template>
                    </UiTableColumn>
                    <UiTableColumn :label="t('renderType')" width="108" show-overflow-tooltip>
                        <template #default="{ row }">{{ row.type || 'input' }}</template>
                    </UiTableColumn>
                    <UiTableColumn :label="t('required')" width="80" align="center">
                        <template #default="{ row }">
                            <UiCheckbox :disabled="readonly" :aria-label="`${row.prop} ${t('required')}`" :model-value="requiredRuleOf(row).enabled"
                                @change="toggleRequired(row, $event === true)" />
                        </template>
                    </UiTableColumn>
                    <UiTableColumn :label="t('searchable')" width="100" align="center">
                        <template #default="{ row }">
                            <UiCheckbox :disabled="readonly" :aria-label="`${row.prop} ${t('searchable')}`" :model-value="row.search === true"
                                @change="setFlag(row, 'search', $event === true)" />
                        </template>
                    </UiTableColumn>
                    <UiTableColumn :label="t('visible')" width="74" align="center">
                        <template #default="{ row }">
                            <UiCheckbox :disabled="readonly" :aria-label="`${row.prop} ${t('rowVisible')}`" :model-value="row.hide !== true"
                                @change="setFlag(row, 'hide', !$event)" />
                        </template>
                    </UiTableColumn>
                    <UiTableColumn :label="t('actions')" :width="readonly ? 100 : 190" align="center" :fixed="narrow ? false : 'right'">
                        <template #default="{ row, $index }">
                            <div class="flex items-center justify-center">
                                <UiButton link type="primary" :icon="readonly ? 'ep:view' : 'ep:edit-pen'" @click="fieldIndex = $index">{{ t('fieldDetails') }}</UiButton>
                                <template v-if="!readonly">
                                    <UiButton link :icon="'ep:arrow-up'" :disabled="!$index" :title="t('up')" :aria-label="t('up')" @click="moveColumn(doc, $index, -1)" />
                                    <UiButton link :icon="'ep:arrow-down'" :disabled="$index === doc.option.column.length - 1" :title="t('down')" :aria-label="t('down')" @click="moveColumn(doc, $index, 1)" />
                                    <UiPopconfirm :title="t('removeConfirm', { name: row.label || row.prop })" :confirm-button-text="t('confirm')"
                                        :cancel-button-text="t('cancel')" @confirm="removeColumnAt(doc, $index)">
                                        <template #reference><UiButton link type="danger" :icon="'ep:delete'" :title="t('removeField')" :aria-label="t('removeField')" /></template>
                                    </UiPopconfirm>
                                </template>
                            </div>
                        </template>
                    </UiTableColumn>
                </UiTable>
            </UiTabPane>

            <UiTabPane v-if="!readonly" :label="t('advancedJson')" name="json">
                <section v-if="activeTab === 'json'">
                    <UiInput v-model="jsonText" type="textarea" :rows="14" spellcheck="false"
                        class="metadata-editor__json" @input="syncJson" />
                    <div v-if="jsonError" class="metadata-editor__error">{{ jsonError }}</div>
                    <div class="metadata-editor__row metadata-editor__row--end">
                        <UiTooltip :content="t('advancedJsonHint')"><UiIcon tabindex="0"><Icon name="ep:question-filled" /></UiIcon></UiTooltip>
                        <UiButton size="small" :icon="'ep:refresh-left'" @click="resetJson">{{ t('jsonReset') }}</UiButton>
                    </div>
                </section>
            </UiTabPane>
        </UiTabs>
        <FieldDialog v-if="fieldIndex !== null" :doc="doc" :index="fieldIndex" :readonly="readonly"
            @apply="applyField" @close="fieldIndex = null" />

        <UiAlert v-if="errors.length" :title="t('problemsTitle')" type="error" :closable="false" show-icon
            class="metadata-editor__problems">
            <ul class="metadata-editor__problem-list">
                <li v-for="(problem, index) in errors" :key="`${problem.code}-${index}`">{{ problemTextOf(problem) }}</li>
            </ul>
        </UiAlert>
        <UiAlert v-if="warnings.length" :title="t('warningsTitle')" type="warning" :closable="false" show-icon
            class="metadata-editor__problems">
            <ul class="metadata-editor__problem-list">
                <li v-for="(problem, index) in warnings" :key="`${problem.code}-${index}`">{{ problemTextOf(problem) }}</li>
            </ul>
        </UiAlert>
    </div>
</template>
<script setup lang="ts">
import { mobile as narrow } from '@zjarlin/ui-ports/host/viewport'
import { UiButton, UiTabs, UiTabPane, UiForm, UiRow, UiCol, UiFormItem, UiInput, UiSelect, UiOption, UiInputNumber, UiSwitch, UiTooltip, UiIcon, UiCheckbox, UiTable, UiTableColumn, UiPopconfirm, UiAlert } from '@zjarlin/ui-overlay'
import type { MetadataTab } from '@zjarlin/runtime-crud/shared'
import { Icon } from '@zjarlin/ui-icon/icon'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import FieldDialog from './FieldDialog.vue'
import { PERMISSION_KEYS, metadataContext, prepareMetadataDraft } from './metadata-assistant.mjs'
import {
    definitionProblems, definitionTextOf, emptyDefinition, moveColumn, normalizeDefinition, parseDefinition,
    removeColumnAt, renameColumnReferences, permissionEnabledOf as isPermissionEnabled, permissionPointOf as defaultPermissionPoint,
    requiredRuleOf, setDefaultTrueFlag, setDocumentId, setFlag, setOptionalNumber, setOptionalText, setPermissionEnabled as writePermissionEnabled,
    setRequired as writeRequired, type DefinitionProblem, type EditorColumn, type EditorDocument
} from './metadata-editor.mjs'
import { messages } from './messages.ts'

/**
 * 资源定义的结构化编辑器：基础信息 / 字段定义 / 高级 JSON 三个页签。
 *
 * 入参是 `definition` **原文**（字符串），出参也是原文：调用方（Avue 表单槽、元数据
 * 弹窗）不需要知道这是一棵树还是一段文本，保存链路完全不变。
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
    /** 查看态保留字段详情入口，禁用编辑，隐藏写操作与 JSON。 */
    readonly?: boolean
    openAssistant?: () => void
    creating?: boolean
}>()
const emit = defineEmits<{
    'update:modelValue': [value: string]
    'update:code': [value: string]
    /** 当前是否有「有改动但还没写回」的 JSON（调用方据此拦保存）。 */
    invalid: [value: boolean]
}>()

const { t, te } = useI18n({ useScope: 'local', messages })

/**
 * 取消勾选前的权限点：再次勾选时原样恢复。
 *
 * 权限点是**按值匹配**的：`system_login_log.read` 在线上是路由权限
 * `GET:/system/login-log/**`。取消再勾选如果直接写缺省值，保存后就是一次静默改权限，
 * 只在角色的授权行里对不上。点错了也要能复原，所以这里记住取消前的那条值。
 */
const permissionBackup = ref<Record<string, string>>({})
/**
 * 由勾选框**自动生成**的权限点：资源编码改变时跟着换前缀。
 *
 * 新建登记时用户可能先勾权限点、后填资源编码；手填/登记里原有的值不在这个集合里，
 * 不会被改前缀。
 */
const generatedPermissions = new Set<string>()

const jsonError = ref('')
/** 新建的空定义在用户动手之前不报「表名/字段为空」：那是骨架，不是错误。 */
const problemsVisible = ref(false)
const activeTab = ref<MetadataTab>('basic')
const fieldIndex = ref<number | null>(null)
const panelTarget = ref<HTMLElement>()
const undo = ref<{ before: string; after: string; backup: Record<string, string>; generated: string[] }>()

const doc = ref<EditorDocument>(emptyDefinition(props.code ?? ''))
/** 最近一次由本组件写回外部的文本：回声与它相同就不重新解析。 */
let lastEmitted = ''
/** 上一次看到的 `props.code`：判断 `doc.code` 是不是「还在跟随外层」。 */
let lastCode = typeof props.code === 'string' ? props.code : ''

const jsonText = ref('')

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
const problems = computed(() =>
    problemsVisible.value ? definitionProblems(doc.value, props.code ?? '') : []
)
const errors = computed(() => problems.value.filter((problem) => problem.severity === 'error'))
const warnings = computed(() => problems.value.filter((problem) => problem.severity === 'warning'))
const invalid = computed(() => jsonError.value !== '')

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
 * 资源编码变化 → 跟着改**自动生成**的权限点前缀。
 *
 * 只动勾选框生成的那几条：登记里原有的值（含路由权限）是管理员/迁移写下的，不跟着猜。
 */
watch(() => doc.value.code, (code) => {
    for (const key of generatedPermissions) {
        doc.value.permissions[key] = defaultPermissionPoint(code, key)
    }
})

/**
 * 文档变化 → 写回原文。
 *
 * `deep: true` 覆盖表格里的行内编辑；`lastEmitted` 让父组件把同一段文本回传时
 * 不触发「解析 → 重设表格」，否则每次敲一个字符都会丢焦点。
 * 不动 `jsonText`：高级 JSON 页签正在被编辑时，重排会跳光标；切到该页签时再刷新。
 */
watch(doc, () => {
    const text = definitionTextOf(doc.value)
    if (undo.value && undo.value.after !== text) undo.value = undefined
    if (text === lastEmitted) {
        return
    }
    lastEmitted = text
    problemsVisible.value = true
    emit('update:modelValue', text)
}, { deep: true })

// 切到高级 JSON 时同步一次表单内容（若上一次输入有语法错，保留用户的原文让他继续修）。
watch(activeTab, (tab) => {
    if (tab === 'json' && jsonError.value === '') {
        jsonText.value = definitionTextOf(doc.value)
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
    undo.value = undefined
    fieldIndex.value = null
    resetPermissionState()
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
        return
    }
    doc.value = normalizeDefinition(parsed.doc, props.code ?? '')
    lastEmitted = definitionTextOf(doc.value)
    // 已有登记带着问题打开时立刻显示（坏定义要看得见）；新建的空骨架等用户动手再检查。
    problemsVisible.value = text.trim() !== ''
    resetJson()
}

function applyField(column: EditorColumn) {
    const index = fieldIndex.value
    if (index === null || props.readonly) return
    const [previous] = doc.value.option.column.splice(index, 1, column)
    if (previous && previous.prop !== column.prop) renameColumnReferences(doc.value, previous.prop, column.prop)
}

function fillDraft(args: unknown) {
    if (props.readonly || (!props.code && !props.creating) || doc.value.code !== props.code) throw new Error(t('aiStale'))
    if (invalid.value || fieldIndex.value !== null) throw new Error(t('aiBusy'))
    const before = definitionTextOf(doc.value)
    const draft = prepareMetadataDraft(before, args, props.creating)
    const backup = { ...permissionBackup.value }
    const generated = [...generatedPermissions]
    doc.value = draft.doc
    if (!props.code) emit('update:code', draft.doc.code)
    for (const [key, enabled] of Object.entries(draft.permissions)) {
        if (permissionChecked(key) !== enabled) togglePermission(key, enabled)
    }
    resetJson()
    if (before !== jsonText.value) undo.value = { before, after: jsonText.value, backup, generated }
    activeTab.value = draft.fields ? 'fields' : 'basic'
    return { saved: false, fields: draft.fields, changed: before !== jsonText.value }
}

function undoFill() {
    const snapshot = undo.value
    if (!snapshot || props.readonly) return
    doc.value = JSON.parse(snapshot.before)
    if (props.creating && props.code !== doc.value.code) emit('update:code', doc.value.code)
    permissionBackup.value = snapshot.backup
    generatedPermissions.clear()
    snapshot.generated.forEach(key => generatedPermissions.add(key))
    undo.value = undefined
    resetJson()
}

defineExpose({ panelTarget, creating: computed(() => props.creating), fillDraft,
    context: () => metadataContext(doc.value), snapshot: () => definitionTextOf(doc.value) })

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

function numberOf(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function permissionLabelOf(key: string): string {
    return t(`permission${key.charAt(0).toUpperCase()}${key.slice(1)}`)
}

/** 登记里这一项权限点的原文（非字符串按「没填」处理，与后端 `optionalText` 同口径）。 */
function permissionTextOf(key: string): string {
    const value = doc.value.permissions?.[key]
    return typeof value === 'string' ? value : ''
}

/** 勾选框状态：非空串 = 提供该操作（与后端 `allowed()` 的第一句同一判据）。 */
function permissionChecked(key: string): boolean {
    return isPermissionEnabled(doc.value.permissions, key)
}

/**
 * 勾选 / 取消一个权限点。
 *
 * - 取消：写空串；**不是自动生成**的原值留进 `permissionBackup`（再次勾选时恢复），
 *   自动生成的那条不暂存 —— 重新勾选按当前资源编码重算，免得编码改了还带着旧前缀；
 * - 勾选：恢复取消前的原值，否则保留字段上已有的值，最后才写缺省
 *   `<资源编码>:<操作>` 并记进 `generatedPermissions`（编码后填时跟着改前缀）。
 */
function togglePermission(key: string, enabled: boolean) {
    if (!enabled) {
        const value = permissionTextOf(key)
        if (value.trim() !== '' && !generatedPermissions.has(key)) {
            permissionBackup.value[key] = value
        }
        generatedPermissions.delete(key)
        writePermissionEnabled(doc.value.permissions, key, false, doc.value.code)
        return
    }
    const previous = permissionBackup.value[key]
    if (previous !== undefined) {
        delete permissionBackup.value[key]
        generatedPermissions.delete(key)
        writePermissionEnabled(doc.value.permissions, key, true, doc.value.code, previous)
        return
    }
    if (permissionTextOf(key).trim() !== '') {
        generatedPermissions.delete(key)
        return
    }
    generatedPermissions.add(key)
    writePermissionEnabled(doc.value.permissions, key, true, doc.value.code)
}

/** 换一份文档（外部原文 / 高级 JSON 写回）时，取消勾选的暂存与「自动生成」标记都作废。 */
function resetPermissionState() {
    permissionBackup.value = {}
    generatedPermissions.clear()
}

/** 诊断码 → 词条：参数由纯逻辑层给，文案只在这里拼，两种语言各一份。 */
function problemTextOf(problem: DefinitionProblem): string {
    const key = 'problem' + problem.code.split('-').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join('')
    if (!te(key)) {
        return problem.code
    }
    return t(key, { index: problem.index ?? '', value: problem.value ?? '', actual: problem.actual ?? '' })
}

/** 高级 JSON 写回：只有合法对象才替换表单文档；语法错误只提示、不丢用户原文。 */
function syncJson() {
    undo.value = undefined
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
    doc.value = normalizeDefinition(parsed.doc, props.code ?? '')
    resetPermissionState()
}

function resetJson() {
    jsonText.value = definitionTextOf(doc.value)
    jsonError.value = ''
}

// 首次装载放在所有状态与函数就绪之后：坏原文的 JSON 页签、错误提示与 invalid 都走同一条路径。
loadFrom(props.modelValue ?? '')

defineOptions({ name: 'RuntimeMetadataEditor' })
</script>
<style scoped>
.metadata-editor {
    container-type: inline-size;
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
.metadata-editor__tabs :deep(.el-tabs__header),
.metadata-editor__tabs :deep(.bui-tabs__header) {
    margin-bottom: 12px;
}
.metadata-editor__assistant:not(:has(.page-agent-panel)) { display: none; }
.metadata-editor__actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
.metadata-editor__actions :deep(.el-button + .el-button) { margin-left: 0; }
@container (min-width: 768px) {
    .metadata-editor__actions { align-self: flex-end; position: relative; top: 4px; height: 0; margin-bottom: -12px; z-index: 2; }
    .metadata-editor__actions + .metadata-editor__tabs :deep(.el-tabs__nav-wrap),
    .metadata-editor__actions + .metadata-editor__tabs :deep(.bui-tabs__header) { padding-right: 310px; }
}
.metadata-editor__fields { --el-table-header-bg-color: var(--el-fill-color-light); }
.metadata-editor__fields :deep(.el-button + .el-button) { margin-left: 6px; }
.metadata-editor__subsection {
    border-top: 1px solid var(--el-border-color-lighter);
    padding-top: 12px;
    margin: 4px 0 10px;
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
.metadata-editor__permissions {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
    gap: 8px 16px;
    margin-top: 2px;
}
.metadata-editor__permission {
    min-width: 0;
}
.metadata-editor__permission-code {
    margin: 0 0 0 24px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    word-break: break-all;
}
.metadata-editor__permission-code--pending {
    opacity: 0.75;
}
.metadata-editor__number {
    width: 100%;
}
.metadata-editor__number :deep(.el-input__inner),
.metadata-editor__number :deep(.bui-input__inner) {
    text-align: left;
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
