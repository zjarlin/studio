<template>
  <el-input-number
    v-model="draft"
    :controls="false"
    :precision="0"
    :aria-label="label"
    @update:model-value="emit('change', $event)"
  />
  <small>PDU {{ address.offset }}</small>
  <small v-if="outOfReferenceRange" class="error">{{ t('iotAssembly.referenceRange') }}</small>
</template>
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { displayModbusOffset, type ModbusAddress, type ModbusDialect } from './protocolAddress'
const props = defineProps<{ address: ModbusAddress; dialect: ModbusDialect; label: string }>()
const emit = defineEmits<{ change: [value: number | undefined] }>()
const { t } = useI18n()
const draft = ref<number>()
const outOfReferenceRange = computed(
  () => props.dialect === 'modicon' && props.address.offset > 9998
)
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
