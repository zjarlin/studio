<template>
    <div class="schema-input">
        <UiSelect v-if="schema.enum" :model-value="scalar" clearable :aria-label="label"
            :placeholder="t(required ? 'iotIngestion.required' : 'iotIngestion.optional')"
            @update:model-value="update($event === '' ? undefined : $event)">
            <UiOption v-for="option in enumOptions" :key="String(option)" :label="String(option)" :value="option" />
        </UiSelect>
        <UiSwitch v-else-if="schema.type === 'boolean'" :model-value="modelValue === true" :aria-label="label"
            @update:model-value="update" />
        <UiInputNumber v-else-if="['integer', 'number'].includes(schema.type || '')" :model-value="numeric"
            :precision="schema.type === 'integer' ? 0 : undefined" :min="schema.minimum" :max="schema.maximum"
            :controls="false" :aria-label="label"
            :placeholder="t(required ? 'iotIngestion.required' : 'iotIngestion.optional')"
            @update:model-value="update" />
        <RangeMappingEditor v-else-if="schema['x-editor'] === 'range-map'" :model-value="modelValue"
            :titles="itemTitles" @update:model-value="update" @draft="emit('draft')" />
        <div v-else-if="schema.type === 'array'" class="schema-list">
            <div v-for="(value, index) in rows" :key="rowKeys[index]" class="schema-row">
                <span class="row-number">{{ index + 1 }}</span>
                <SchemaInput :sample="sample" :schema="itemSchema" :model-value="value" :label="`${label} ${index + 1}`"
                    :show-errors="showErrors" @update:model-value="setRow(index, $event)"
                    @validity="rowInvalid[index] = !$event" @draft="emit('draft')" />
                <UiButton type="danger" text :aria-label="t('iotIngestion.removeRow', { number: index + 1 })"
                    @click="removeRow(index)">{{ t('iotIngestion.remove') }}</UiButton>
            </div>
            <UiButton size="small" plain :disabled="schema.maxItems !== undefined && rows.length >= schema.maxItems"
                @click="addRow">{{ t('iotIngestion.addRow') }}</UiButton>
        </div>
        <SchemaFields :sample="sample" v-else-if="schema.type === 'object' && schema.properties" :schema="schema"
            :model-value="objectValue" :show-errors="showErrors" @update:model-value="update"
            @validity="nestedValid = $event" @draft="emit('draft')" />
        <JsonFieldInput v-else-if="schema.type === 'object'" :model-value="modelValue" :label="label"
            @update:model-value="update" @validity="nestedValid = $event" @draft="emit('draft')" />
        <UiInput v-else :model-value="String(modelValue ?? '')" :type="secret ? 'password' : 'text'"
            :show-password="secret" :aria-label="label"
            :placeholder="t(required ? 'iotIngestion.required' : 'iotIngestion.optional')" :maxlength="schema.maxLength"
            clearable @update:model-value="update" />
        <span v-if="showErrors && scalarError" class="field-error" role="alert">{{ scalarError }}</span>
        <SamplePathPicker v-if="schema['x-editor'] === 'path-picker' && sample !== undefined" :sample="sample"
            :base-path="schema['x-path-base']" :model-value="typeof modelValue === 'string' ? modelValue : ''"
            @update:model-value="update" />
    </div>
