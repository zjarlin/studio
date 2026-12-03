<script setup lang="ts">
import type { ShapeInput } from '@scada-kernel/graphics/input.mjs'
import { ElOption, ElSelect, ElSwitch } from 'element-plus'

import PanelInput from './PanelInput.vue'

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

function setEnabled(enabled: string | number | boolean) {
    if (!props.editing) return
    emit('update', enabled === true ? (props.input ?? { ...DEFAULT_INPUT }) : undefined)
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

function number(key: keyof ShapeInput, value: string | number | undefined) {
    commit({ [key]: Number(value) })
}

function chooseMode(value: string | number | boolean | undefined) {
    if (typeof value === 'string') commit({ mode: value as ShapeInput['mode'] })
}

function chooseValueType(value: string | number | boolean | undefined) {
    if (typeof value === 'string') commit({ valueType: value as ShapeInput['valueType'] })
}

function chooseDirection(value: string | number | boolean | undefined) {
    if (typeof value === 'string') commit({ direction: value as ShapeInput['direction'] })
}
</script>

<template>
    <section class="shape-input">
        <strong>{{ t('shapes.inputTitle') }}</strong>
        <label class="shape-toggle">
            <ElSwitch size="small" :model-value="Boolean(input)" :disabled="!editing || !bound"
                :aria-label="t('shapes.inputEnabled')" @update:model-value="setEnabled" />
            {{ t('shapes.inputEnabled') }}
        </label>
        <p class="shape-hint">{{ t('shapes.inputHint') }}</p>
        <template v-if="input">
            <label>
                {{ t('shapes.inputMode') }}
                <ElSelect size="small" :model-value="input.mode" :disabled="!editing"
                    popper-class="scada-select-popper" @change="chooseMode">
                    <ElOption value="value" :label="t('shapes.inputMode_value')" />
                    <ElOption value="slider" :disabled="input.valueType !== 'number'"
                        :label="t('shapes.inputMode_slider')" />
                </ElSelect>
            </label>
            <label>
                {{ t('shapes.inputValueType') }}
                <ElSelect size="small" :model-value="input.valueType" :disabled="!editing"
                    popper-class="scada-select-popper" @change="chooseValueType">
                    <ElOption value="number" :label="t('shapes.inputType_number')" />
                    <ElOption value="boolean" :label="t('shapes.inputType_boolean')" />
                    <ElOption value="string" :label="t('shapes.inputType_string')" />
                </ElSelect>
            </label>
            <template v-if="input.valueType === 'number'">
                <label>{{ t('shapes.inputMinimum') }}<PanelInput type="number"
                        :model-value="String(input.minimum)" :disabled="!editing"
                        @change="(value: string) => number('minimum', value)" /></label>
                <label>{{ t('shapes.inputMaximum') }}<PanelInput type="number"
                        :model-value="String(input.maximum)" :disabled="!editing"
                        @change="(value: string) => number('maximum', value)" /></label>
                <label>{{ t('shapes.inputStep') }}<PanelInput type="number" :min="0.000001"
                        :model-value="String(input.step)" :disabled="!editing"
                        @change="(value: string) => number('step', value)" /></label>
                <label>{{ t('shapes.inputSafeMinimum') }}<PanelInput type="number"
                        :model-value="String(input.safeMinimum)" :disabled="!editing"
                        @change="(value: string) => number('safeMinimum', value)" /></label>
                <label>{{ t('shapes.inputSafeMaximum') }}<PanelInput type="number"
                        :model-value="String(input.safeMaximum)" :disabled="!editing"
                        @change="(value: string) => number('safeMaximum', value)" /></label>
            </template>
            <template v-if="input.mode === 'slider'">
                <label>
                    {{ t('shapes.inputDirection') }}
                    <ElSelect size="small" :model-value="input.direction" :disabled="!editing"
                        popper-class="scada-select-popper" @change="chooseDirection">
                        <ElOption value="horizontal" :label="t('shapes.inputDirection_horizontal')" />
                        <ElOption value="vertical" :label="t('shapes.inputDirection_vertical')" />
                    </ElSelect>
                </label>
                <label>{{ t('shapes.inputTravel') }}<PanelInput type="number" :min="80" :max="1000"
                        :model-value="String(input.travel)" :disabled="!editing"
                        @change="(value: string) => number('travel', value)" /></label>
            </template>
            <label>{{ t('shapes.inputPriority') }}<PanelInput type="number" :min="0" :max="255"
                    :model-value="String(input.priority)" :disabled="!editing"
                    @change="(value: string) => number('priority', value)" /></label>
            <label class="shape-toggle">
                <ElSwitch size="small" :model-value="input.confirm" :disabled="!editing"
                    :aria-label="t('shapes.inputConfirm')"
                    @update:model-value="(value: string | number | boolean) => commit({ confirm: value === true })" />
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

.shape-input > label {
    display: grid;
    gap: 4px;
    font-size: 12px;
    color: var(--scada-text-dim);
}

.shape-hint {
    margin: 0;
    color: var(--scada-text-dim);
    font-size: 12px;
}

.shape-toggle {
    display: flex !important;
    align-items: center;
    gap: 6px;
}
</style>
