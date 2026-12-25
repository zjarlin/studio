<template>
  <!-- el-input-number 逐字输入时只发 input，update:modelValue 要等失焦/回车才发。
       两个都接住：否则填完地址直接点保存时，数字还没落到绑定里。 -->
  <UiInputNumber v-model="draft" :controls="false" :precision="0" :aria-label="label"
    @input="onInput" @update:model-value="onUpdate" @blur="onBlur" />
  <!-- 第二行只显示「报表/编程软件里怎么写这个点」，不显示我们的内部偏移：
       现场核对用的是功能码 + 第几个寄存器，`offset=0` 对他们没有意义。 -->
  <small v-if="reference">{{ reference }}</small>
  <small v-if="outOfReferenceRange" class="error">{{ t('iotAssembly.referenceRange') }}</small>
</template>
<script setup lang="ts">
import { UiInputNumber } from '@zjarlin/ui-overlay'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { modbusAreaSpecOf } from '@zjarlin/plc4x-ts/shared'
import { displayModbusOffset, type ModbusAddress, type ModbusDialect } from './protocolAddress'
const props = defineProps<{ address: ModbusAddress; dialect: ModbusDialect; label: string }>()
const emit = defineEmits<{ change: [value: number | undefined] }>()
const { t } = useI18n()
const draft = ref<number>()
const onInput = (value: number | null) => {
  if (value !== null) emit('change', value)
}
const onUpdate = (value: number | null | undefined) => {
  if (value !== null && value !== undefined) emit('change', value)
}
// 离开输入框时无条件提交：输入值恰好等于默认值时 input / update:modelValue 都可能不触发，
// 草稿就会一直停在内存里（黄色「未生效」提示不消失）。失焦是最贴近「填完了」的时机。
const onBlur = () => {
  emit('change', draft.value ?? undefined)
}
const outOfReferenceRange = computed(
  () => props.dialect === 'modicon' && props.address.offset > 9998
)
/**
 * 现场说法：`03 起第 4 个寄存器`（**一基**，与手册、编程软件、功能码一致）。
 *
 * 这是第二个角度，不是第二个真相：竖列里填的仍是当前口径的数（PDU 0 基 / 1 基 /
 * 传统引用号），这一行回答「它对应功能码几的第几个寄存器」。两类人各自认一种，
 * 有它就不用在纸上换算。
 */
const reference = computed(() => {
  const spec = modbusAreaSpecOf(props.address.area)
  if (spec === undefined) return ''
  return `${String(spec.readCode).padStart(2, '0')} 起第 ${props.address.offset + 1} 个`
})
// 无效输入留在控件草稿中，避免清空后被旧值覆盖、填回原值时不再触发更新。
watch(
  () => [props.address.offset, props.address.area, props.dialect],
  () => {
    draft.value = outOfReferenceRange.value
      ? undefined
      : displayModbusOffset(props.address.offset, props.address.area, props.dialect)
  },
  { immediate: true }
)
</script>
<style scoped>
small {
  display: block;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.error {
  color: var(--el-color-danger);
}
</style>
