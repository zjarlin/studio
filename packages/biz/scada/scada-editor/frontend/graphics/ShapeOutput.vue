<script setup lang="ts">
import type { ShapeOutput, ShapeTextOverflow, ShapeTextWrap } from '@scada-kernel/graphics/scene.mjs'
import { ElOption, ElSelect, ElSwitch } from 'element-plus'
import { computed } from 'vue'
import PanelInput from './PanelInput.vue'

// 输出值格式：文本形状绑定位号后，把读数格式化成这一屏要显示的字。
// 只发完整 output 对象；是否允许出现（kind === 'text' && binding）由属性面板判断。
const props = defineProps<{
    output?: ShapeOutput
    fontSize: number
    /** 绑定的默认小数位：未在 output 里覆盖时用于显示占位值。 */
    decimals: number
    editing: boolean
    t: (key: string) => string
}>()

const emit = defineEmits<{
    update: [output: ShapeOutput]
}>()

const mode = computed(() => props.output?.mode ?? 'auto')

function commit(patch: Partial<ShapeOutput>) {
    if (!props.editing) return
    emit('update', { ...(props.output ?? {}), ...patch })
}

/** 关闭自适应时清掉字号下限，避免残留一个只在下次开启才生效的隐式配置。 */
function setAutoFit(enabled: boolean) {
    commit(
        enabled
            ? { autoFit: true, minFontSize: Math.min(props.output?.minFontSize ?? 8, props.fontSize) }
            : { autoFit: false, minFontSize: undefined }
    )
}

function setMinFontSize(value: string) {
    const next = Number(value)
    // 下限不得高于设计字号：超了就直接钳到字号，界面与服务端校验保持一致。
    commit({ minFontSize: Math.min(Math.max(6, Math.round(next || 8)), props.fontSize) })
}

function chooseMode(value: string | number | boolean | undefined) {
    if (typeof value === 'string') commit({ mode: value as ShapeOutput['mode'] })
}

function chooseAlignment(value: string | number | boolean | undefined) {
    if (typeof value === 'string') commit({ alignment: value as ShapeOutput['alignment'] })
}

function chooseNumberFormat(value: string | number | boolean | undefined) {
    if (typeof value === 'string') commit({ numberFormat: value as ShapeOutput['numberFormat'] })
}

function chooseOverflow(value: string | number | boolean | undefined) {
    if (typeof value === 'string') commit({ overflow: value as ShapeTextOverflow })
}

function chooseWrap(value: string | number | boolean | undefined) {
    if (typeof value === 'string') commit({ wrap: value as ShapeTextWrap })
}
</script>

