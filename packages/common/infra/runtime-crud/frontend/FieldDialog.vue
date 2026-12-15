<template>
    <el-dialog v-model="visible" append-to-body destroy-on-close align-center width="min(660px, 94vw)"
        :title="adding ? t('addField') : t('columnDetail')" :close-on-click-modal="false" @closed="emit('close')">
        <el-tabs v-model="tab" :before-leave="leaveTab">
            <el-tab-pane name="form" :label="t('displaySettings')">
                <el-form v-if="tab === 'form'" :disabled="readonly" label-position="top" class="max-h-55vh overflow-auto px-1">
                    <div class="grid grid-cols-1 gap-x-4 md:grid-cols-2">
                        <el-form-item :label="t('fieldLabel')">
                            <el-input v-model="draft.label" :placeholder="t('fieldPlaceholder')" />
                        </el-form-item>
                        <el-form-item :label="t('renderType')">
                            <el-select :model-value="draft.type" clearable filterable allow-create default-first-option @update:model-value="setRenderType(draft, $event)">
                                <el-option v-for="type in RENDER_TYPES" :key="type" :label="type" :value="type" />
                            </el-select>
                        </el-form-item>
                        <el-form-item v-for="key in dimensions" :key="key" :label="t(key)">
                            <el-input-number class="!w-full" :model-value="numberOf(draft[key])" controls-position="right"
                                :min="key === 'span' ? 1 : 0" :max="key === 'span' ? 24 : undefined"
                                @update:model-value="setOptionalNumber(draft, key, $event)" />
                        </el-form-item>
                    </div>
                    <div class="flex flex-wrap gap-x-5 gap-y-1 mb-3">
                        <el-checkbox class="!mr-0" :model-value="draft.hide !== true" @change="setFlag(draft, 'hide', !$event)">{{ t('rowVisible') }}</el-checkbox>
                        <el-checkbox v-for="key in displays" :key="key" class="!mr-0" :model-value="draft[key] !== false"
                            @change="setDefaultTrueFlag(draft, key, $event === true)">{{ t(key) }}</el-checkbox>
                        <el-checkbox class="!mr-0" :model-value="draft.search === true"
                            @change="setFlag(draft, 'search', $event === true)">{{ t('searchable') }}</el-checkbox>
                        <el-checkbox class="!mr-0" :model-value="rule.enabled" @change="toggleRequired($event === true)">{{ t('required') }}</el-checkbox>
                    </div>
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-x-4">
                        <el-form-item v-if="rule.enabled" :label="t('requiredMessage')">
                            <el-input :model-value="rule.message" @update:model-value="setRequiredMessage(draft, $event)" />
                        </el-form-item>
                        <el-form-item v-if="rule.enabled" :label="t('requiredTrigger')">
                            <el-select :model-value="rule.trigger" @update:model-value="setRequiredTrigger(draft, $event)">
                                <el-option :label="t('triggerBlur')" value="blur" />
                                <el-option :label="t('triggerChange')" value="change" />
                            </el-select>
                        </el-form-item>
                        <el-form-item v-if="draft.search" :label="t('searchOperator')">
                            <el-select :model-value="draft.searchOperator ?? ''" :empty-values="[null, undefined]"
                                @update:model-value="setOptionalText(draft, 'searchOperator', $event)">
                                <el-option v-for="operator in SEARCH_OPERATORS" :key="operator"
                                    :label="t(operatorLabels[operator] || operator)" :value="operator" />
                            </el-select>
                        </el-form-item>
                    </div>
                    <div class="font-semibold mb-3 text-sm">{{ t('mapping') }}</div>
                    <div class="grid grid-cols-1 gap-x-3 md:grid-cols-3">
                        <el-form-item :label="t('fieldKey')" required>
                            <el-input :model-value="draft.prop" @update:model-value="renameColumnProp(draft, $event)" />
                        </el-form-item>
                        <el-form-item :label="t('storageColumn')">
                            <el-input :model-value="draft.storage.column" :placeholder="draft.prop"
                                @update:model-value="setStorageText(draft, 'column', $event)" />
                        </el-form-item>
                        <el-form-item :label="t('storageType')">
                            <el-select :model-value="draft.storage.type" @update:model-value="setStorageText(draft, 'type', $event)">
                                <el-option v-for="type in STORAGE_TYPES" :key="type" :label="type" :value="type" />
                            </el-select>
                        </el-form-item>
                    </div>
                </el-form>
            </el-tab-pane>
            <el-tab-pane v-if="!readonly" :label="t('columnJson')" name="json">
                <el-input v-if="tab === 'json'" v-model="text" type="textarea" :rows="12" spellcheck="false"
                    :aria-label="t('columnJson')" @input="error = ''" />
                <el-button text @click="resetJson">{{ t('jsonReset') }}</el-button>
            </el-tab-pane>
        </el-tabs>
        <el-alert v-if="error" type="error" :title="error" :closable="false" show-icon />
        <template #footer>
            <el-button @click="visible = false">{{ t('cancel') }}</el-button>
            <el-button v-if="!readonly" type="primary" @click="apply">{{ t('apply') }}</el-button>
        </template>
    </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { messages } from './messages.ts'
