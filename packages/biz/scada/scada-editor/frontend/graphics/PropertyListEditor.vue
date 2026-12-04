<script setup lang="ts">
import type { PropertyContribution } from '@zjarlin/canvas-kernel/plugin/types'
import { ElButton, ElOption, ElSelect, ElSwitch } from 'element-plus'
import { computed } from 'vue'
import IdentifierInput from './IdentifierInput.vue'
import PanelInput from './PanelInput.vue'

// 列表配置编辑器：把 kind === 'list' 的属性渲染成可增删、可上下移的配置项，
// 每项按 itemSchema 递归渲染（列表字段可继续嵌套列表），让控件做到「一切皆配置」。
// 组件只产出新的配置数组，不直接回写文档，交由属性面板统一校验与落盘。

const props = defineProps<{
    source: string
    nodeId: string
    screens?: { code: string; name: string }[]
    property: PropertyContribution
    value?: unknown
    disabled?: boolean
}>()
const emit = defineEmits<{ change: [value: unknown[]] }>()

const DEFAULT_LIMIT = 50

const items = computed<Record<string, unknown>[]>(() =>
    Array.isArray(props.value) ? (props.value as Record<string, unknown>[]) : []
)
const schema = computed<PropertyContribution[]>(() => props.property.itemSchema ?? [])
const limit = computed(() => {
    const declared = Number(props.property.maxItems)
    return Number.isFinite(declared) && declared > 0
        ? Math.min(Math.trunc(declared), DEFAULT_LIMIT)
        : DEFAULT_LIMIT
})
/** 列表项标题字段：优先用声明的 itemLabelKey，否则取第一个文本字段。 */
const labelKey = computed(
    () =>
        props.property.itemLabelKey ||
        schema.value.find((field) => field.kind === 'text')?.key ||
        ''
)

function readField(field: PropertyContribution, item: Record<string, unknown>) {
    const raw = item?.[field.key]
    return raw === undefined ? field.default : raw
}

function itemTitle(item: Record<string, unknown>, index: number) {
    const text = labelKey.value ? String(item?.[labelKey.value] ?? '').trim() : ''
    return text || `第 ${index + 1} 项`
}

/** 新增项按 itemSchema 的默认值生成，保证每一项都是完整可渲染的配置。 */
function blankItem(): Record<string, unknown> {
    const item: Record<string, unknown> = {}
    for (const field of schema.value) {
        if (field.default !== undefined) {
            item[field.key] = Array.isArray(field.default) ? [] : field.default
        }
    }
    return item
}

function commit(next: Record<string, unknown>[]) {
    emit('change', next)
}

function addItem() {
    if (props.disabled || items.value.length >= limit.value) return
    commit([...items.value, blankItem()])
}

function removeItem(index: number) {
    if (props.disabled) return
    const next = [...items.value]
    next.splice(index, 1)
    commit(next)
}

function moveItem(index: number, delta: number) {
    const target = index + delta
    if (props.disabled || target < 0 || target >= items.value.length) return
    const next = [...items.value]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    commit(next)
}

function setField(index: number, key: string, value: unknown) {
    commit(items.value.map((item, current) => (current === index ? { ...item, [key]: value } : item)))
}

/** 文本输入：控件给的是字符串，数字字段转成数字，其余原样。 */
function setTextField(index: number, field: PropertyContribution, value: string) {
    if (field.kind === 'number') {
        const text = value.trim()
        setField(index, field.key, text === '' ? 0 : Number(text))
        return
    }
    setField(index, field.key, value)
}

/** 下拉值要按 schema 里声明的原始类型写回，不能一律变成字符串。 */
function setSelectField(index: number, field: PropertyContribution, value: string | number | boolean | undefined) {
    const option = field.options?.find((entry) => String(entry.value) === String(value))
    setField(index, field.key, option?.value ?? value)
}
</script>