<template>
    <section class="shape-output">
        <strong>{{ t('shapes.outputValue') }}</strong>
        <label>
            {{ t('shapes.outputMode') }}
            <ElSelect size="small" :model-value="mode" :disabled="!editing" popper-class="scada-select-popper"
                :aria-label="t('shapes.outputMode')" @change="chooseMode">
                <ElOption value="auto" :label="t('shapes.outputMode_auto')" />
                <ElOption value="numeric" :label="t('shapes.outputMode_numeric')" />
                <ElOption value="discrete" :label="t('shapes.outputMode_discrete')" />
                <ElOption value="string" :label="t('shapes.outputMode_string')" />
            </ElSelect>
        </label>
        <label>
            {{ t('shapes.outputAlignment') }}
            <ElSelect size="small" :model-value="output?.alignment ?? 'center'" :disabled="!editing"
                :aria-label="t('shapes.outputAlignment')" popper-class="scada-select-popper" @change="chooseAlignment">
                <ElOption value="left" :label="t('shapes.alignment_left')" />
                <ElOption value="center" :label="t('shapes.alignment_center')" />
                <ElOption value="right" :label="t('shapes.alignment_right')" />
            </ElSelect>
        </label>
        <template v-if="mode === 'numeric'">
            <label>
                {{ t('shapes.outputDecimals') }}
                <PanelInput type="number" min="0" max="6" :model-value="String(output?.decimals ?? decimals)"
                    :disabled="!editing" :aria-label="t('shapes.outputDecimals')"
                    @change="(value: string) => commit({ decimals: Number(value) })" />
            </label>
            <label>
                {{ t('shapes.outputIntegerDigits') }}
                <PanelInput type="number" min="1" max="12" :model-value="String(output?.integerDigits ?? 1)"
                    :disabled="!editing" :aria-label="t('shapes.outputIntegerDigits')"
                    @change="(value: string) => commit({ integerDigits: Number(value) })" />
            </label>
            <label>
                {{ t('shapes.outputNumberFormat') }}
                <ElSelect size="small" :model-value="output?.numberFormat ?? 'decimal'" :disabled="!editing"
                    :aria-label="t('shapes.outputNumberFormat')" popper-class="scada-select-popper"
                    @change="chooseNumberFormat">
                    <ElOption value="decimal" :label="t('shapes.numberFormat_decimal')" />
                    <ElOption value="scientific" :label="t('shapes.numberFormat_scientific')" />
                    <ElOption value="hex" :label="t('shapes.numberFormat_hex')" />
                    <ElOption value="octal" :label="t('shapes.numberFormat_octal')" />
                    <ElOption value="binary" :label="t('shapes.numberFormat_binary')" />
                </ElSelect>
            </label>
        </template>
        <template v-if="mode === 'discrete'">
            <label>
                {{ t('shapes.outputTrueText') }}
                <PanelInput :model-value="output?.trueText ?? '1'" :disabled="!editing" :maxlength="80"
                    :aria-label="t('shapes.outputTrueText')"
                    @change="(value: string) => commit({ trueText: value })" />
            </label>
            <label>
                {{ t('shapes.outputFalseText') }}
                <PanelInput :model-value="output?.falseText ?? '0'" :disabled="!editing" :maxlength="80"
                    :aria-label="t('shapes.outputFalseText')"
                    @change="(value: string) => commit({ falseText: value })" />
            </label>
        </template>
        <p class="shape-hint">{{ t('shapes.textFitHint') }}</p>
        <label>
            {{ t('shapes.outputOverflow') }}
            <ElSelect size="small" :model-value="output?.overflow ?? 'show'" :disabled="!editing"
                :aria-label="t('shapes.outputOverflow')" popper-class="scada-select-popper" @change="chooseOverflow">
                <ElOption value="show" :label="t('shapes.overflow_show')" />
                <ElOption value="hide" :label="t('shapes.overflow_hide')" />
                <ElOption value="ellipsis" :label="t('shapes.overflow_ellipsis')" />
            </ElSelect>
        </label>
        <label>
            {{ t('shapes.outputWrap') }}
            <ElSelect size="small" :model-value="output?.wrap ?? 'normal'" :disabled="!editing"
                :aria-label="t('shapes.outputWrap')" popper-class="scada-select-popper" @change="chooseWrap">
                <ElOption value="none" :label="t('shapes.wrap_none')" />
                <ElOption value="normal" :label="t('shapes.wrap_normal')" />
                <ElOption value="break" :label="t('shapes.wrap_break')" />
            </ElSelect>
        </label>
        <label class="shape-toggle">
            <ElSwitch size="small" :model-value="output?.autoFit === true" :disabled="!editing"
                :aria-label="t('shapes.outputAutoFit')"
                @update:model-value="(value: string | number | boolean) => setAutoFit(value === true)" />
            {{ t('shapes.outputAutoFit') }}
        </label>
        <label v-if="output?.autoFit">
            {{ t('shapes.outputMinFontSize') }}
            <PanelInput type="number" min="6" :max="fontSize" :model-value="String(output?.minFontSize ?? 8)"
                :disabled="!editing" :aria-label="t('shapes.outputMinFontSize')" @change="setMinFontSize" />
        </label>
    </section>
</template>

<style scoped>
.shape-output {
    display: grid;
    gap: 8px;
    min-width: 0;
}

.shape-output > label {
    display: grid;
    gap: 4px;
    min-width: 0;
    font-size: 12px;
    color: var(--scada-text-dim);
}

.shape-hint {
    margin: 0;
    color: var(--scada-text-dim);
    font-size: 12px;
}

/* 开关行横向排：选择器带上父级，压住上面那条 `> label` 的纵向网格。 */
.shape-output > label.shape-toggle {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 6px;
}
</style>