import {
    RENDER_TYPES, SEARCH_OPERATORS, STORAGE_TYPES, definitionProblems, isPlainObject, normalizeDefinition,
    parseDefinition, renameColumnProp, requiredRuleOf, setDefaultTrueFlag, setFlag, setOptionalNumber,
    setOptionalText, setRenderType, setRequired, setRequiredMessage, setRequiredTrigger, setStorageText,
    type EditorColumn, type EditorDocument
} from './metadata-editor.mjs'

const props = defineProps<{ doc: EditorDocument; index: number; readonly?: boolean }>()
const emit = defineEmits<{ close: []; apply: [column: EditorColumn] }>()
const { t } = useI18n({ useScope: 'local', messages })
const visible = ref(true)
const adding = props.index === props.doc.option.column.length
const draft = ref<EditorColumn>(adding ? { prop: '', label: '', type: 'input', storage: { type: 'string' } }
    : JSON.parse(JSON.stringify(props.doc.option.column[props.index])))
const rule = computed(() => requiredRuleOf(draft.value))
const dimensions = ['width', 'span'] as const
const displays = ['addDisplay', 'editDisplay'] as const
const operatorLabels: Record<string, string> = { '': 'operatorEq', like: 'operatorLike', gte: 'operatorGte', lte: 'operatorLte', in: 'operatorIn' }
const tab = ref('form')
const text = ref('')
const error = ref('')

function numberOf(value: unknown) {
    return typeof value === 'number' ? value : undefined
}

function toggleRequired(enabled: boolean) {
    const column = draft.value
    setRequired(column, enabled, { message: `${column.label || column.prop}${t('required')}` })
}

function resetJson() {
    text.value = JSON.stringify(draft.value, null, 2)
    error.value = ''
}

function readJson() {
    const { doc } = parseDefinition(text.value)
    if (!doc || typeof doc.prop !== 'string' || (doc.storage !== undefined && !isPlainObject(doc.storage))) {
        error.value = t('jsonInvalid')
        return false
    }
    draft.value = normalizeDefinition({ option: { column: [doc] } }).option.column[0]
    error.value = ''
    return true
}

function leaveTab(next: string | number, previous: string | number) {
    if (next === 'json') {
        resetJson()
    }
    return previous !== 'json' || readJson()
}

function apply() {
    if (props.readonly || (tab.value === 'json' && !readJson())) {
        return
    }
    // 放在末尾校验，重复标识或列名的错误就一定指向正在编辑的字段。
    const column = props.doc.option.column.filter((_, index) => index !== props.index)
    column.push(draft.value)
    const problems = definitionProblems({ ...props.doc, option: { ...props.doc.option, column } })
    if (problems.some(item => item.severity === 'error' && item.index === column.length)) {
        error.value = t('invalidField')
        return
    }
    emit('apply', draft.value)
    visible.value = false
}
</script>
