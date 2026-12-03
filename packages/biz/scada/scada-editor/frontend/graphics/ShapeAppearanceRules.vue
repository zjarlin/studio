<script setup lang="ts">
import { APPEARANCE_OPERATORS, type AppearanceRule } from '@scada-kernel/graphics/scene.mjs'
import { ElButton, ElOption, ElSelect, ElSwitch } from 'element-plus'
import PanelInput from './PanelInput.vue'

// 属性变化规则：按顺序匹配已绑定变量的读数，命中后改填充/描边或隐藏。
// 只发新数组，合并进 shape 的工作由属性面板负责（同一份规则只在一处编辑）。
const props = defineProps<{
    rules?: AppearanceRule[]
    editing: boolean
    t: (key: string) => string
}>()

const emit = defineEmits<{
    update: [rules: AppearanceRule[]]
}>()

const MAX_RULES = 16
const current = () => props.rules ?? []

function commit(next: AppearanceRule[]) {
    if (!props.editing) return
    emit('update', next)
}

function add() {
    commit([...current(), { operator: 'gte', value: 0, fill: '#ef4444' }])
}

function remove(index: number) {
    commit(current().filter((_, position) => position !== index))
}

function patch(index: number, changes: Partial<AppearanceRule>) {
    commit(
        current().map((rule, position) => {
            if (position !== index) return rule
            const next = { ...rule, ...changes }
            // 区间上限必须大于下限，否则规则永远不会命中，且保存时会被校验拒绝。
            if (next.operator === 'between') {
                next.value2 = Math.max(next.value2 ?? next.value + 1, next.value + 1)
            }
            return next
        })
    )
}

/** 颜色留空表示「不改这一项」，因此删除字段而不是写空串。 */
function effect(index: number, key: 'fill' | 'stroke', value: string) {
    const text = (value ?? '').trim()
    const rule = { ...current()[index] }
    if (text) {
        rule[key] = text
    } else {
        delete rule[key]
    }
    patch(index, rule)
}

function setOperator(index: number, value: string | number | boolean | undefined) {
    if (typeof value === 'string') patch(index, { operator: value as AppearanceRule['operator'] })
}
</script>

<template>
    <section class="appearance-rules">
        <div class="appearance-heading">
            <strong>{{ t('shapes.appearanceRules') }}</strong>
            <ElButton size="small" type="primary" :disabled="!editing || current().length >= MAX_RULES" @click="add">
                {{ t('shapes.addAppearanceRule') }}
            </ElButton>
        </div>
        <p class="appearance-hint">{{ t('shapes.appearanceHint') }}</p>
        <div v-for="(rule, index) in current()" :key="index" class="appearance-rule">
            <ElSelect class="appearance-rule__operator" size="small" :model-value="rule.operator" :disabled="!editing"
                :aria-label="t('shapes.operator')" popper-class="scada-select-popper"
                @change="(value: string | number | boolean | undefined) => setOperator(index, value)">
                <ElOption v-for="operator in APPEARANCE_OPERATORS" :key="operator" :value="operator"
                    :label="t('shapes.operator_' + operator)" />
            </ElSelect>
            <PanelInput type="number" step="any" :model-value="String(rule.value)" :disabled="!editing"
                :aria-label="t('shapes.threshold')"
                @change="(value: string) => patch(index, { value: Number(value) })" />
            <PanelInput v-if="rule.operator === 'between'" type="number" step="any"
                :model-value="String(rule.value2 ?? '')" :disabled="!editing"
                :aria-label="t('shapes.thresholdEnd')"
                @change="(value: string) => patch(index, { value2: Number(value) })" />
            <label>
                {{ t('shapes.fill') }}
                <PanelInput :model-value="rule.fill ?? ''" :disabled="!editing" placeholder="#ef4444"
                    @change="(value: string) => effect(index, 'fill', value)" />
            </label>
            <label>
                {{ t('shapes.stroke') }}
                <PanelInput :model-value="rule.stroke ?? ''" :disabled="!editing" placeholder="#ffffff / none"
                    @change="(value: string) => effect(index, 'stroke', value)" />
            </label>
            <label class="appearance-toggle">
                <ElSwitch size="small" :model-value="rule.hidden === true" :disabled="!editing"
                    :aria-label="t('shapes.hidden')"
                    @update:model-value="(value: string | number | boolean) => patch(index, { hidden: value === true })" />
                {{ t('shapes.hidden') }}
            </label>
            <ElButton size="small" type="danger" plain :disabled="!editing" @click="remove(index)">
                {{ t('remove') }}
            </ElButton>
        </div>
    </section>
</template>

<style scoped>
.appearance-rules {
    display: grid;
    gap: 8px;
}

.appearance-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.appearance-hint {
    margin: 0;
    color: var(--scada-text-dim);
    font-size: 12px;
}

/* 两列：判据与阈值第一行，颜色第二行，开关与删除第三行。
   `minmax(0, 1fr)` 是必须的：默认 `auto` 会被 el-select 的固定宽度撑出横向滚动。 */
.appearance-rule {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    padding: 8px;
    border: 1px solid var(--scada-track);
}

.appearance-rule > * {
    min-width: 0;
}

.appearance-rule > label {
    display: grid;
    gap: 4px;
    font-size: 12px;
    color: var(--scada-text-dim);
}

/* 开关行要横向排（标签 + 文字），选择器带上父级才压得住上面那条 `> label`。 */
.appearance-rule > label.appearance-toggle {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 6px;
}
</style>
