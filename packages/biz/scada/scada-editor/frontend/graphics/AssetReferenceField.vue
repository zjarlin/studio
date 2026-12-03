<script setup lang="ts">
import { ElOption, ElSelect } from 'element-plus'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { assetReferenceOptions } from './asset-choices.mjs'
import { graphicsMessages } from './messages.ts'
import PanelInput from './PanelInput.vue'
import type { ScadaAssetChoice } from './types.ts'

/**
 * 资产引用字段：永远是下拉，候选由宿主按种类注入。
 *
 * 切换画面 / 运行流程 / 运行脚本三个动作的载荷都是资产标识，而标识由名称派生、
 * 又必须属于当前租户——让作者手填标识等于让他猜。候选清单由宿主提供；清单为空时
 * **也不退回纯输入框**：同一个动作行里出现一个裸输入框、别的动作是下拉，作者会以为
 * 一半没接线，而且裸输入框没有任何「这里要填资产标识」的暗示。此时下拉里只剩
 * 「手填标识」一项，选了才给输入框，并明确提示「当前租户还没有可选资产」。
 *
 * 「手填标识」是下拉里的显式选项，不是兜底路径：资产清单随当前修订同步，刚在别处
 * 建好的资产可能还没出现在候选里，这时要允许直接填标识。手填的取值仍由服务端按
 * 租户校验，前端不替它下结论。
 *
 * 控件用 Element Plus 的 select/input：组态工作台里所有表单控件都是 el-*，这里不能
 * 退回原生控件，否则同一个面板里会出现两套外观（而且原生 select 的弹层是浏览器画的，
 * 深色皮肤下会掉出一块白底）。
 */
const props = withDefaults(
    defineProps<{
        /** 当前引用的资产标识；空串或 undefined 表示还没选。 */
        value?: string | null
        /** 宿主注入的候选清单（当前租户的同类资产）。 */
        choices?: ScadaAssetChoice[]
        disabled?: boolean
        /** 无障碍名称，同时是手填输入框的名称。 */
        label: string
        /** 手填输入框的占位文案：给一个标识形状的示例。 */
        placeholder?: string
        /** 选中资产后的说明：这个动作在运行时会做什么。 */
        hint: string
    }>(),
    { value: '', choices: () => [], disabled: false, placeholder: '' }
)
const emit = defineEmits<{ update: [value: string | undefined] }>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

/** 手填项在下拉里的占位值：不能与任何真实标识冲突（标识不含下划线开头的大写串）。 */
const MANUAL = '__manual__'
const current = computed(() => (props.value ?? '').trim())
// 清单为空时下拉里只剩「手填标识」一项：仍然是下拉，不是裸输入框。
// 当前值在清单里找不到时会被补成失效项，用来提示「运行时会失败」而不是夸动作能跑。
const options = computed(() => assetReferenceOptions(props.choices, current.value))
const missing = computed(() =>
    options.value.some((option) => option.missing && option.code === current.value)
)
// 手填是交互意图，不是派生状态：点过「手填标识」才给输入框，否则新动作一建出来就
// 弹输入框，等于又把「猜标识」当成默认路径。
const manual = ref(false)
// 填到一半（空值或清单里没有的标识）才留在手填；填成候选里的标识就回到下拉，
// 顺带解决「删掉上面一条动作后索引错位、手填状态串到下一条」的显示问题。
const typing = computed(
    () =>
        manual.value &&
        (!current.value ||
            !options.value.some((option) => !option.missing && option.code === current.value))
)
const selected = computed(() => (typing.value ? MANUAL : current.value))

function optionLabel(option: { code: string; name: string; missing: boolean }) {
    if (option.missing) return t('actionAssetMissing', { code: option.code })
    return option.name || option.code
}

function select(next: string | undefined) {
    manual.value = next === MANUAL
    // 手填模式先清空引用：标识要等作者敲完才算数，半截值不该进文档。
    emit('update', !next || next === MANUAL ? undefined : next)
}

function manualInput(value: string | undefined) {
    emit('update', (value ?? '').trim() || undefined)
}
</script>

<template>
    <ElSelect class="asset-ref__select" size="small" :model-value="selected" :disabled="disabled"
        :aria-label="label" :placeholder="t('actionAssetPick')" popper-class="scada-select-popper"
        :data-asset-ref="current" @change="select">
        <ElOption v-for="option in options" :key="option.code" :value="option.code"
            :label="optionLabel(option)" />
        <ElOption :value="MANUAL" :label="t('actionAssetManual')" />
    </ElSelect>
    <PanelInput v-if="typing" class="asset-ref__manual" :model-value="props.value ?? ''"
        :disabled="disabled" :placeholder="placeholder || label" :aria-label="label"
        @change="manualInput" />
    <p v-if="typing && !options.length" class="asset-ref__hint">{{ t('actionAssetEmptyHint') }}</p>
    <p v-else-if="typing" class="asset-ref__hint">{{ t('actionAssetManualHint') }}</p>
    <p v-else-if="missing" class="asset-ref__hint is-missing">{{ t('actionAssetMissingHint') }}</p>
    <p v-else-if="current" class="asset-ref__hint">{{ hint }}</p>
</template>
