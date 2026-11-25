<script setup lang="ts">
import type { ShapeOutput, ShapeTextOverflow, ShapeTextWrap } from '@scada-kernel/graphics/scene.mjs';
import { computed } from 'vue';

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

function setMinFontSize(event: Event) {
    const value = Number((event.target as HTMLInputElement).value)
    // 下限不得高于设计字号：超了就直接钳到字号，界面与服务端校验保持一致。
    commit({ minFontSize: Math.min(Math.max(6, Math.round(value)), props.fontSize) })
}
</script>

<template>
    <section class="shape-output">
        <strong>{{ t('shapes.outputValue') }}</strong>
        <label>
            {{ t('shapes.outputMode') }}
            <select :value="mode" :disabled="!editing"
                @change="commit({ mode: ($event.target as HTMLSelectElement).value as ShapeOutput['mode'] })">
                <option value="auto">{{ t('shapes.outputMode_auto') }}</option>
                <option value="numeric">{{ t('shapes.outputMode_numeric') }}</option>
                <option value="discrete">{{ t('shapes.outputMode_discrete') }}</option>
                <option value="string">{{ t('shapes.outputMode_string') }}</option>
            </select>
        </label>
        <label>
            {{ t('shapes.outputAlignment') }}
            <select :value="output?.alignment ?? 'center'" :disabled="!editing"
                @change="commit({ alignment: ($event.target as HTMLSelectElement).value as ShapeOutput['alignment'] })">
                <option value="left">{{ t('shapes.alignment_left') }}</option>
                <option value="center">{{ t('shapes.alignment_center') }}</option>
                <option value="right">{{ t('shapes.alignment_right') }}</option>
            </select>
        </label>
        <template v-if="mode === 'numeric'">
            <label>
                {{ t('shapes.outputDecimals') }}
                <input type="number" min="0" max="6" :value="output?.decimals ?? decimals" :disabled="!editing"
                    @change="commit({ decimals: Number(($event.target as HTMLInputElement).value) })" />
            </label>
            <label>
                {{ t('shapes.outputIntegerDigits') }}
                <input type="number" min="1" max="12" :value="output?.integerDigits ?? 1" :disabled="!editing"
                    @change="commit({ integerDigits: Number(($event.target as HTMLInputElement).value) })" />
            </label>
            <label>
                {{ t('shapes.outputNumberFormat') }}
                <select :value="output?.numberFormat ?? 'decimal'" :disabled="!editing"
                    @change="commit({ numberFormat: ($event.target as HTMLSelectElement).value as ShapeOutput['numberFormat'] })">
                    <option value="decimal">{{ t('shapes.numberFormat_decimal') }}</option>
                    <option value="scientific">{{ t('shapes.numberFormat_scientific') }}</option>
                    <option value="hex">{{ t('shapes.numberFormat_hex') }}</option>
                    <option value="octal">{{ t('shapes.numberFormat_octal') }}</option>
                    <option value="binary">{{ t('shapes.numberFormat_binary') }}</option>
                </select>
            </label>
        </template>
        <template v-if="mode === 'discrete'">
            <label>
                {{ t('shapes.outputTrueText') }}
                <input maxlength="80" :value="output?.trueText ?? '1'" :disabled="!editing"
                    @change="commit({ trueText: ($event.target as HTMLInputElement).value })" />
            </label>
            <label>
                {{ t('shapes.outputFalseText') }}
                <input maxlength="80" :value="output?.falseText ?? '0'" :disabled="!editing"
                    @change="commit({ falseText: ($event.target as HTMLInputElement).value })" />
            </label>
        </template>
        <p class="shape-hint">{{ t('shapes.textFitHint') }}</p>
        <label>
            {{ t('shapes.outputOverflow') }}
            <select :value="output?.overflow ?? 'show'" :disabled="!editing"
                @change="commit({ overflow: ($event.target as HTMLSelectElement).value as ShapeTextOverflow })">
                <option value="show">{{ t('shapes.overflow_show') }}</option>
                <option value="hide">{{ t('shapes.overflow_hide') }}</option>
                <option value="ellipsis">{{ t('shapes.overflow_ellipsis') }}</option>
            </select>
        </label>
        <label>
            {{ t('shapes.outputWrap') }}
            <select :value="output?.wrap ?? 'normal'" :disabled="!editing"
                @change="commit({ wrap: ($event.target as HTMLSelectElement).value as ShapeTextWrap })">
                <option value="none">{{ t('shapes.wrap_none') }}</option>
                <option value="normal">{{ t('shapes.wrap_normal') }}</option>
                <option value="break">{{ t('shapes.wrap_break') }}</option>
            </select>
        </label>
        <label class="shape-toggle">
            <input type="checkbox" :checked="output?.autoFit === true" :disabled="!editing"
                @change="setAutoFit(($event.target as HTMLInputElement).checked)" />
            {{ t('shapes.outputAutoFit') }}
        </label>
        <label v-if="output?.autoFit">
            {{ t('shapes.outputMinFontSize') }}
            <input type="number" min="6" :max="fontSize" :value="output?.minFontSize ?? 8" :disabled="!editing"
                @change="setMinFontSize($event)" />
        </label>
    </section>
</template>

<style scoped>
.shape-output {
    display: grid;
    gap: 8px;
}

.shape-output>label {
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
