<template>
  <el-input-number v-model="draft" :controls="false" :precision="0" :aria-label="label"
    @update:model-value="emit('change', $event)" />
  <!-- 第二行只显示「报表/编程软件里怎么写这个点」，不显示我们的内部偏移：
       现场核对用的是功能码 + 第几个寄存器，`offset=0` 对他们没有意义。 -->
  <small v-if="reference">{{ reference }}</small>
  <small v-if="outOfReferenceRange" class="error">{{ t('iotAssembly.referenceRange') }}</small>
</template>
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { modbusAreaSpecOf } from '@zjarlin/plc4x-ts/shared'
import { displayModbusOffset, type ModbusAddress, type ModbusDialect } from './protocolAddress'
const props = defineProps<{ address: ModbusAddress; dialect: ModbusDialect; label: string }>()
const emit = defineEmits<{ change: [value: number | undefined] }>()
const { t } = useI18n()
const draft = ref<number>()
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
