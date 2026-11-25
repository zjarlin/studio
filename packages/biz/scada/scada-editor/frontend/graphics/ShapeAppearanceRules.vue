<script setup lang="ts">
import { APPEARANCE_OPERATORS, type AppearanceRule } from '@scada-kernel/graphics/scene.mjs';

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
function effect(index: number, key: 'fill' | 'stroke', event: Event) {
    const value = (event.target as HTMLInputElement).value.trim()
    const rule = { ...current()[index] }
    if (value) {
        rule[key] = value
    } else {
        delete rule[key]
    }
    patch(index, rule)
}
</script>

<template>
    <section class="appearance-rules">
        <div class="appearance-heading">
            <strong>{{ t('shapes.appearanceRules') }}</strong>
            <button type="button" :disabled="!editing || current().length >= MAX_RULES" @click="add">
                {{ t('shapes.addAppearanceRule') }}
            </button>
        </div>
        <p class="appearance-hint">{{ t('shapes.appearanceHint') }}</p>
        <div v-for="(rule, index) in current()" :key="index" class="appearance-rule">
            <select :value="rule.operator" :disabled="!editing" :aria-label="t('shapes.operator')"
                @change="patch(index, { operator: ($event.target as HTMLSelectElement).value as AppearanceRule['operator'] })">
                <option v-for="operator in APPEARANCE_OPERATORS" :key="operator" :value="operator">
                    {{ t('shapes.operator_' + operator) }}
                </option>
            </select>
            <input type="number" step="any" :value="rule.value" :disabled="!editing" :aria-label="t('shapes.threshold')"
                @change="patch(index, { value: Number(($event.target as HTMLInputElement).value) })" />
            <input v-if="rule.operator === 'between'" type="number" step="any" :value="rule.value2" :disabled="!editing"
                :aria-label="t('shapes.thresholdEnd')"
                @change="patch(index, { value2: Number(($event.target as HTMLInputElement).value) })" />
            <label>
                {{ t('shapes.fill') }}
                <input :value="rule.fill ?? ''" :disabled="!editing" placeholder="#ef4444"
                    @change="effect(index, 'fill', $event)" />
            </label>
            <label>
                {{ t('shapes.stroke') }}
                <input :value="rule.stroke ?? ''" :disabled="!editing" placeholder="#ffffff / none"
                    @change="effect(index, 'stroke', $event)" />
            </label>
            <label class="appearance-toggle">
                <input type="checkbox" :checked="rule.hidden === true" :disabled="!editing"
                    @change="patch(index, { hidden: ($event.target as HTMLInputElement).checked })" />
                {{ t('shapes.hidden') }}
            </label>
            <button type="button" :disabled="!editing" @click="remove(index)">
                {{ t('remove') }}
            </button>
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

.appearance-rule {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
    padding: 8px;
    border: 1px solid var(--scada-track);
}

.appearance-rule>label {
    display: grid;
    gap: 4px;
}

.appearance-toggle {
    display: flex;
    align-items: center;
}
</style>