</template>
<script setup lang="ts">
import { UiSelect, UiOption, UiSwitch, UiInputNumber, UiButton, UiInput } from '@zjarlin/ui-overlay'
import { useMessageBox } from '@zjarlin/ui-ports/host/message'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import RangeMappingEditor from './RangeMappingEditor.vue'
import SamplePathPicker from './SamplePathPicker.vue'
import { inferredSchema, isRecord, schemaDefaults, schemaIssues } from './schema.ts'
import type { JsonSchema } from './types.ts'
// 对象 schema 需要双向递归渲染；Vue SFC 异步组件解析支持这组有意的递归引用。
import JsonFieldInput from './JsonFieldInput.vue'
import SchemaFields from './SchemaFields.vue'
const props = defineProps<{
    schema: JsonSchema
    sample?: unknown
    modelValue?: unknown
    label: string
    fieldKey?: string
    showErrors?: boolean
    required?: boolean
}>()
const emit = defineEmits<{
    'update:modelValue': [value: unknown]
    validity: [valid: boolean]
    draft: []
}>()
const { t } = useI18n()
const itemTitles = computed<Record<string, string>>(() =>
    Object.fromEntries(
        Object.entries(props.schema.items?.properties || {}).map(([key, child]) => [
            key,
            child.title || key
        ])
    )
)
const nestedValid = ref(true)
const rowInvalid = ref<boolean[]>([])
const rowKeys = ref<string[]>([])
const rows = computed(() => (Array.isArray(props.modelValue) ? props.modelValue : []))
const inferredItem = ref<JsonSchema>(rows.value.length ? inferredSchema(rows.value[0]) : { type: 'string' })
const itemSchema = computed(() => props.schema.items || inferredItem.value)
const objectValue = computed(() => (isRecord(props.modelValue) ? props.modelValue : {}))
const scalar = computed(() =>
    ['string', 'number', 'boolean'].includes(typeof props.modelValue)
        ? (props.modelValue as string | number | boolean)
        : undefined
)
const enumOptions = computed(() =>
    (props.schema.enum || []).filter((value): value is string | number | boolean =>
        ['string', 'number', 'boolean'].includes(typeof value)
    )
)
const numeric = computed(() =>
    typeof props.modelValue === 'number' ? props.modelValue : undefined
)
const secret = computed(
    () =>
        props.schema.writeOnly ||
        props.schema.format === 'password' ||
        /password|secret|token/i.test(props.fieldKey || '')
)
const issues = computed(() => schemaIssues(props.schema, props.modelValue))
const scalarError = computed(() => {
    const issue = issues.value.find((item) => !item.path)
    return issue ? t(`iotIngestion.errors.${issue.code}`, { limit: issue.limit ?? '' }) : ''
})
function update(value: unknown) {
    emit('draft')
    emit('update:modelValue', value)
}
function setRow(index: number, value: unknown) {
    const next = [...rows.value]
    next[index] = value
    update(next)
}
function addRow() {
    const item = itemSchema.value
    const value =
        item.default ??
        (item.type === 'object'
            ? schemaDefaults(item)
            : item.type === 'boolean'
                ? false
                : item.type === 'array'
                    ? []
                    : item.type === 'string'
                        ? ''
                        : undefined)
    rowKeys.value.push(crypto.randomUUID())
    update([...rows.value, value])
}
async function removeRow(index: number) {
    try {
        await useMessageBox().confirm(t('iotIngestion.removeConfirm'), t('iotIngestion.removeTitle'))
    } catch {
        return
    }
    rowKeys.value.splice(index, 1)
    rowInvalid.value.splice(index, 1)
    update(rows.value.filter((_, row) => row !== index))
}
watch(
    () => rows.value.length,
    (length) => {
        while (rowKeys.value.length < length) rowKeys.value.push(crypto.randomUUID())
        rowKeys.value.length = length
        rowInvalid.value.length = length
    },
    { immediate: true }
)
watch(
    () => props.schema,
    () => {
        nestedValid.value = true
        rowInvalid.value = []
        inferredItem.value = rows.value.length ? inferredSchema(rows.value[0]) : { type: 'string' }
    }
)
watch(
    () =>
        !issues.value.length &&
        ((props.schema.properties && props.modelValue === undefined) || nestedValid.value) &&
        !rowInvalid.value.some(Boolean),
    (valid) => emit('validity', valid),
    { immediate: true }
)
</script>
<style scoped>
.schema-input {
    width: 100%;
    min-width: 0;
}
.schema-input :deep(.el-select),
.schema-input :deep(.el-input-number) {
    width: 100%;
}
.schema-list {
    display: grid;
    gap: 10px;
    padding: 12px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
}
.schema-list>.el-button {
    justify-self: start;
}
.schema-row {
    display: grid;
    grid-template-columns: 22px minmax(0, 1fr) auto;
    gap: 8px;
    align-items: start;
}
.row-number {
    padding-top: 4px;
    color: var(--el-text-color-secondary);
}
.field-error {
    color: var(--el-color-danger);
    font-size: 12px;
}
</style>
