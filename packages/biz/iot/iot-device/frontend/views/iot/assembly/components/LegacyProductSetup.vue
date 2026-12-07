<template>
  <section class="legacy-product">
    <el-alert :title="t('iotSetup.legacyProduct')" type="warning" :closable="false" />
    <el-button @click="convert">{{ t('iotSetup.convertProduct') }}</el-button>
    <span class="hint">{{ t('iotSetup.convertProductHint') }}</span>
  </section>
</template>
<script setup lang="ts">
import { ElMessageBox } from 'element-plus'
import { useI18n } from 'vue-i18n'
import type { AssemblyConfiguration } from '../shared/types'
import { productTemplate } from './productTemplate'
const props = defineProps<{ modelValue: AssemblyConfiguration }>()
const emit = defineEmits<{
  'update:modelValue': [value: AssemblyConfiguration]
}>()
const { t } = useI18n()
async function convert() {
  const result = productTemplate(props.modelValue)
  try {
    await ElMessageBox.confirm(
      t('iotSetup.convertProductConfirm', {
        mapped: result.mapped,
        reset: result.reset
      }),
      t('iotSetup.convertProduct'),
      { type: 'warning' }
    )
  } catch {
    return
  }
  emit('update:modelValue', result.configuration)
}
</script>
<style scoped>
.legacy-product {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
