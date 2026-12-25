<template>
    <div v-if="!group && groups.length > 1" class="schema-groups">
        <section v-for="item in groups" :key="item" class="schema-group">
            <UiCollapse v-if="item === 'command' || item === 'advanced'">
                <UiCollapseItem :title="groupTitle(item)" :name="item">
                    <SchemaFields :sample="sample" :schema="schema" :group="item" :model-value="modelValue"
                        :show-errors="showErrors" @update:model-value="emit('update:modelValue', $event)"
                        @validity="groupValid[item] = $event" @draft="emit('draft')" />
                </UiCollapseItem>
            </UiCollapse>
            <template v-else>
                <div class="schema-group-title">{{ groupTitle(item) }}</div>
                <SchemaFields :sample="sample" :schema="schema" :group="item" :model-value="modelValue"
                    :show-errors="showErrors" @update:model-value="emit('update:modelValue', $event)"
                    @validity="groupValid[item] = $event" @draft="emit('draft')" />
            </template>
        </section>
    </div>
    <div v-else class="schema-fields">
        <div v-for="(field, key) in visibleEntries" :key="key" class="schema-field" :class="{
            'schema-field--group': ['object', 'array'].includes(field.type || '')
        }">
            <UiFormItem :label="label(String(key), field)" :required="schema.required?.includes(String(key))"
                :error="error(String(key))">
                <template #label>
                    <span>{{ label(String(key), field) }}</span>
                    <UiTooltip v-if="field.description" :content="field.description" :visible="helpKey === String(key)"
                        :show-after="150" :hide-after="0" placement="top" :popper-style="{ maxWidth: '320px' }">
                        <button type="button" class="schema-help"
                            :aria-label="t('iotIngestion.help', { label: label(String(key), field) })"
                            @mouseenter="helpKey = String(key)" @mouseleave="helpKey = ''"
                            @focus="helpKey = String(key)" @blur="helpKey = ''" @click="helpKey = String(key)"
                            @keydown.esc="helpKey = ''">
                            ?
                        </button>
                    </UiTooltip>
                </template>
                <SchemaInput :sample="sample" :schema="field" :required="schema.required?.includes(String(key))"
                    :field-key="String(key)" :model-value="modelValue[key]" :label="label(String(key), field)"
                    :show-errors="showErrors" @update:model-value="set(String(key), $event)"
                    @validity="invalid[String(key)] = !$event" @draft="emit('draft')" />
            </UiFormItem>
        </div>
    </div>
</template>
<script setup lang="ts">
import { UiFormItem, UiTooltip, UiCollapse, UiCollapseItem } from '@zjarlin/ui-overlay'
import { computed, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { schemaIssues, type SchemaValue } from './schema.ts'
import type { JsonSchema } from './types.ts'
// 与 SchemaInput 互为递归组件，保留这一处有意循环。
import SchemaInput from './SchemaInput.vue'

const props = defineProps<{
    schema: JsonSchema
    sample?: unknown
    modelValue: SchemaValue
    showErrors?: boolean
    group?: string
}>()
const emit = defineEmits<{
    'update:modelValue': [value: SchemaValue]
    validity: [valid: boolean]
    draft: []
}>()
const { t } = useI18n()
const GROUP_ORDER = ['connection', 'decode', 'mapping', 'advanced', 'command']
const helpKey = ref('')
const invalid = reactive<Record<string, boolean>>({})
const groupValid = reactive<Record<string, boolean>>({})
const touched = reactive<Record<string, boolean>>({})
const issues = computed(() => schemaIssues(props.schema, props.modelValue))
const groups = computed(() => {
    if (props.group) return []
    const present = new Set(
        Object.values(props.schema.properties || {}).map((field) => field['x-group'] || 'connection')
    )
    return GROUP_ORDER.filter((item) => present.has(item))
})
// 必须返回对象：模板用 v-for="(field, key) in visibleEntries" 取值，若传 entries 数组，
// field 会变成 [key, schema] 键值对、key 变成数组下标 0/1/2，标签和控件类型都会错。
const visibleEntries = computed<Record<string, JsonSchema>>(() =>
    Object.fromEntries(
        Object.entries(props.schema.properties || {}).filter(([, field]) =>
            props.group ? (field['x-group'] || 'connection') === props.group : true
        )
    )
)
const label = (key: string, field: JsonSchema) => field.title || key
const groupTitle = (key: string) => t(`iotIngestion.groups.${key}`)
function error(key: string) {
    if (!props.showErrors && !touched[key]) return ''
    // schemaIssues 对嵌套字段返回 out.inner 形式的路径；只匹配顶层键会让对象/数组分组
    // 里的必填错误完全没有标红，父级表单项也需要汇总展示。
    const issue = issues.value.find(
        (item) => item.path === key || item.path.startsWith(`${key}.`)
    )
    return issue ? t(`iotIngestion.errors.${issue.code}`, { limit: issue.limit ?? '' }) : ''
}
function set(key: string, value: unknown) {
    touched[key] = true
    const next = { ...props.modelValue }
    if (value === undefined) delete next[key]
    else
        Object.defineProperty(next, key, {
            value,
            enumerable: true,
            configurable: true,
            writable: true
        })
    emit('update:modelValue', next)
}
watch(
    () => props.schema,
    () => {
        for (const key of Object.keys(invalid)) delete invalid[key]
        for (const key of Object.keys(touched)) delete touched[key]
        for (const key of Object.keys(groupValid)) delete groupValid[key]
    }
)
watch(
    () =>
        issues.value.length === 0 &&
        !Object.values(invalid).some(Boolean) &&
        !Object.values(groupValid).some((valid) => !valid),
    (valid) => emit('validity', valid),
    { immediate: true }
)
</script>
<style scoped>
.schema-groups {
    display: grid;
    gap: 12px;
}

.schema-group-title {
    font-size: 13px;
    font-weight: 500;
    color: var(--el-text-color-primary);
    padding-bottom: 6px;
    border-bottom: 1px solid var(--el-border-color-lighter);
}

.schema-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
    gap: 4px 20px;
    width: 100%;
}

.schema-field {
    min-width: 0;
}

.schema-field--group {
    grid-column: 1 / -1;
}

.schema-field :deep(.el-form-item) {
    display: block;
    margin-bottom: 18px;
}

.schema-field :deep(.el-form-item__label) {
    float: none;
    height: auto;
    width: auto;
    line-height: 24px;
    justify-content: flex-start;
}

.schema-field :deep(.el-form-item__content) {
    margin-left: 0;
    display: block;
}

.schema-help {
    border: 1px solid var(--el-border-color);
    border-radius: 50%;
    padding: 0;
    width: 16px;
    height: 16px;
    margin-left: 6px;
    color: var(--el-text-color-secondary);
    background: var(--el-fill-color-light);
    cursor: help;
    line-height: 14px;
}

.schema-help:focus-visible {
    outline: 2px solid var(--el-color-primary);
    outline-offset: 2px;
}
</style>
