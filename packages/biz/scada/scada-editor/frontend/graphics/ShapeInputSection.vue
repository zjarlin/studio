<script setup lang="ts">
import type { ShapeInput } from '@scada-kernel/graphics/input.mjs';

// 交互输入：运行态点击文本/形状时弹出的受控输入，真实写入目标仍取自 binding。
// 组件只描述输入控件与安全区，不做写入也不认识设备协议。
const props = defineProps<{
    input?: ShapeInput
    /** 是否已绑定位号或点位：没有绑定就没有可写入的目标，输入整段禁用。 */
    bound: boolean
    editing: boolean
    t: (key: string) => string
}>()

const emit = defineEmits<{
    update: [input: ShapeInput | undefined]
}>()

const DEFAULT_INPUT: ShapeInput = {
    mode: 'value',
    valueType: 'number',
    direction: 'horizontal',
    minimum: 0,
    maximum: 100,
    step: 1,
    safeMinimum: 0,
    safeMaximum: 100,
    travel: 240,
    priority: 0,
    confirm: true
}

function setEnabled(enabled: boolean) {
    if (!props.editing) return
    emit('update', enabled ? (props.input ?? { ...DEFAULT_INPUT }) : undefined)
}

function commit(patch: Partial<ShapeInput>) {
    if (!props.input || !props.editing) return
    const next = { ...props.input, ...patch }
    if (next.valueType !== 'number') {
        // 非数值类型没有量程与步长，继续留着会在下次切回数值时变成隐式配置。
        next.mode = 'value'
        delete next.minimum
        delete next.maximum
        delete next.step
        delete next.safeMinimum
        delete next.safeMaximum
    }
    emit('update', next)
}

function number(key: keyof ShapeInput, event: Event) {
    commit({ [key]: Number((event.target as HTMLInputElement).value) })
}
</script>

<template>
    <section class="shape-input">
        <strong>{{ t('shapes.inputTitle') }}</strong>
        <label class="shape-toggle">
            <input type="checkbox" :checked="Boolean(input)" :disabled="!editing || !bound"
                @change="setEnabled(($event.target as HTMLInputElement).checked)" />
            {{ t('shapes.inputEnabled') }}
        </label>
        <p class="shape-hint">{{ t('shapes.inputHint') }}</p>
        <template v-if="input">
            <label>
                {{ t('shapes.inputMode') }}
                <select :value="input.mode" :disabled="!editing"
                    @change="commit({ mode: ($event.target as HTMLSelectElement).value as ShapeInput['mode'] })">
                    <option value="value">{{ t('shapes.inputMode_value') }}</option>
                    <option value="slider" :disabled="input.valueType !== 'number'">{{ t('shapes.inputMode_slider') }}
                    </option>
                </select>
            </label>
            <label>
                {{ t('shapes.inputValueType') }}
                <select :value="input.valueType" :disabled="!editing"
                    @change="commit({ valueType: ($event.target as HTMLSelectElement).value as ShapeInput['valueType'] })">
                    <option value="number">{{ t('shapes.inputType_number') }}</option>
                    <option value="boolean">{{ t('shapes.inputType_boolean') }}</option>
                    <option value="string">{{ t('shapes.inputType_string') }}</option>
                </select>
            </label>
            <template v-if="input.valueType === 'number'">
                <label>{{ t('shapes.inputMinimum') }}<input type="number" :value="input.minimum" :disabled="!editing"
                        @change="number('minimum', $event)" /></label>
                <label>{{ t('shapes.inputMaximum') }}<input type="number" :value="input.maximum" :disabled="!editing"
                        @change="number('maximum', $event)" /></label>
                <label>{{ t('shapes.inputStep') }}<input type="number" min="0.000001" :value="input.step"
                        :disabled="!editing" @change="number('step', $event)" /></label>
                <label>{{ t('shapes.inputSafeMinimum') }}<input type="number" :value="input.safeMinimum"
                        :disabled="!editing" @change="number('safeMinimum', $event)" /></label>
                <label>{{ t('shapes.inputSafeMaximum') }}<input type="number" :value="input.safeMaximum"
                        :disabled="!editing" @change="number('safeMaximum', $event)" /></label>
            </template>
            <template v-if="input.mode === 'slider'">
                <label>
                    {{ t('shapes.inputDirection') }}
                    <select :value="input.direction" :disabled="!editing"
                        @change="commit({ direction: ($event.target as HTMLSelectElement).value as ShapeInput['direction'] })">
                        <option value="horizontal">{{ t('shapes.inputDirection_horizontal') }}</option>
                        <option value="vertical">{{ t('shapes.inputDirection_vertical') }}</option>
                    </select>
                </label>
                <label>{{ t('shapes.inputTravel') }}<input type="number" min="80" max="1000" :value="input.travel"
                        :disabled="!editing" @change="number('travel', $event)" /></label>
            </template>
            <label>{{ t('shapes.inputPriority') }}<input type="number" min="0" max="255" :value="input.priority"
                    :disabled="!editing" @change="number('priority', $event)" /></label>
            <label class="shape-toggle">
                <input type="checkbox" :checked="input.confirm" :disabled="!editing"
                    @change="commit({ confirm: ($event.target as HTMLInputElement).checked })" />
                {{ t('shapes.inputConfirm') }}
            </label>
        </template>
    </section>
</template>

<style scoped>
.shape-input {
    display: grid;
    gap: 8px;
}

.shape-input>label {
    display: grid;
    gap: 4px;
}

.shape-hint {
    margin: 0;
    color: var(--scada-text-dim);
    font-size: 12px;
}

.shape-toggle {
    display: flex;
    align-items: center;
    gap: 6px;
}
</style>
