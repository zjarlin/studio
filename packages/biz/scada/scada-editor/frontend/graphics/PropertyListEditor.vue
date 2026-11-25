<script setup lang="ts">
import type { PropertyContribution } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs';
import { computed } from 'vue';

// 列表配置编辑器：把 kind === 'list' 的属性渲染成可增删、可上下移的配置项，
// 每项按 itemSchema 递归渲染（列表字段可继续嵌套列表），让控件做到「一切皆配置」。
// 组件只产出新的配置数组，不直接回写文档，交由属性面板统一校验与落盘。

const props = defineProps<{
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

/** 表单控件值按字段类型归一化：数字字段输出数字，布尔输出布尔，其余按字符串。 */
function setFieldFromInput(index: number, field: PropertyContribution, event: Event) {
    const input = event.target as HTMLInputElement | HTMLSelectElement
    if (field.kind === 'boolean') {
        setField(index, field.key, (input as HTMLInputElement).checked)
        return
    }
    if (field.kind === 'number') {
        const text = input.value.trim()
        setField(index, field.key, text === '' ? 0 : Number(text))
        return
    }
    if (field.kind === 'select') {
        setField(
            index,
            field.key,
            field.options?.find((option) => String(option.value) === input.value)?.value ?? input.value
        )
        return
    }
    setField(index, field.key, input.value)
}
</script>

<template>
    <div class="property-list" :data-property-list="property.key">
        <div v-for="(item, index) in items" :key="index" class="property-list__item">
            <header class="property-list__head">
                <strong>{{ itemTitle(item, index) }}</strong>
                <span class="property-list__tools">
                    <button type="button" title="上移" :disabled="disabled || index === 0" @click="moveItem(index, -1)">
                        ↑
                    </button>
                    <button type="button" title="下移" :disabled="disabled || index === items.length - 1"
                        @click="moveItem(index, 1)">
                        ↓
                    </button>
                    <button type="button" title="删除" :disabled="disabled" @click="removeItem(index)">×</button>
                </span>
            </header>
            <label v-for="field in schema" :key="field.key" class="property-list__field">
                <span>{{ field.label }}</span>
                <select v-if="field.kind === 'select'" :value="readField(field, item)" :disabled="disabled"
                    @change="setFieldFromInput(index, field, $event)">
                    <option v-for="option in field.options" :key="String(option.value)" :value="option.value">
                        {{ option.label }}
                    </option>
                </select>
                <input v-else :type="field.kind === 'boolean' ? 'checkbox' : field.kind === 'number' ? 'number' : 'text'
                    " :value="readField(field, item)" :checked="Boolean(readField(field, item))" :disabled="disabled"
                    @change="setFieldFromInput(index, field, $event)" />
                <PropertyListEditor v-if="field.kind === 'list'" :property="field" :value="readField(field, item)"
                    :disabled="disabled" @change="setField(index, field.key, $event)" />
            </label>
        </div>
        <p v-if="!items.length" class="property-list__empty">未配置，沿用默认</p>
        <button type="button" class="property-list__add" :disabled="disabled || items.length >= limit" @click="addItem">
            + 新增一项
        </button>
    </div>
</template>

<style scoped>
.property-list {
    display: grid;
    gap: 6px;
}

.property-list__item {
    border: 1px solid var(--el-border-color, #334155);
    border-radius: 4px;
    display: grid;
    gap: 4px;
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

.property-list__tools button {
    background: transparent;
    border: 1px solid var(--el-border-color, #334155);
    border-radius: 3px;
    color: inherit;
    cursor: pointer;
    line-height: 1;
    padding: 1px 5px;
}

.property-list__tools button:disabled,
.property-list__add:disabled {
    cursor: default;
    opacity: 0.5;
}

.property-list__field {
    display: grid;
    gap: 2px;
}

.property-list__field input,
.property-list__field select {
    min-width: 0;
    width: 100%;
}

.property-list__empty {
    font-size: 12px;
    margin: 0;
    opacity: 0.7;
}

.property-list__add {
    background: transparent;
    border: 1px dashed var(--el-border-color, #334155);
    border-radius: 4px;
    color: inherit;
    cursor: pointer;
    padding: 3px 8px;
}
</style>