<template>
    <div class="property-list" :data-property-list="property.key">
        <div v-for="(item, index) in items" :key="index" class="property-list__item">
            <header class="property-list__head">
                <strong>{{ itemTitle(item, index) }}</strong>
                <span class="property-list__tools">
                    <ElButton size="small" :disabled="disabled || index === 0" :title="'上移'"
                        :aria-label="'上移第 ' + (index + 1) + ' 项'" @click="moveItem(index, -1)">
                        ↑
                    </ElButton>
                    <ElButton size="small" :disabled="disabled || index === items.length - 1" :title="'下移'"
                        :aria-label="'下移第 ' + (index + 1) + ' 项'" @click="moveItem(index, 1)">
                        ↓
                    </ElButton>
                    <ElButton size="small" type="danger" plain :disabled="disabled" :title="'删除'"
                        :aria-label="'删除第 ' + (index + 1) + ' 项'" @click="removeItem(index)">
                        ×
                    </ElButton>
                </span>
            </header>
            <label v-for="field in schema" :key="field.key" class="property-list__field">
                <span>{{ field.label }}</span>
                <ElSelect v-if="field.optionSource === 'screens'" filterable :disabled="disabled" :aria-label="field.label"
                    :model-value="String(readField(field, item) ?? '')" @change="(value: string) => setField(index, field.key, value)">
                    <ElOption v-for="screen in screens" :key="screen.code" :value="screen.code" :label="screen.name" />
                </ElSelect>
                <ElSelect v-else-if="field.kind === 'select'" size="small" :model-value="readField(field, item) as string"
                    :disabled="disabled" popper-class="scada-select-popper" :aria-label="field.label"
                    @change="(value: string | number | boolean | undefined) => setSelectField(index, field, value)">
                    <ElOption v-for="option in field.options" :key="String(option.value)" :value="option.value"
                        :label="option.label" />
                </ElSelect>
                <template v-else-if="field.kind === 'boolean'">
                    <ElSwitch size="small" :model-value="Boolean(readField(field, item))" :disabled="disabled"
                        :aria-label="field.label"
                        @update:model-value="(value: string | number | boolean) => setField(index, field.key, value === true)" />
                </template>
                <IdentifierInput v-else-if="field.optionSource" :kind="field.optionSource"
                    :source="source" :node-id="nodeId" :label="field.label" :disabled="disabled"
                    :model-value="String(readField(field, item) ?? '')" @change="setField(index, field.key, $event)" />
                <PanelInput v-else-if="field.kind !== 'list'" :type="field.kind === 'number' ? 'number' : 'text'"
                    :model-value="String(readField(field, item) ?? '')" :disabled="disabled"
                    :aria-label="field.label"
                    @change="(value: string) => setTextField(index, field, value)" />
                <PropertyListEditor v-if="field.kind === 'list'" :property="field" :screens="screens" :source="source" :node-id="nodeId"
                    :value="readField(field, item)" :disabled="disabled"
                    @change="setField(index, field.key, $event)" />
            </label>
        </div>
        <p v-if="!items.length" class="property-list__empty">未配置，沿用默认</p>
        <ElButton class="property-list__add" size="small" :disabled="disabled || items.length >= limit" @click="addItem">
            + 新增一项
        </ElButton>
    </div>
</template>

<style scoped>
.property-list {
    display: grid;
    gap: 6px;
    min-width: 0;
}

.property-list__item {
    border: 1px solid var(--el-border-color, #334155);
    border-radius: 4px;
    display: grid;
    gap: 4px;
    min-width: 0;
    padding: 6px;
}

.property-list__head {
    align-items: center;
    display: flex;
    gap: 6px;
    justify-content: space-between;
}

.property-list__tools {
    display: flex;
    gap: 2px;
}

/* el-button 默认 `margin-left: 12px`，三个工具钮并排会把行头顶宽；间距交给 gap。 */
.property-list__tools > .el-button {
    margin-left: 0;
    padding: 1px 6px;
    height: auto;
    line-height: 1.4;
}

.property-list__field {
    display: grid;
    gap: 2px;
    min-width: 0;
    font-size: 12px;
    color: var(--scada-text-dim);
}

.property-list__field .el-select,
.property-list__field .el-input {
    min-width: 0;
    width: 100%;
}

.property-list__empty {
    font-size: 12px;
    margin: 0;
    opacity: 0.7;
}

.property-list__add {
    width: 100%;
}
</style>
