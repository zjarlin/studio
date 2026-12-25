<template>
  <section class="legacy-product">
    <UiAlert :title="t('iotSetup.legacyProduct')" type="warning" :closable="false" />
    <UiButton @click="convert">{{ t('iotSetup.convertProduct') }}</UiButton>
  </section>
</template>
<script setup lang="ts">
import { UiAlert, UiButton } from '@zjarlin/ui-overlay'
import { useMessageBox } from '@zjarlin/ui-ports/host/message'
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
    await useMessageBox().confirm(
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
</style>
